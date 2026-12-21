/**
 * fpViewmodel.ts
 * Viewmodel en **primera persona estilo CODM** que aparece suavemente al apuntar (ADS).
 * Monta clones ligeros de las armas reales (`DL Q33 - Zealot`, `Glorious Blaze KRM` y `SMG`),
 * con alineación a la línea de mira, balanceo por giro de cámara, inclinación en slide,
 * retroceso vertical/horizontal, inmersión en recarga y fogonazo en punta del cañón.
 */

import * as THREE from 'three';
import { createDlqZealotInstance, type DlqZealotInstance } from './dlqZealotWeapon';
import { createKrmBlazeInstance, type KrmBlazeInstance } from './krmBlazeWeapon';
import type { PlayerWeaponId } from './weaponSystem';

export interface FpViewmodelUpdateInput {
  dt: number;
  weaponId: PlayerWeaponId;
  adsBlend: number;
  isSliding: boolean;
  isGrounded: boolean;
  isReloading: boolean;
  horizSpeed: number;
  recoilImpulse: number;
  lookDeltaX: number;
  lookDeltaY: number;
}

export class FirstPersonViewmodel {
  public readonly root = new THREE.Group();
  private weaponMount = new THREE.Group();

  private sniperGroup = new THREE.Group();
  private shotgunGroup = new THREE.Group();
  private smgGroup = new THREE.Group();

  private dlqInst: DlqZealotInstance | null = null;
  private krmInst: KrmBlazeInstance | null = null;

  private fallbackSniper: THREE.Group;
  private fallbackShotgun: THREE.Group;

  private flashMesh: THREE.Mesh;
  private flashTimer = 0;

  private swayX = 0;
  private swayY = 0;
  private bobPhase = 0;
  private slideCant = 0;
  private reloadDip = 0;

  // Configuraciones de posición en espacio de cámara (mira -Z)
  // En Three.js, la cámara mira hacia -Z, arriba es +Y, derecha es +X.
  private readonly hipPos: Record<PlayerWeaponId, THREE.Vector3> = {
    rifle: new THREE.Vector3(0.32, -0.28, -0.58),
    shotgun: new THREE.Vector3(0.3, -0.26, -0.52),
    smg: new THREE.Vector3(0.26, -0.22, -0.44),
  };

  private readonly adsPos: Record<PlayerWeaponId, THREE.Vector3> = {
    rifle: new THREE.Vector3(0.0, -0.17, -0.42),
    shotgun: new THREE.Vector3(0.0, -0.15, -0.40),
    smg: new THREE.Vector3(0.0, -0.115, -0.31),
  };

  private readonly curPos = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.root.name = 'fp_viewmodel_root';
    this.root.visible = false;
    this.root.add(this.weaponMount);

