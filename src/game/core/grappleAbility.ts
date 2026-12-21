/**
 * grappleAbility.ts
 * Accesorio / habilidad táctica independiente ("Pistola de Gancho" estilo Ninja).
 * COMPLETAMENTE separado de `weaponSystem.ts`: no ocupa slot de arma y usa su propio botón táctil.
 *
 * - Raycast real contra `WORLD_COLLIDERS` + `RAMPS` (reutiliza `raycastUnified` sin atravesar muros).
 * - Indicador de superficie válida en alcance + cuerda tensa 3D desde la mano libre hasta el punto de impacto.
 * - Física fluida de tirón y arco hacia el anclaje, con liberación anticipada (salto o botón gancho)
 *   que conserva el impulso para escapar rápido.
 * - Encadena directo con `ledgeCheck` / `mantle` cuando el anclaje está cerca del borde de un techo.
 */

import * as THREE from 'three';
import { WORLD_COLLIDERS, type LedgeInfo } from '../world/MapLayout';
import { raycastUnified } from './weaponSystem';

export interface GrappleConfig {
  enabled: boolean;
  cooldown: number;  // segundos (ej. 3 a 10)
  maxRange: number;  // metros de alcance válido
  pullSpeed: number; // velocidad pico de tirón (m/s)
}

export const DEFAULT_GRAPPLE_CONFIG: GrappleConfig = {
  enabled: true,
  cooldown: 0.5,
  maxRange: 72,
  pullSpeed: 34,
};

export interface GrappleHudState {
  enabled: boolean;
  active: boolean;
  inRange: boolean;
  cooldownRatio: number; // 0 listo .. 1 en enfriamiento total
  cooldownLeft: number;  // segundos restantes
  isLedgeTarget: boolean;
}

export interface GrappleStepResult {
  pulling: boolean;
  vx: number;
  vy: number;
  vz: number;
  finished: boolean;
  mantleLedge: LedgeInfo | null;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _cableDir = new THREE.Vector3();
const _midPt = new THREE.Vector3();
const _probeDir = new THREE.Vector3();
const _normalTmp = new THREE.Vector3();
const _qAlign = new THREE.Quaternion();

export class GrappleAbility {
  private scene: THREE.Scene;
  private config: GrappleConfig = { ...DEFAULT_GRAPPLE_CONFIG };

  private active = false;
  private cooldownTimer = 0;
  private pullElapsed = 0;
  private maxPullDuration = 1.65;

  private anchorPoint = new THREE.Vector3();
  private anchorNormal = new THREE.Vector3(0, 1, 0);
  private anchorColliderId: string | null = null;
  private anchorTopY = 0;
  private anchorIsLedge = false;

  // Estado del probe en tiempo real (para iluminar el botón y mostrar anillo sutil)
  private probeValid = false;
  private probePoint = new THREE.Vector3();
  private probeNormal = new THREE.Vector3(0, 1, 0);
  private probeColliderId: string | null = null;
  private probeIsLedge = false;

  // Geometrías ligeras compartidas (cable + garra + anillo de objetivo)
  private cableGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 6, 1);
  private cableMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  private cableMesh: THREE.Mesh;

  private anchorGeo = new THREE.OctahedronGeometry(0.18, 0);
  private anchorMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
  private anchorMesh: THREE.Mesh;

  private previewGeo = new THREE.RingGeometry(0.24, 0.36, 16);
  private previewMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  private previewMesh: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.cableMesh = new THREE.Mesh(this.cableGeo, this.cableMat);
    this.cableMesh.visible = false;
    this.cableMesh.frustumCulled = false;

    this.anchorMesh = new THREE.Mesh(this.anchorGeo, this.anchorMat);
    this.anchorMesh.visible = false;

    this.previewMesh = new THREE.Mesh(this.previewGeo, this.previewMat);
    this.previewMesh.visible = false;
    this.previewMesh.renderOrder = 2;

