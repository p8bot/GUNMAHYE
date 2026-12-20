/**
 * PilotFactory.ts
 * Piloto TPS articulado (12+ partes biseladas/suavizadas) para el modo competitivo a pie
 * con soporte para: correr, agacharse, slide (piernas inclinadas), anticipación de salto,
 * flexión de rodillas al aterrizar, apuntado (ADS) y retroceso visual (kickback) en brazos/arma.
 */

import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/protocol';

export type PilotStance = 'stand' | 'crouch' | 'slide';

export interface PilotAnimInput {
  dt: number;
  speed: number;
  grounded: boolean;
  vy: number;
  stance: PilotStance;
  adsBlend: number;       // 0..1
  weaponKick: number;     // 0..1 retroceso visual de brazos/arma
  jumpAnticipation: number; // 0..1 agache previo al despegar
  landingFlex: number;    // 0..1 flexión de rodillas al aterrizar
  strafeRatio: number;    // -1..1 inclinación lateral
  hitFlash: number;       // 0..1
  reloadBlend?: number;   // 0..1 inclinación al recargar
}

export interface PilotRig {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  triggerMuzzleFlash: () => void;
  updatePalette: (cfg: VehicleConfig) => void;
  animate: (input: PilotAnimInput) => void;
  updateNameplate: (name: string, hp: number, maxHp: number, isLocal: boolean) => void;
  dispose: () => void;
}

function drawPilotNameplate(canvas: HTMLCanvasElement, name: string, hp: number, maxHp: number) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(11, 18, 30, 0.82)';
  ctx.beginPath();
  ctx.roundRect(12, 8, w - 24, h - 16, 10);
  ctx.fill();

  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 14), w / 2, 26);

  const barX = 28;
  const barY = 44;
  const barW = w - 56;
  const barH = 10;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(barX, barY, barW, barH);
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(barX, barY, barW * ratio, barH);
}