    // Materiales compartidos ligeros para el SMG y fallbacks temporales
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.8 });
    const gunDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.4 });
    const accentCyan = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.5,
      roughness: 0.2,
      metalness: 0.6,
    });
    const accentOrange = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.45, metalness: 0.2 });

    // --- Fallback Sniper (mientras carga dl_q33_-_zealot.glb) ---
    this.fallbackSniper = new THREE.Group();
    const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.085, 0.52), gunMetal);
    const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.56, 8).rotateX(Math.PI / 2), gunDark);
    sBarrel.position.set(0, 0.02, -0.46);
    const sScope = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.28, 10).rotateX(Math.PI / 2), gunDark);
    sScope.position.set(0, 0.095, -0.02);
    this.fallbackSniper.add(sBody, sBarrel, sScope);
    this.sniperGroup.add(this.fallbackSniper);

    // --- Fallback Escopeta (mientras carga glorious_blaze_krm.glb) ---
    this.fallbackShotgun = new THREE.Group();
    const sgBody = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.1, 0.38), gunMetal);
    const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.42, 8).rotateX(Math.PI / 2), gunDark);
    sgBarrel.position.set(0, 0.026, -0.34);
    const sgPump = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.056, 0.16), accentOrange);
    sgPump.position.set(0, -0.025, -0.26);
    this.fallbackShotgun.add(sgBody, sgBarrel, sgPump);
    this.shotgunGroup.add(this.fallbackShotgun);

    // --- SMG táctico con mira holográfica estilo CODM (apunta hacia -Z) ---
    const mBody = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.09, 0.34), gunMetal);
    const mTopRail = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.018, 0.24), gunDark);
    mTopRail.position.set(0, 0.05, -0.03);
    const mBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 8).rotateX(Math.PI / 2), gunDark);
    mBarrel.position.set(0, 0.018, -0.24);
    const mTip = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.045, 8).rotateX(Math.PI / 2), accentCyan);
    mTip.position.set(0, 0.018, -0.34);
    const mMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.054), gunDark);
    mMag.position.set(0, -0.095, -0.06);
    mMag.rotation.x = -0.18;
    // Aro óptico holográfico abierto (se alinea al centro en ADS)
    const holoFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.056, 0.03), gunDark);
    holoFrameL.position.set(-0.028, 0.088, 0.02);
    const holoFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.056, 0.03), gunDark);
    holoFrameR.position.set(0.028, 0.088, 0.02);
    const holoFrameT = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.008, 0.03), gunDark);
    holoFrameT.position.set(0, 0.114, 0.02);
    const holoDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0042, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    holoDot.position.set(0, 0.088, 0.015);
    const sideStripeL = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.014, 0.16), accentOrange);
    sideStripeL.position.set(0, 0.014, -0.02);
    this.smgGroup.add(
      mBody,
      mTopRail,
      mBarrel,
      mTip,
      mMag,
      holoFrameL,
      holoFrameR,
      holoFrameT,
      holoDot,
      sideStripeL
    );

    // Las instancias GLB (DLQ y KRM) apuntan hacia +Z; rotarlas Math.PI las alinea con -Z (cámara FP)
    this.sniperGroup.rotation.y = 0;
    this.shotgunGroup.rotation.y = 0;

    this.weaponMount.add(this.sniperGroup, this.shotgunGroup, this.smgGroup);

    // Fogonazo sutil al disparar en 1ra persona
    this.flashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.flashMesh.visible = false;
    this.weaponMount.add(this.flashMesh);

    camera.add(this.root);
  }

  public setDlqTemplate(template: THREE.Group) {
    if (this.dlqInst) {
      this.sniperGroup.remove(this.dlqInst.group);
      this.dlqInst.dispose();
    }
    const inst = createDlqZealotInstance(template, true);
    inst.group.rotation.y = Math.PI; // +Z -> -Z (mirando hacia el frente de la cámara)
    inst.group.scale.setScalar(0.82);
    this.dlqInst = inst;
    this.fallbackSniper.visible = false;
    this.sniperGroup.add(inst.group);
    inst.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).castShadow = false;
        (o as THREE.Mesh).receiveShadow = false;
      }
    });
  }

  public setKrmTemplate(template: THREE.Group) {
    if (this.krmInst) {
      this.shotgunGroup.remove(this.krmInst.group);
      this.krmInst.dispose();
    }
    const inst = createKrmBlazeInstance(template);
    inst.group.rotation.y = Math.PI; // +Z -> -Z
    inst.group.scale.setScalar(0.86);
    this.krmInst = inst;
    this.fallbackShotgun.visible = false;
    this.shotgunGroup.add(inst.group);
    inst.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).castShadow = false;
        (o as THREE.Mesh).receiveShadow = false;
      }
    });
  }

  public triggerShot(weaponId: PlayerWeaponId) {
    this.flashTimer = weaponId === 'shotgun' ? 0.068 : 0.048;
    this.flashMesh.visible = true;
    this.flashMesh.rotation.z = Math.random() * Math.PI * 2;
    const fz = weaponId === 'rifle' ? -0.92 : weaponId === 'shotgun' ? -0.68 : -0.38;
    const fy = weaponId === 'rifle' ? 0.045 : weaponId === 'shotgun' ? 0.04 : 0.02;
    this.flashMesh.position.set(0, fy, fz);
    const s = weaponId === 'shotgun' ? 1.45 : weaponId === 'rifle' ? 1.25 : 0.8;
    this.flashMesh.scale.set(s, s, s * 1.4);
    if (weaponId === 'rifle') this.dlqInst?.triggerShotFlash();
    if (weaponId === 'shotgun') this.krmInst?.triggerBlazeFlash();
  }

  public update(inp: FpViewmodelUpdateInput) {
    const { dt, weaponId, adsBlend, isSliding, isGrounded, isReloading, horizSpeed, recoilImpulse, lookDeltaX, lookDeltaY } = inp;

    // Mostrar el viewmodel 1P cuando el usuario entra en ADS (estilo CODM)
    // Para el Sniper, ocultar el modelo 3D al abrir por completo el lente telescópico (> 0.72)
    const sniperOverlayFull = weaponId === 'rifle' && adsBlend > 0.72;
    const visible = adsBlend > 0.14 && !sniperOverlayFull;
    this.root.visible = visible;
    if (!visible) return;

    this.sniperGroup.visible = weaponId === 'rifle';
    this.shotgunGroup.visible = weaponId === 'shotgun';
    this.smgGroup.visible = weaponId === 'smg';

    if (weaponId === 'rifle') this.dlqInst?.update(dt);
    if (weaponId === 'shotgun') this.krmInst?.update(dt);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashMesh.visible = false;
    }

    // Balanceo táctico por giro de cámara + respiración
    const targetSwayX = THREE.MathUtils.clamp(-lookDeltaX * 0.0014, -0.045, 0.045);
    const targetSwayY = THREE.MathUtils.clamp(lookDeltaY * 0.0012, -0.038, 0.038);
    this.swayX = THREE.MathUtils.damp(this.swayX, targetSwayX, 14, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, targetSwayY, 14, dt);

    const bobScale = THREE.MathUtils.lerp(1.0, 0.22, adsBlend);
    const rate = horizSpeed > 1.2 && isGrounded ? (isSliding ? 2 : 9.5) : 1.9;
    this.bobPhase += dt * rate;
    const bobX = Math.cos(this.bobPhase) * (horizSpeed > 1.2 && isGrounded ? 0.014 : 0.003) * bobScale;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * (horizSpeed > 1.2 && isGrounded ? 0.018 : 0.003) * bobScale;

    this.slideCant = THREE.MathUtils.damp(this.slideCant, isSliding ? 0.28 : 0, 10, dt);
    this.reloadDip = THREE.MathUtils.damp(this.reloadDip, isReloading ? 1 : 0, 9, dt);

    // Interpolar suavemente entre posición de cadera y mira centrada (CODM ADS)
    const hip = this.hipPos[weaponId];
    const ads = this.adsPos[weaponId];
    const t = THREE.MathUtils.clamp((adsBlend - 0.14) / 0.86, 0, 1);
    const ease = t * t * (3 - 2 * t);
    this.curPos.lerpVectors(hip, ads, ease);

    const kickZ = recoilImpulse * (weaponId === 'shotgun' ? 0.12 : weaponId === 'rifle' ? 0.14 : 0.045);
    const kickPitch = recoilImpulse * (weaponId === 'shotgun' ? 0.22 : weaponId === 'rifle' ? 0.2 : 0.065);

    this.weaponMount.position.set(
      this.curPos.x + this.swayX + bobX,
      this.curPos.y + this.swayY - bobY - this.reloadDip * 0.2,
      this.curPos.z + kickZ
    );
    this.weaponMount.rotation.order = 'YXZ';
    this.weaponMount.rotation.set(
      kickPitch - this.reloadDip * 0.65,
      this.swayX * 1.4,
      this.slideCant + this.reloadDip * 0.28
    );
  }

  public dispose() {
    if (this.dlqInst) {
      this.sniperGroup.remove(this.dlqInst.group);
      this.dlqInst.dispose();
      this.dlqInst = null;
    }
    if (this.krmInst) {
      this.shotgunGroup.remove(this.krmInst.group);
      this.krmInst.dispose();
      this.krmInst = null;
    }
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
    this.root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const m = obj as THREE.Mesh;
      m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
      else m.material.dispose();
    });
  }
}
