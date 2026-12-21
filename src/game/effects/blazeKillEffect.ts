/**
 * blazeKillEffect.ts
 * Efecto de muerte legendario (~2.8 segundos) exclusivo al eliminar enemigos
 * con la escopeta **Glorious Blaze KRM**:
 *   - Onda expansiva / runa de fuego en el suelo
 *   - Doble vórtice vertical de llamas girando y elevándose (additive blending)
 *   - Dos anillos orbitales ascendentes de oro y fuego
 *   - Luz puntual naranja intensa que ilumina el entorno y se apaga suavemente
 */

import * as THREE from 'three';

interface ActiveBlazeKill {
  group: THREE.Group;
  ringGround: THREE.Mesh;
  ringGroundMat: THREE.MeshBasicMaterial;
  pillarOuter: THREE.Mesh;
  pillarOuterMat: THREE.MeshBasicMaterial;
  pillarInner: THREE.Mesh;
  pillarInnerMat: THREE.MeshBasicMaterial;
  haloA: THREE.Mesh;
  haloAMat: THREE.MeshBasicMaterial;
  haloB: THREE.Mesh;
  haloBMat: THREE.MeshBasicMaterial;
  flashLight: THREE.PointLight;
  age: number;
  duration: number;
}

const KILL_FX_DURATION = 2.8;

export class BlazeKillEffectPool {
  private scene: THREE.Scene;
  private active: ActiveBlazeKill[] = [];

  // Geometrías compartidas ligeras (0 GC al disparar eliminaciones)
  private groundRingGeo = new THREE.RingGeometry(0.45, 1.0, 28);
  private pillarOuterGeo = new THREE.CylinderGeometry(1.15, 0.42, 4.6, 16, 1, true);
  private pillarInnerGeo = new THREE.CylinderGeometry(0.55, 0.2, 3.8, 12, 1, true);
  private haloGeo = new THREE.TorusGeometry(0.95, 0.055, 6, 24);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.groundRingGeo.rotateX(-Math.PI * 0.5);
    this.haloGeo.rotateX(Math.PI * 0.5);
    this.pillarOuterGeo.translate(0, 2.3, 0);
    this.pillarInnerGeo.translate(0, 1.9, 0);
  }

  spawn(x: number, y: number, z: number) {
    const group = new THREE.Group();
    group.position.set(x, y + 0.05, z);

    const ringGroundMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringGround = new THREE.Mesh(this.groundRingGeo, ringGroundMat);

    const pillarOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff4500,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillarOuter = new THREE.Mesh(this.pillarOuterGeo, pillarOuterMat);

    const pillarInnerMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillarInner = new THREE.Mesh(this.pillarInnerGeo, pillarInnerMat);

    const haloAMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloA = new THREE.Mesh(this.haloGeo, haloAMat);
    haloA.position.y = 0.6;

    const haloBMat = new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloB = new THREE.Mesh(this.haloGeo, haloBMat);
    haloB.position.y = 1.1;

    const flashLight = new THREE.PointLight(0xff7722, 6.5, 16);
    flashLight.position.set(0, 1.4, 0);

    group.add(ringGround, pillarOuter, pillarInner, haloA, haloB, flashLight);
    this.scene.add(group);

    this.active.push({
      group,
      ringGround,
      ringGroundMat,
      pillarOuter,
      pillarOuterMat,
      pillarInner,
      pillarInnerMat,
      haloA,
      haloAMat,
      haloB,
      haloBMat,
      flashLight,
      age: 0,
      duration: KILL_FX_DURATION,
    });

    // Máximo 4 efectos simultáneos para mantener FPS altos en móvil
    if (this.active.length > 4) {
      this.removeAt(0);
    }
  }

  private removeAt(idx: number) {
    const fx = this.active[idx];
    this.scene.remove(fx.group);
    fx.ringGroundMat.dispose();
    fx.pillarOuterMat.dispose();
    fx.pillarInnerMat.dispose();
    fx.haloAMat.dispose();
    fx.haloBMat.dispose();
    fx.flashLight.dispose();
    this.active.splice(idx, 1);
  }

  update(dt: number) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      if (fx.age >= fx.duration) {
        this.removeAt(i);
        continue;
      }
      const t = fx.age / fx.duration;
      const easeOut = 1 - Math.pow(1 - t, 2.4);
      const fade = t < 0.14 ? t / 0.14 : Math.max(0, 1 - (t - 0.14) / 0.86);

      // Runa/onda expansiva en el suelo
      const ringScale = 0.7 + easeOut * 3.8;
      fx.ringGround.scale.set(ringScale, ringScale, 1);
      fx.ringGroundMat.opacity = fade * 0.92;

      // Vórtice exterior de fuego girando y subiendo
      const pOuterY = 0.25 + easeOut * 1.1;
      const pOuterS = 0.85 + Math.sin(t * Math.PI) * 0.65;
      fx.pillarOuter.position.y = pOuterY;
      fx.pillarOuter.scale.set(pOuterS, 0.55 + Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) * 0.95, pOuterS);
      fx.pillarOuter.rotation.y += dt * 4.8;
      fx.pillarOuterMat.opacity = fade * 0.48;

      // Núcleo solar amarillo-dorado interior
      const pInnerS = 0.65 + (1 - t) * 0.75;
      fx.pillarInner.position.y = 0.15 + easeOut * 1.65;
      fx.pillarInner.scale.set(pInnerS, 0.75 + Math.sin(t * Math.PI) * 0.85, pInnerS);
      fx.pillarInner.rotation.y -= dt * 6.5;
      fx.pillarInnerMat.opacity = Math.pow(fade, 1.35) * 0.72;

      // Dos anillos orbitales que ascienden alrededor de la columna
      fx.haloA.position.y = 0.35 + t * 3.9;
      fx.haloA.scale.setScalar(0.65 + t * 1.4);
      fx.haloA.rotation.x = Math.PI * 0.5 + Math.sin(fx.age * 3.2) * 0.22;
      fx.haloA.rotation.z = fx.age * 3.6;
      fx.haloAMat.opacity = fade * 0.9;

      fx.haloB.position.y = 0.9 + t * 4.4;
      fx.haloB.scale.setScalar(1.25 - t * 0.35);
      fx.haloB.rotation.x = Math.PI * 0.5 - Math.cos(fx.age * 2.8) * 0.28;
      fx.haloB.rotation.z = -fx.age * 4.1;
      fx.haloBMat.opacity = fade * 0.82;

      // Flash de luz puntual decae más rápido para no quemar la escena
      fx.flashLight.intensity = Math.max(0, (1 - t * 1.9) * 6.5);
    }
  }

  dispose() {
    while (this.active.length > 0) this.removeAt(0);
    this.groundRingGeo.dispose();
    this.pillarOuterGeo.dispose();
    this.pillarInnerGeo.dispose();
    this.haloGeo.dispose();
  }
}