    scene.add(this.cableMesh, this.anchorMesh, this.previewMesh);
  }

  public get isActive(): boolean {
    return this.active;
  }

  public getAimInfo(): { active: boolean; anchor: THREE.Vector3; elapsed: number; pullRatio: number } {
    return {
      active: this.active,
      anchor: this.anchorPoint,
      elapsed: this.pullElapsed,
      pullRatio: THREE.MathUtils.clamp(this.pullElapsed / Math.max(0.1, this.maxPullDuration), 0, 1),
    };
  }

  public setConfig(partial: Partial<GrappleConfig>) {
    this.config = { ...this.config, ...partial };
    if (!this.config.enabled && this.active) {
      this.cancel();
    }
    this.cooldownTimer = Math.min(this.cooldownTimer, this.config.cooldown);
  }

  private customColor = new THREE.Color(0x38bdf8);
  private customAnchorColor = new THREE.Color(0x7dd3fc);

  public setColor(hex: string) {
    try {
      this.customColor.set(hex);
      this.customAnchorColor.copy(this.customColor).lerp(new THREE.Color('#ffffff'), 0.42);
      this.cableMat.color.copy(this.customColor);
      this.anchorMat.color.copy(this.customAnchorColor);
      this.previewMat.color.copy(this.customColor);
    } catch {
      // Ignore invalid color string
    }
  }

  public getColorHex(): string {
    return '#' + this.customColor.getHexString();
  }

  public getConfig(): GrappleConfig {
    return { ...this.config };
  }

  public getHudState(): GrappleHudState {
    const cd = Math.max(0.5, this.config.cooldown);
    return {
      enabled: this.config.enabled,
      active: this.active,
      inRange: this.config.enabled && this.cooldownTimer <= 0 && this.probeValid,
      cooldownRatio: THREE.MathUtils.clamp(this.cooldownTimer / cd, 0, 1),
      cooldownLeft: Number(this.cooldownTimer.toFixed(1)),
      isLedgeTarget: this.probeIsLedge,
    };
  }

  /**
   * Comprueba si la mira apunta a una superficie sólida válida dentro de alcance.
   */
  public probe(camPos: THREE.Vector3, camDir: THREE.Vector3, playerX: number, playerY: number, playerZ: number, showPreview: boolean) {
    if (!this.config.enabled || this.active) {
      this.probeValid = false;
      this.previewMesh.visible = false;
      return;
    }

    _probeDir.copy(camDir).normalize();
    const hit = raycastUnified(camPos, _probeDir, this.config.maxRange + 5.0, [], true);

    if (!hit.hit || (hit.kind !== 'world' && hit.kind !== 'ground')) {
      this.probeValid = false;
      this.previewMesh.visible = false;
      return;
    }

    const distFromPlayer = Math.hypot(
      hit.point.x - playerX,
      hit.point.y - (playerY + 1.0),
      hit.point.z - playerZ
    );

    // Permitir anclarse a CUALQUIER superficie sólida, edificio, rampa, prop o terreno dentro de alcance
    const tooClose = distFromPlayer < 2.2;
    const tooFar = distFromPlayer > this.config.maxRange;

    if (tooClose || tooFar) {
      this.probeValid = false;
      this.previewMesh.visible = false;
      return;
    }

    this.probeValid = true;
    this.probePoint.copy(hit.point);
    this.probeNormal.copy(hit.normal);
    this.probeColliderId = hit.colliderId;
    this.probeIsLedge = false;

    if (hit.colliderId) {
      const col = WORLD_COLLIDERS.find((c) => c.id === hit.colliderId);
      if (col && col.walkable && Math.abs(col.maxY - hit.point.y) < 1.65) {
        this.probeIsLedge = true;
      }
    }

    const ready = this.cooldownTimer <= 0;
    this.previewMesh.visible = showPreview && ready;
    if (this.previewMesh.visible) {
      this.previewMesh.position.copy(hit.point).addScaledVector(hit.normal, 0.08);
      _normalTmp.copy(hit.normal).normalize();
      _qAlign.setFromUnitVectors(_upAxis, _normalTmp);
      this.previewMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _normalTmp);
      this.previewMat.color.copy(this.probeIsLedge ? this.customAnchorColor : this.customColor);
    }
  }

  /**
   * Dispara el gancho si está habilitado, sin cooldown y con objetivo válido.
   * Si ya está enganchado, lo suelta conservando el impulso actual.
   */
  public tryTrigger(
    camPos: THREE.Vector3,
    camDir: THREE.Vector3,
    playerX: number,
    playerY: number,
    playerZ: number
  ): 'fired' | 'released' | 'blocked' {
    if (this.active) {
      this.release();
      return 'released';
    }
    if (!this.config.enabled || this.cooldownTimer > 0) return 'blocked';

    // Re-evaluar justo al pulsar para precisión total en móvil
    this.probe(camPos, camDir, playerX, playerY, playerZ, false);
    if (!this.probeValid) return 'blocked';

    this.active = true;
    this.pullElapsed = 0;
    this.anchorPoint.copy(this.probePoint);
    this.anchorNormal.copy(this.probeNormal);
    this.anchorColliderId = this.probeColliderId;
    this.anchorIsLedge = false;
    this.anchorTopY = this.anchorPoint.y;

    if (this.anchorColliderId) {
      const col = WORLD_COLLIDERS.find((c) => c.id === this.anchorColliderId);
      if (col && col.walkable) {
        this.anchorTopY = col.maxY;
        if (Math.abs(col.maxY - this.anchorPoint.y) < 1.85) {
          this.anchorIsLedge = true;
        }
      }
    }

    this.previewMesh.visible = false;
    this.anchorMesh.visible = true;
    this.anchorMesh.position.copy(this.anchorPoint);
    this.cableMesh.visible = true;

    return 'fired';
  }

  /**
   * Libera el gancho manualmente (por salto o segundo toque) e inicia cooldown.
   */
  public release() {
    if (!this.active) return;
    this.active = false;
    this.cableMesh.visible = false;
    this.anchorMesh.visible = false;
    this.cooldownTimer = Math.max(0.5, this.config.cooldown);
  }

  /**
   * Cancela sin esperar transición (p. ej. al cambiar de mapa o volver al menú).
   */
  public cancel() {
    this.active = false;
    this.cableMesh.visible = false;
    this.anchorMesh.visible = false;
    this.previewMesh.visible = false;
    this.probeValid = false;
  }

  public resetCooldown() {
    this.cooldownTimer = 0;
  }

  /**
   * Actualiza cooldown, cuerda 3D desde la mano libre y calcula el vector de tirón suave.
   */
  public step(
    dt: number,
    handWorldPos: THREE.Vector3,
    playerX: number,
    playerY: number,
    playerZ: number
  ): GrappleStepResult {
    if (!this.active) {
      if (this.cooldownTimer > 0) {
        this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
      }
      return { pulling: false, vx: 0, vy: 0, vz: 0, finished: false, mantleLedge: null };
    }

    this.pullElapsed += dt;

    // Actualizar cuerda tensa entre la mano izquierda del ninja y el anclaje
    // Incluye un pulso de grosor en el lanzamiento para sensación inmediata de disparo + tirón
    _cableDir.subVectors(this.anchorPoint, handWorldPos);
    const cableLen = Math.max(0.1, _cableDir.length());
    const shootExtension = Math.min(1, this.pullElapsed / 0.085);
    const drawnLen = Math.max(0.15, cableLen * shootExtension);
    const snapPulse = this.pullElapsed < 0.16 ? 1.55 - (this.pullElapsed / 0.16) * 0.55 : 1.0;
    _midPt.copy(handWorldPos).addScaledVector(_cableDir.clone().divideScalar(cableLen), drawnLen * 0.5);
    this.cableMesh.position.copy(_midPt);
    this.cableMesh.scale.set(snapPulse, drawnLen, snapPulse);
    _cableDir.divideScalar(cableLen);
    _qAlign.setFromUnitVectors(_upAxis, _cableDir);
    this.cableMesh.quaternion.copy(_qAlign);
    this.anchorMesh.scale.setScalar(shootExtension < 0.99 ? 0.65 + shootExtension * 0.6 : 1.0);

    // Vector de tirón desde el pecho del jugador hacia el punto de anclaje
    const chestY = playerY + 1.05;
    const dx = this.anchorPoint.x - playerX;
    const dy = (this.anchorIsLedge ? this.anchorTopY - 0.3 : this.anchorPoint.y) - chestY;
    const dz = this.anchorPoint.z - playerZ;
    const dist = Math.hypot(dx, dy, dz);

    const arrived = dist < 2.15 || this.pullElapsed >= this.maxPullDuration;
    if (arrived) {
      let mantleLedge: LedgeInfo | null = null;
      if (this.anchorColliderId && this.anchorIsLedge) {
        const col = WORLD_COLLIDERS.find((c) => c.id === this.anchorColliderId);
        if (col && col.walkable) {
          // Punto seguro sobre la parte alta del edificio/caja para encadenar Mantle directo
          const relX = this.anchorPoint.x - col.cx;
          const relZ = this.anchorPoint.z - col.cz;
          const lx = relX * col.cos - relZ * col.sin;
          const lz = relX * col.sin + relZ * col.cos;
          const insetX = Math.max(-col.halfX + 0.5, Math.min(lx * 0.9, col.halfX - 0.5));
          const insetZ = Math.max(-col.halfZ + 0.5, Math.min(lz * 0.9, col.halfZ - 0.5));
          mantleLedge = {
            colliderId: col.id,
            ledgeTopY: col.maxY,
            targetX: col.cx + insetX * col.cos + insetZ * col.sin,
            targetY: col.maxY,
            targetZ: col.cz - insetX * col.sin + insetZ * col.cos,
            normalX: this.anchorNormal.x,
            normalZ: this.anchorNormal.z,
          };
        }
      }
      this.release();
      return {
        pulling: false,
        vx: (dx / Math.max(0.1, dist)) * 7.5,
        vy: mantleLedge ? 2.5 : 5.5,
        vz: (dz / Math.max(0.1, dist)) * 7.5,
        finished: true,
        mantleLedge,
      };
    }

    // Curva de tirón + leve arco vertical para no arrastrarse en el borde
    const rampIn = THREE.MathUtils.clamp(this.pullElapsed / 0.14, 0.45, 1.0);
    const speed = this.config.pullSpeed * rampIn;
    const inv = 1 / Math.max(0.001, dist);
    const vx = dx * inv * speed;
    const vz = dz * inv * speed;
    // Pequeño empuje vertical extra al subir hacia techos
    const arcBoost = dy > 0.5 ? 2.8 : 1.1;
    const vy = dy * inv * speed + arcBoost;

    return { pulling: true, vx, vy, vz, finished: false, mantleLedge: null };
  }

  public dispose() {
    this.scene.remove(this.cableMesh, this.anchorMesh, this.previewMesh);
    this.cableGeo.dispose();
    this.cableMat.dispose();
    this.anchorGeo.dispose();
    this.anchorMat.dispose();
    this.previewGeo.dispose();
    this.previewMat.dispose();
  }
}
