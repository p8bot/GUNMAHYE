/**
 * auraTrail.ts
 * Estela / aura luminosa dinámica y liviana (zero-GC) activada automáticamente al deslizarse (SLIDE)
 * y al saltar / permanecer en el aire (JUMP / FALL).
 *
 * Usa dos `InstancedMesh` aditivos (anillos de energía + chispas/estela de velocidad)
 * para mantener 60 FPS sólidos en móviles y permitir cambiar el color en tiempo real.
 */

import * as THREE from 'three';

const MAX_RIBBONS = 28;
const MAX_SPARKS = 24;

interface TrailItem {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale0: number;
  scale1: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinZ: number;
}

const _dummy = new THREE.Object3D();

function makeGlowDiscTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface AuraConfig {
  color: string;
  intensity: number; // 0.2 .. 2.0
  thickness: number; // 0.5 .. 2.0
  onSlide: boolean;
  onJump: boolean;
}

export const DEFAULT_AURA_CONFIG: AuraConfig = {
  color: '#22d3ee',
  intensity: 1.0,
  thickness: 1.0,
  onSlide: true,
  onJump: true,
};

export class AuraTrailPool {
  private scene: THREE.Scene;
  private glowTex: THREE.CanvasTexture;
  private ribbonGeo: THREE.RingGeometry;
  private ribbonMat: THREE.MeshBasicMaterial;
  private ribbonsMesh: THREE.InstancedMesh;
  private sparkGeo: THREE.PlaneGeometry;
  private sparkMat: THREE.MeshBasicMaterial;
  private sparksMesh: THREE.InstancedMesh;

  private ribbons: TrailItem[] = [];
  private sparks: TrailItem[] = [];
  private ribbonCursor = 0;
  private sparkCursor = 0;
  private emitTimer = 0;
  private baseColor = new THREE.Color('#22d3ee');
  private config: AuraConfig = { ...DEFAULT_AURA_CONFIG };
  private particlesEnabled = true;

  // Halo discreto pegado al personaje mientras desliza o salta
  private coreGeo: THREE.RingGeometry;
  private coreMat: THREE.MeshBasicMaterial;
  private coreMesh: THREE.Mesh;
  private coreOpacity = 0;
  private spinPhase = 0;