export function createPilotRig(
  initialConfig: VehicleConfig,
  contactShadowTex: THREE.CanvasTexture,
  withNameplate = true
): PilotRig {
  const root = new THREE.Group();

  // Materiales PBR con contraste limpio (casco brillante, traje mate, detalles metálicos)
  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.paintColor),
    roughness: 0.45,
    metalness: 0.25,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.accentColor),
    roughness: 0.35,
    metalness: 0.45,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.72,
    metalness: 0.2,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x102233,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x364152,
    roughness: 0.34,
    metalness: 0.78,
  });

  // Sombra de contacto en el suelo
  const shadowQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  shadowQuad.position.y = 0.04;
  root.add(shadowQuad);

  // Pivote de cadera (baja en agacharse, slide y flexión de rodillas)
  const hipsPivot = new THREE.Group();
  hipsPivot.position.y = 0.94;
  root.add(hipsPivot);

  // Pelvis / cinturón táctico
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.28), darkMat);
  pelvis.castShadow = true;
  hipsPivot.add(pelvis);

  // Torso blindado con mochila
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.1;
  hipsPivot.add(torsoPivot);

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.28, 6, 12), suitMat);
  chest.scale.set(1.12, 1.0, 0.72);
  chest.position.y = 0.28;
  chest.castShadow = true;
  torsoPivot.add(chest);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.36, 0.32), darkMat);
  vest.position.set(0, 0.3, 0.02);
  vest.castShadow = true;
  torsoPivot.add(vest);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.18), accentMat);
  pack.position.set(0, 0.32, -0.22);
  torsoPivot.add(pack);

  // Cabeza / casco con visor
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.58, 0.02);
  torsoPivot.add(headPivot);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), suitMat);
  helmet.scale.set(0.96, 1.06, 1.06);
  helmet.position.y = 0.12;
  helmet.castShadow = true;
  headPivot.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.12), visorMat);
  visor.position.set(0, 0.13, 0.16);
  headPivot.add(visor);

  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.26), accentMat);
  crest.position.set(0, 0.31, -0.02);
  headPivot.add(crest);

  // Brazos y arma principal (con pivote dedicado para ADS y retroceso kickback)
  const armsPivot = new THREE.Group();
  armsPivot.position.set(0.18, 0.44, 0.08);
  torsoPivot.add(armsPivot);

  const armGeo = new THREE.CapsuleGeometry(0.075, 0.36, 4, 8);
  armGeo.rotateX(Math.PI / 2);
  const rightArm = new THREE.Mesh(armGeo, suitMat);
  rightArm.position.set(0.08, -0.06, 0.22);
  const leftArm = new THREE.Mesh(armGeo, suitMat);
  leftArm.position.set(-0.24, -0.08, 0.28);
  leftArm.rotation.y = 0.38;
  armsPivot.add(rightArm, leftArm);

  // Rifle / lanzador táctico
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(0.04, -0.02, 0.46);
  armsPivot.add(weaponGroup);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.56), gunMetalMat);
  receiver.castShadow = true;
  weaponGroup.add(receiver);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.42, 8).rotateX(Math.PI / 2), darkMat);
  barrel.position.set(0, 0.03, 0.44);
  weaponGroup.add(barrel);

  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.14), accentMat);
  sight.position.set(0, 0.11, -0.02);
  weaponGroup.add(sight);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.03, 0.68);
  weaponGroup.add(muzzlePoint);

  // [PvP Móvil] Destello de fogonazo instantáneo en la boca del arma
  const muzzleFlash = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.16, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 })
  );
  muzzleFlash.scale.set(0.9, 0.9, 1.9);
  muzzleFlash.visible = false;
  muzzlePoint.add(muzzleFlash);
  let flashTimer = 0;

  // Piernas articuladas (muslo + pivote de rodilla + pantorrilla + bota)
  const makeLeg = (xOffset: number) => {
    const hip = new THREE.Group();
    hip.position.set(xOffset, -0.06, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.3, 4, 8), darkMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.44;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.28, 4, 8), suitMat);
    shin.position.y = -0.2;
    shin.castShadow = true;
    knee.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.28), darkMat);
    boot.position.set(0, -0.39, 0.06);
    boot.castShadow = true;
    knee.add(boot);

    hipsPivot.add(hip);
    return { hip, knee };
  };

  const legL = makeLeg(-0.14);
  const legR = makeLeg(0.14);

  // Nameplate opcional para jugadores remotos
  let nameCanvas: HTMLCanvasElement | null = null;
  let nameTex: THREE.CanvasTexture | null = null;
  let nameSprite: THREE.Sprite | null = null;
  let lastNameKey = '';
  if (withNameplate) {
    nameCanvas = document.createElement('canvas');
    nameCanvas.width = 256;
    nameCanvas.height = 68;
    nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    nameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: nameTex, depthTest: false, transparent: true })
    );
    nameSprite.scale.set(2.5, 0.68, 1);
    nameSprite.position.y = 2.45;
    nameSprite.renderOrder = 10;
    root.add(nameSprite);
  }

  let stridePhase = 0;

  return {
    root,
    muzzlePoint,
    triggerMuzzleFlash() {
      flashTimer = 0.055;
      muzzleFlash.visible = true;
      muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const sc = 0.85 + Math.random() * 0.55;
      muzzleFlash.scale.set(sc, sc, sc * 2.1);
    },
    updatePalette(cfg: VehicleConfig) {
      suitMat.color.set(cfg.paintColor);
      accentMat.color.set(cfg.accentColor);
    },
    animate(p: PilotAnimInput) {
      const { dt, speed, grounded, vy, stance, adsBlend, weaponKick, jumpAnticipation, landingFlex, strafeRatio, hitFlash, reloadBlend = 0 } = p;
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) muzzleFlash.visible = false;
      }

      // Hit flash en torso/casco
      suitMat.emissive.setHex(0xffffff);
      suitMat.emissiveIntensity = hitFlash * 0.6;

      let targetHipY = 0.94;
      let targetTorsoX = 0.06;
      let targetTorsoZ = -strafeRatio * 0.1;
      let legLX = 0;
      let legRX = 0;
      let kneeLX = 0;
      let kneeRX = 0;

      if (stance === 'slide') {
        // Postura competitiva de Slide: cadera baja, torso inclinado hacia atrás,
        // pierna delantera extendida hacia adelante y trasera recogida atrás.
        targetHipY = 0.44;
        targetTorsoX = -0.58;
        legRX = -1.25;
        kneeRX = 0.18;
        legLX = 0.65;
        kneeLX = 1.15;
      } else if (stance === 'crouch') {
        targetHipY = 0.66;
        targetTorsoX = 0.24;
        legLX = -0.62;
        legRX = -0.62;
        kneeLX = 1.18;
        kneeRX = 1.18;
      } else if (!grounded) {
        // Salto / caída: rodillas recogidas ligeramente hacia el pecho
        const airBend = vy > 0 ? 0.52 : 0.28;
        targetHipY = 0.98;
        targetTorsoX = vy > 0 ? 0.16 : -0.06;
        legLX = -airBend;
        legRX = -airBend * 0.45;
        kneeLX = airBend * 1.35;
        kneeRX = airBend * 0.95;
      } else if (speed > 0.6) {
        // Ciclo de carrera suave proporcional a la velocidad
        stridePhase += dt * (4.5 + speed * 0.62);
        const amp = Math.min(0.82, 0.24 + speed * 0.04);
        legLX = Math.sin(stridePhase) * amp;
        legRX = Math.sin(stridePhase + Math.PI) * amp;
        kneeLX = Math.max(0.05, Math.sin(stridePhase + 0.7) * amp * 1.15);
        kneeRX = Math.max(0.05, Math.sin(stridePhase + Math.PI + 0.7) * amp * 1.15);
        targetHipY = 0.94 + Math.abs(Math.cos(stridePhase)) * 0.06;
        targetTorsoX = 0.1 + Math.min(0.22, speed * 0.012);
      }

      // Anticipación de salto y flexión de rodillas al aterrizar
      const flexAmt = Math.min(1, jumpAnticipation * 0.65 + landingFlex);
      if (flexAmt > 0.01 && stance !== 'slide') {
        targetHipY -= flexAmt * 0.26;
        targetTorsoX += flexAmt * 0.24;
        legLX -= flexAmt * 0.45;
        legRX -= flexAmt * 0.45;
        kneeLX += flexAmt * 0.88;
        kneeRX += flexAmt * 0.88;
      }

      hipsPivot.position.y = THREE.MathUtils.damp(hipsPivot.position.y, targetHipY, 15, dt);
      torsoPivot.rotation.x = THREE.MathUtils.damp(torsoPivot.rotation.x, targetTorsoX, 14, dt);
      torsoPivot.rotation.z = THREE.MathUtils.damp(torsoPivot.rotation.z, targetTorsoZ, 12, dt);

      legL.hip.rotation.x = THREE.MathUtils.damp(legL.hip.rotation.x, legLX, 16, dt);
      legR.hip.rotation.x = THREE.MathUtils.damp(legR.hip.rotation.x, legRX, 16, dt);
      legL.knee.rotation.x = THREE.MathUtils.damp(legL.knee.rotation.x, kneeLX, 16, dt);
      legR.knee.rotation.x = THREE.MathUtils.damp(legR.knee.rotation.x, kneeRX, 16, dt);

      // Brazos + arma: elevación en ADS, retroceso kickback e inclinación al recargar
      const targetArmX = THREE.MathUtils.lerp(0.18, 0.1, adsBlend);
      const targetArmY = THREE.MathUtils.lerp(0.44, 0.52, adsBlend) - reloadBlend * 0.12;
      const targetArmZ = THREE.MathUtils.lerp(0.08, 0.15, adsBlend) - weaponKick * 0.2;
      armsPivot.position.x = THREE.MathUtils.damp(armsPivot.position.x, targetArmX, 18, dt);
      armsPivot.position.y = THREE.MathUtils.damp(armsPivot.position.y, targetArmY, 18, dt);
      armsPivot.position.z = THREE.MathUtils.damp(armsPivot.position.z, targetArmZ, 24, dt);
      armsPivot.rotation.x = THREE.MathUtils.damp(
        armsPivot.rotation.x,
        -weaponKick * 0.24 - torsoPivot.rotation.x * 0.45 + reloadBlend * 0.58,
        22,
        dt
      );
      armsPivot.rotation.z = THREE.MathUtils.damp(armsPivot.rotation.z, reloadBlend * 0.42, 16, dt);
      weaponGroup.position.z = 0.46 - weaponKick * 0.16;
    },
    updateNameplate(name: string, hp: number, maxHp: number, isLocal: boolean) {
      if (!nameSprite || !nameCanvas || !nameTex) return;
      nameSprite.visible = !isLocal;
      if (isLocal) return;
      const key = `${name}|${hp}|${maxHp}`;
      if (key === lastNameKey) return;
      lastNameKey = key;
      drawPilotNameplate(nameCanvas, name, hp, maxHp);
      nameTex.needsUpdate = true;
    },
    dispose() {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
      nameTex?.dispose();
    },
  };
}