  constructor(scene: THREE.Scene, initialHex = '#22d3ee') {
    this.scene = scene;
    this.baseColor.set(initialHex);
    this.config.color = initialHex;
    this.glowTex = makeGlowDiscTexture();

    this.ribbonGeo = new THREE.RingGeometry(0.28, 0.56, 18);
    this.ribbonMat = new THREE.MeshBasicMaterial({
      color: this.baseColor.clone(),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ribbonsMesh = new THREE.InstancedMesh(this.ribbonGeo, this.ribbonMat, MAX_RIBBONS);
    this.ribbonsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ribbonsMesh.frustumCulled = false;
    this.ribbonsMesh.renderOrder = 6;

    this.sparkGeo = new THREE.PlaneGeometry(0.42, 0.42);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: this.baseColor.clone().lerp(new THREE.Color('#ffffff'), 0.35),
      map: this.glowTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sparksMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, MAX_SPARKS);
    this.sparksMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparksMesh.frustumCulled = false;
    this.sparksMesh.renderOrder = 7;

    this.coreGeo = new THREE.RingGeometry(0.55, 0.88, 22);
    this.coreGeo.rotateX(-Math.PI / 2);
    this.coreMat = new THREE.MeshBasicMaterial({
      color: this.baseColor.clone(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.coreMesh = new THREE.Mesh(this.coreGeo, this.coreMat);
    this.coreMesh.visible = false;
    this.coreMesh.renderOrder = 5;

    for (let i = 0; i < MAX_RIBBONS; i++) {
      this.ribbons.push({
        active: false, life: 0, maxLife: 0.4,
        x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        scale0: 0.8, scale1: 1.8, rotX: 0, rotY: 0, rotZ: 0, spinZ: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.ribbonsMesh.setMatrixAt(i, _dummy.matrix);
    }

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false, life: 0, maxLife: 0.4,
        x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0,
        scale0: 1.0, scale1: 0.05, rotX: 0, rotY: 0, rotZ: 0, spinZ: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.sparksMesh.setMatrixAt(i, _dummy.matrix);
    }

    this.ribbonsMesh.instanceMatrix.needsUpdate = true;
    this.sparksMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.ribbonsMesh, this.sparksMesh, this.coreMesh);
  }

  public setColor(hex: string) {
    try {
      this.baseColor.set(hex);
      this.config.color = hex;
      this.ribbonMat.color.copy(this.baseColor);
      this.sparkMat.color.copy(this.baseColor).lerp(new THREE.Color('#ffffff'), 0.35);
      this.coreMat.color.copy(this.baseColor);
    } catch {
      // Ignore malformed color values
    }
  }

  public setConfig(partial: Partial<AuraConfig>) {
    if (partial.color !== undefined) this.setColor(partial.color);
    if (typeof partial.intensity === 'number' && Number.isFinite(partial.intensity)) {
      this.config.intensity = Math.max(0.2, Math.min(2.0, partial.intensity));
    }
    if (typeof partial.thickness === 'number' && Number.isFinite(partial.thickness)) {
      this.config.thickness = Math.max(0.5, Math.min(2.0, partial.thickness));
    }
    if (typeof partial.onSlide === 'boolean') this.config.onSlide = partial.onSlide;
    if (typeof partial.onJump === 'boolean') this.config.onJump = partial.onJump;
    this.ribbonMat.opacity = Math.min(1.0, 0.62 * this.config.intensity);
    this.sparkMat.opacity = Math.min(1.0, 0.78 * this.config.intensity);
  }

  public getConfig(): AuraConfig {
    return { ...this.config };
  }

  public setParticlesEnabled(enabled: boolean) {
    this.particlesEnabled = enabled;
    if (!enabled) this.clear();
  }

  public getColorHex(): string {
    return '#' + this.baseColor.getHexString();
  }

  public clear() {
    for (let i = 0; i < MAX_RIBBONS; i++) {
      this.ribbons[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.ribbonsMesh.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.sparksMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.coreOpacity = 0;
    this.coreMesh.visible = false;
    this.ribbonsMesh.instanceMatrix.needsUpdate = true;
    this.sparksMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Emite una ráfaga breve al iniciar salto o slide para feedback inmediato.
   */
  public burst(x: number, y: number, z: number, mode: 'slide' | 'jump') {
    if (!this.particlesEnabled) return;
    if (mode === 'slide' && !this.config.onSlide) return;
    if (mode === 'jump' && !this.config.onJump) return;

    const thick = this.config.thickness;
    const ring = this.ribbons[this.ribbonCursor];
    this.ribbonCursor = (this.ribbonCursor + 1) % MAX_RIBBONS;
    ring.active = true;
    ring.life = mode === 'slide' ? 0.38 : 0.44;
    ring.maxLife = ring.life;
    ring.x = x;
    ring.y = y + (mode === 'slide' ? 0.22 : 0.14);
    ring.z = z;
    ring.vx = 0;
    ring.vy = mode === 'slide' ? 0.25 : 0.45;
    ring.vz = 0;
    ring.scale0 = 0.72 * thick;
    ring.scale1 = (mode === 'slide' ? 2.15 : 2.35) * thick;
    ring.rotX = -Math.PI / 2;
    ring.rotY = 0;
    ring.rotZ = Math.random() * Math.PI * 2;
    ring.spinZ = 3.2;

    const count = Math.max(2, Math.round((mode === 'slide' ? 5 : 4) * Math.min(1.4, this.config.intensity)));
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 2.2;
      sp.active = true;
      sp.life = 0.28 + Math.random() * 0.16;
      sp.maxLife = sp.life;
      sp.x = x + Math.cos(a) * 0.28;
      sp.y = y + 0.25 + Math.random() * 0.25;
      sp.z = z + Math.sin(a) * 0.28;
      sp.vx = Math.cos(a) * spd;
      sp.vy = 0.8 + Math.random() * 1.4;
      sp.vz = Math.sin(a) * spd;
      sp.scale0 = 1.15 * thick;
      sp.scale1 = 0.08;
      sp.rotX = 0;
      sp.rotY = 0;
      sp.rotZ = 0;
      sp.spinZ = 0;
    }
  }

  /**
   * Actualiza la estela continua y el halo de suelo/aire mientras `activeMode` no sea `null`.
   * En modo `'preview'` muestra el aura orbitando suavemente en el menú de personalización.
   */
  public update(
    dt: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    activeMode: 'slide' | 'jump' | 'preview' | null,
    camQuat: THREE.Quaternion
  ) {
    let effMode = activeMode;
    if (effMode === 'slide' && !this.config.onSlide) effMode = null;
    if (effMode === 'jump' && !this.config.onJump) effMode = null;
    if (!this.particlesEnabled && effMode !== 'preview') effMode = null;

    const inten = this.config.intensity;
    const thick = this.config.thickness;
    this.spinPhase += dt * (effMode === 'slide' ? 8.0 : effMode === 'preview' ? 3.8 : 5.5);

    const targetCore = effMode
      ? Math.min(1.0, (effMode === 'slide' ? 0.62 : effMode === 'preview' ? 0.72 : 0.42) * inten)
      : 0;
    this.coreOpacity = THREE.MathUtils.damp(this.coreOpacity, targetCore, effMode ? 18 : 10, dt);
    this.coreMesh.visible = this.coreOpacity > 0.02;
    if (this.coreMesh.visible) {
      this.coreMesh.position.set(x, y + (effMode === 'slide' ? 0.12 : effMode === 'preview' ? 0.09 : 0.24), z);
      this.coreMesh.rotation.y = this.spinPhase;
      const pulse = 1.0 + Math.sin(this.spinPhase * 1.7) * 0.12;
      const baseScale = effMode === 'slide' ? 1.18 : effMode === 'preview' ? 1.08 : 0.92;
      this.coreMesh.scale.setScalar(baseScale * pulse * thick);
      this.coreMat.opacity = this.coreOpacity;
    }

    this.ribbonMat.opacity = Math.min(1.0, 0.62 * inten);
    this.sparkMat.opacity = Math.min(1.0, 0.78 * inten);

    if (effMode && (this.particlesEnabled || effMode === 'preview')) {
      this.emitTimer -= dt;
      const interval = effMode === 'slide' ? 0.042 : effMode === 'preview' ? 0.095 : 0.055;
      if (this.emitTimer <= 0) {
        this.emitTimer = interval / Math.max(0.55, Math.min(1.35, inten));

        // Anillo luminoso que queda atrás en la trayectoria (o gira en preview)
        const ring = this.ribbons[this.ribbonCursor];
        this.ribbonCursor = (this.ribbonCursor + 1) % MAX_RIBBONS;
        ring.active = true;
        ring.life = effMode === 'slide' ? 0.34 : effMode === 'preview' ? 0.75 : 0.38;
        ring.maxLife = ring.life;
        ring.x = x - vx * 0.02;
        ring.y = y + (effMode === 'slide' ? 0.38 : effMode === 'preview' ? 0.14 : 0.55);
        ring.z = z - vz * 0.02;
        ring.vx = effMode === 'preview' ? 0 : -vx * 0.14;
        ring.vy = effMode === 'slide' ? 0.35 : effMode === 'preview' ? 1.55 : -vy * 0.08 + 0.18;
        ring.vz = effMode === 'preview' ? 0 : -vz * 0.14;
        ring.scale0 = (effMode === 'slide' ? 0.95 : effMode === 'preview' ? 0.85 : 0.78) * thick;
        ring.scale1 = (effMode === 'slide' ? 1.65 : effMode === 'preview' ? 1.35 : 0.22) * thick;

        if (effMode === 'slide' && Math.hypot(vx, vz) > 1.5) {
          ring.rotX = 0;
          ring.rotY = Math.atan2(vx, vz);
          ring.rotZ = Math.random() * Math.PI * 2;
        } else {
          ring.rotX = -Math.PI / 2;
          ring.rotY = 0;
          ring.rotZ = Math.random() * Math.PI * 2;
        }
        ring.spinZ = effMode === 'slide' ? 4.2 : 2.6;

        // Chispa/orbe luminoso suave que deja rastro visible en 3ª persona
        const sp = this.sparks[this.sparkCursor];
        this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
        const previewAngle = this.spinPhase * 1.4;
        sp.active = true;
        sp.life = effMode === 'preview' ? 0.65 : 0.28 + Math.random() * 0.16;
        sp.maxLife = sp.life;
        sp.x = x + (effMode === 'preview' ? Math.cos(previewAngle) * 0.62 : (Math.random() - 0.5) * 0.55);
        sp.y = y + (effMode === 'slide' ? 0.2 + Math.random() * 0.55 : effMode === 'preview' ? 0.25 : 0.35 + Math.random() * 0.6);
        sp.z = z + (effMode === 'preview' ? Math.sin(previewAngle) * 0.62 : (Math.random() - 0.5) * 0.55);
        sp.vx = effMode === 'preview' ? -Math.sin(previewAngle) * 0.45 : -vx * 0.12 + (Math.random() - 0.5) * 1.1;
        sp.vy = (effMode === 'slide' ? 0.8 : effMode === 'preview' ? 1.4 : 0.35) + Math.random() * 0.7;
        sp.vz = effMode === 'preview' ? Math.cos(previewAngle) * 0.45 : -vz * 0.12 + (Math.random() - 0.5) * 1.1;
        sp.scale0 = (effMode === 'slide' ? 1.25 : effMode === 'preview' ? 0.92 : 1.05) * thick;
        sp.scale1 = 0.08;
      }
    } else {
      this.emitTimer = 0;
    }

    let rDirty = false;
    for (let i = 0; i < MAX_RIBBONS; i++) {
      const r = this.ribbons[i];
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.ribbonsMesh.setMatrixAt(i, _dummy.matrix);
        rDirty = true;
        continue;
      }
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.rotZ += r.spinZ * dt;
      const t = 1 - r.life / r.maxLife;
      const s = THREE.MathUtils.lerp(r.scale0, r.scale1, t) * (1 - t * 0.25);
      _dummy.position.set(r.x, r.y, r.z);
      _dummy.rotation.set(r.rotX, r.rotY, r.rotZ);
      _dummy.scale.setScalar(Math.max(0.02, s));
      _dummy.updateMatrix();
      this.ribbonsMesh.setMatrixAt(i, _dummy.matrix);
      rDirty = true;
    }
    if (rDirty) this.ribbonsMesh.instanceMatrix.needsUpdate = true;

    let sDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.sparksMesh.setMatrixAt(i, _dummy.matrix);
        sDirty = true;
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      const t = 1 - sp.life / sp.maxLife;
      const s = THREE.MathUtils.lerp(sp.scale0, sp.scale1, t);
      _dummy.position.set(sp.x, sp.y, sp.z);
      _dummy.quaternion.copy(camQuat);
      _dummy.scale.setScalar(Math.max(0.02, s));
      _dummy.updateMatrix();
      this.sparksMesh.setMatrixAt(i, _dummy.matrix);
      sDirty = true;
    }
    if (sDirty) this.sparksMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose() {
    this.scene.remove(this.ribbonsMesh, this.sparksMesh, this.coreMesh);
    this.glowTex.dispose();
    this.ribbonGeo.dispose();
    this.ribbonMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.coreGeo.dispose();
    this.coreMat.dispose();
  }
}
