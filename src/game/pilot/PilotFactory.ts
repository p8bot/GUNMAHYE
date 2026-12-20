/**
 * PilotFactory.ts
 * [Ninja] Personaje ninja estilizado tipo chibi recreado desde la imagen de referencia:
 * - Capucha redondeada oversize con abertura facial y ojos expresivos con brillo (parpadeo suave)
 * - Traje ninja matte personalizable + cinturón, cinta cruzada y lazo en color de acento
 * - Dos katanas cruzadas en X en la espalda con hojas metálicas y empuñaduras envueltas
 * - Daga sai sujeta al frente del cinturón
 * - Manos descubiertas en tono de piel personalizable + arma táctica con fogonazo instantáneo
 * - Animaciones articuladas: correr, agacharse, slide (piernas en tijera), salto, aterrizaje, ADS, recoil y recarga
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
  adsBlend: number;
  weaponKick: number;
  jumpAnticipation: number;
  landingFlex: number;
  strafeRatio: number;
  hitFlash: number;
  reloadBlend?: number;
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

  // Materiales personalizables del ninja
  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.ninjaSuitColor || '#191d24'),
    roughness: 0.72,
    metalness: 0.08,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.ninjaBeltColor || '#dc2626'),
    roughness: 0.55,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.ninjaSkinColor || '#ffd1b3'),
    roughness: 0.62,
    metalness: 0.02,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialConfig.ninjaBladeColor || '#cbd5e1'),
    roughness: 0.22,
    metalness: 0.88,
  });
  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0x262932,
    roughness: 0.82,
    metalness: 0.08,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44a,
    roughness: 0.3,
    metalness: 0.8,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x101319 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x364152,
    roughness: 0.36,
    metalness: 0.76,
  });

  // Sombra de contacto en el suelo
  const shadowQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
  );
  shadowQuad.position.y = 0.03;
  root.add(shadowQuad);

  // Pivote de cadera (baja en agacharse, slide y flexión de rodillas)
  const hipsPivot = new THREE.Group();
  hipsPivot.position.y = 0.72;
  root.add(hipsPivot);

  // Pelvis compacta
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), suitMat);
  pelvis.scale.set(1.06, 0.72, 0.9);
  pelvis.castShadow = true;
  hipsPivot.add(pelvis);

  // Torso chibi redondeado
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.08;
  hipsPivot.add(torsoPivot);

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.24, 8, 14), suitMat);
  chest.scale.set(1.04, 1.0, 0.86);
  chest.position.y = 0.28;
  chest.castShadow = true;
  torsoPivot.add(chest);

  // Cinturón / faja ninja horizontal (color personalizable)
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.252, 0.095, 16), beltMat);
  belt.scale.set(1.06, 1, 0.9);
  belt.position.y = 0.14;
  belt.castShadow = true;
  torsoPivot.add(belt);

  // Cinta diagonal cruzando el pecho (sujeta las katanas)
  const chestStrap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.44), beltMat);
  chestStrap.position.set(0.0, 0.34, 0.0);
  chestStrap.rotation.z = -0.68;
  torsoPivot.add(chestStrap);

  // Nudo / lazo frontal del cinturón con puntas colgantes
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), beltMat);
  knot.position.set(-0.08, 0.13, 0.22);
  torsoPivot.add(knot);

  const tailGeo = new THREE.BoxGeometry(0.045, 0.18, 0.025);
  const tailL = new THREE.Mesh(tailGeo, beltMat);
  tailL.position.set(-0.11, 0.05, 0.23);
  tailL.rotation.z = 0.22;
  const tailR = new THREE.Mesh(tailGeo, beltMat);
  tailR.position.set(-0.05, 0.04, 0.23);
  tailR.rotation.z = -0.25;
  torsoPivot.add(tailL, tailR);

  // Daga SAI tucked diagonal en la parte delantera del cinturón (igual que la referencia)
  const saiGroup = new THREE.Group();
  saiGroup.position.set(-0.12, 0.14, 0.24);
  saiGroup.rotation.z = -0.45;
  saiGroup.rotation.x = 0.15;
  const saiBlade = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.24, 6), bladeMat);
  saiBlade.rotation.z = Math.PI;
  saiBlade.position.y = -0.14;
  const saiGuard = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.024), bladeMat);
  saiGuard.position.y = -0.02;
  const saiProngGeo = new THREE.CylinderGeometry(0.008, 0.01, 0.09, 5);
  const saiProngL = new THREE.Mesh(saiProngGeo, bladeMat);
  saiProngL.position.set(-0.05, -0.06, 0);
  const saiProngR = new THREE.Mesh(saiProngGeo, bladeMat);
  saiProngR.position.set(0.05, -0.06, 0);
  const saiHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.13, 6), beltMat);
  saiHilt.position.y = 0.05;
  saiGroup.add(saiBlade, saiGuard, saiProngL, saiProngR, saiHilt);
  torsoPivot.add(saiGroup);

  // Dos katanas cruzadas en X en la espalda
  const makeKatana = (angleZ: number) => {
    const k = new THREE.Group();
    k.position.set(0, 0.36, -0.24);
    k.rotation.z = angleZ;

    // Empuñadura (arriba del hombro)
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.28, 8), wrapMat);
    hilt.position.y = 0.34;
    k.add(hilt);

    // Pomo metálico
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 8), goldMat);
    pommel.position.y = 0.48;
    k.add(pommel);

    // Guardia (tsuba)
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.022, 10), goldMat);
    tsuba.position.y = 0.19;
    k.add(tsuba);

    // Hoja brillante / vaina estilizada
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.88, 0.018), bladeMat);
    blade.position.y = -0.25;
    blade.castShadow = true;
    k.add(blade);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.12, 4), bladeMat);
    tip.rotation.z = Math.PI;
    tip.scale.set(0.9, 1, 0.45);
    tip.position.y = -0.74;
    k.add(tip);

    return k;
  };
  torsoPivot.add(makeKatana(0.68), makeKatana(-0.68));

  // Cabeza oversize con capucha redondeada y rostro descubierto (chibi ninja icónico)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.84, 0.02);
  torsoPivot.add(headPivot);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 16), suitMat);
  hood.scale.set(1.04, 0.96, 1.0);
  hood.castShadow = true;
  headPivot.add(hood);

  // Cola / cinta trasera corta de la capucha (color acento/cinturón)
  const bandTailGeo = new THREE.BoxGeometry(0.075, 0.24, 0.03);
  const bandTailL = new THREE.Mesh(bandTailGeo, beltMat);
  bandTailL.position.set(-0.06, -0.02, -0.42);
  bandTailL.rotation.set(0.55, 0.1, 0.26);
  const bandTailR = new THREE.Mesh(bandTailGeo, beltMat);
  bandTailR.position.set(0.06, -0.04, -0.42);
  bandTailR.rotation.set(0.7, -0.1, -0.24);
  headPivot.add(bandTailL, bandTailR);

  // Abertura facial redondeada color piel
  const faceOpening = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.24, 8, 14), skinMat);
  faceOpening.rotation.z = Math.PI / 2;
  faceOpening.scale.set(1.0, 1.0, 0.62);
  faceOpening.position.set(0, -0.02, 0.34);
  headPivot.add(faceOpening);

  // Ojos oscuros expresivos con reflejos blancos (y grupo para parpadeo suave)
  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, -0.02, 0.435);
  headPivot.add(eyesGroup);

  const makeEye = (xPos: number) => {
    const e = new THREE.Group();
    e.position.set(xPos, 0, 0);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 10), eyeMat);
    pupil.scale.set(0.92, 1.15, 0.45);
    e.add(pupil);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), glintMat);
    glint.position.set(0.014, 0.02, 0.02);
    e.add(glint);
    return e;
  };
  eyesGroup.add(makeEye(-0.12), makeEye(0.12));

  // Brazos compactos con manos desnudas redondeadas + arma táctica para el PvP
  const armsPivot = new THREE.Group();
  armsPivot.position.set(0.18, 0.42, 0.06);
  torsoPivot.add(armsPivot);

  const armGeo = new THREE.CapsuleGeometry(0.075, 0.28, 6, 10);
  armGeo.rotateX(Math.PI / 2);

  const rightArm = new THREE.Mesh(armGeo, suitMat);
  rightArm.position.set(0.09, -0.05, 0.16);
  rightArm.castShadow = true;
  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), skinMat);
  rightHand.position.set(0.09, -0.05, 0.35);

  const leftArm = new THREE.Mesh(armGeo, suitMat);
  leftArm.position.set(-0.28, -0.07, 0.22);
  leftArm.rotation.y = 0.45;
  leftArm.castShadow = true;
  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), skinMat);
  leftHand.position.set(-0.17, -0.07, 0.38);

  armsPivot.add(rightArm, rightHand, leftArm, leftHand);

  // Rifle / lanzador compacto estilizado
  const weaponGroup = new THREE.Group();
  weaponGroup.position.set(0.05, -0.02, 0.42);
  armsPivot.add(weaponGroup);

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.46), gunMetalMat);
  receiver.castShadow = true;
  weaponGroup.add(receiver);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.36, 8).rotateX(Math.PI / 2), wrapMat);
  barrel.position.set(0, 0.025, 0.38);
  weaponGroup.add(barrel);

  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.12), beltMat);
  sight.position.set(0, 0.1, -0.02);
  weaponGroup.add(sight);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.025, 0.58);
  weaponGroup.add(muzzlePoint);

  // Destello de fogonazo instantáneo
  const muzzleFlash = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.16, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 })
  );
  muzzleFlash.scale.set(0.9, 0.9, 1.9);
  muzzleFlash.visible = false;
  muzzlePoint.add(muzzleFlash);
  let flashTimer = 0;

  // Piernas chibi articuladas (muslo + rodilla + pantorrilla + bota redondeada)
  const makeLeg = (xOffset: number) => {
    const hip = new THREE.Group();
    hip.position.set(xOffset, -0.05, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.2, 6, 10), suitMat);
    thigh.position.y = -0.17;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.34;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.076, 0.18, 6, 10), suitMat);
    shin.position.y = -0.15;
    shin.castShadow = true;
    knee.add(shin);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.11, 6, 8), suitMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.29, 0.05);
    boot.castShadow = true;
    knee.add(boot);

    hipsPivot.add(hip);
    return { hip, knee };
  };

  const legL = makeLeg(-0.14);
  const legR = makeLeg(0.14);

  // Nameplate opcional para enemigos / bot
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
    nameSprite.scale.set(2.35, 0.62, 1);
    nameSprite.position.y = 2.48;
    nameSprite.renderOrder = 10;
    root.add(nameSprite);
  }

  let stridePhase = 0;
  let blinkTimer = 2.2 + Math.random() * 2.5;
  let blinkDur = 0;
  let idleBreath = Math.random() * Math.PI * 2;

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
      suitMat.color.set(cfg.ninjaSuitColor || '#191d24');
      beltMat.color.set(cfg.ninjaBeltColor || '#dc2626');
      skinMat.color.set(cfg.ninjaSkinColor || '#ffd1b3');
      bladeMat.color.set(cfg.ninjaBladeColor || '#cbd5e1');
    },
    animate(p: PilotAnimInput) {
      const { dt, speed, grounded, vy, stance, adsBlend, weaponKick, jumpAnticipation, landingFlex, strafeRatio, hitFlash, reloadBlend = 0 } = p;

      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) muzzleFlash.visible = false;
      }

      // Parpadeo expresivo suave
      blinkTimer -= dt;
      if (blinkTimer <= 0 && blinkDur <= 0) {
        blinkDur = 0.13;
        blinkTimer = 2.6 + Math.random() * 3.0;
      }
      if (blinkDur > 0) {
        blinkDur -= dt;
        eyesGroup.scale.y = blinkDur > 0.03 ? 0.15 : 1.0;
      } else {
        eyesGroup.scale.y = 1.0;
      }

      // Hit flash en el traje
      suitMat.emissive.setHex(0xffffff);
      suitMat.emissiveIntensity = hitFlash * 0.6;

      idleBreath += dt * 3.1;
      let targetHipY = 0.72 + Math.sin(idleBreath) * 0.015;
      let targetTorsoX = 0.05;
      let targetTorsoZ = -strafeRatio * 0.12;
      let legLX = 0;
      let legRX = 0;
      let kneeLX = 0;
      let kneeRX = 0;

      if (stance === 'slide') {
        // Postura de Slide fiel a la esquina superior derecha de la imagen:
        // cadera baja, torso inclinado hacia atrás, pierna delantera estirada y trasera recogida.
        targetHipY = 0.36;
        targetTorsoX = -0.62;
        legRX = -1.28;
        kneeRX = 0.14;
        legLX = 0.6;
        kneeLX = 1.18;
      } else if (stance === 'crouch') {
        targetHipY = 0.54;
        targetTorsoX = 0.24;
        legLX = -0.64;
        legRX = -0.64;
        kneeLX = 1.18;
        kneeRX = 1.18;
      } else if (!grounded) {
        // Salto enérgico estilo ninja (rodilla delantera arriba)
        const airBend = vy > 0 ? 0.68 : 0.34;
        targetHipY = 0.8;
        targetTorsoX = vy > 0 ? 0.15 : -0.05;
        legLX = -airBend;
        legRX = -airBend * 0.32;
        kneeLX = airBend * 1.45;
        kneeRX = airBend * 0.9;
      } else if (speed > 0.6) {
        stridePhase += dt * (5.2 + speed * 0.64);
        const amp = Math.min(0.88, 0.26 + speed * 0.042);
        legLX = Math.sin(stridePhase) * amp;
        legRX = Math.sin(stridePhase + Math.PI) * amp;
        kneeLX = Math.max(0.06, Math.sin(stridePhase + 0.7) * amp * 1.2);
        kneeRX = Math.max(0.06, Math.sin(stridePhase + Math.PI + 0.7) * amp * 1.2);
        targetHipY = 0.72 + Math.abs(Math.cos(stridePhase)) * 0.07;
        targetTorsoX = 0.12 + Math.min(0.24, speed * 0.012);
      }

      // Anticipación de salto y flexión de rodillas al aterrizar
      const flexAmt = Math.min(1, jumpAnticipation * 0.65 + landingFlex);
      if (flexAmt > 0.01 && stance !== 'slide') {
        targetHipY -= flexAmt * 0.2;
        targetTorsoX += flexAmt * 0.22;
        legLX -= flexAmt * 0.45;
        legRX -= flexAmt * 0.45;
        kneeLX += flexAmt * 0.85;
        kneeRX += flexAmt * 0.85;
      }

      // Movimiento sutil de las cintas traseras con la velocidad
      const tailSway = 0.55 + Math.min(0.65, speed * 0.045) + Math.sin(idleBreath * 2.1) * 0.09;
      bandTailL.rotation.x = tailSway;
      bandTailR.rotation.x = tailSway + 0.14;

      hipsPivot.position.y = THREE.MathUtils.damp(hipsPivot.position.y, targetHipY, 15, dt);
      torsoPivot.rotation.x = THREE.MathUtils.damp(torsoPivot.rotation.x, targetTorsoX, 14, dt);
      torsoPivot.rotation.z = THREE.MathUtils.damp(torsoPivot.rotation.z, targetTorsoZ, 12, dt);

      legL.hip.rotation.x = THREE.MathUtils.damp(legL.hip.rotation.x, legLX, 16, dt);
      legR.hip.rotation.x = THREE.MathUtils.damp(legR.hip.rotation.x, legRX, 16, dt);
      legL.knee.rotation.x = THREE.MathUtils.damp(legL.knee.rotation.x, kneeLX, 16, dt);
      legR.knee.rotation.x = THREE.MathUtils.damp(legR.knee.rotation.x, kneeRX, 16, dt);

      // Brazos + arma: elevación en ADS, retroceso kickback e inclinación al recargar
      const targetArmX = THREE.MathUtils.lerp(0.18, 0.1, adsBlend);
      const targetArmY = THREE.MathUtils.lerp(0.42, 0.52, adsBlend) - reloadBlend * 0.1;
      const targetArmZ = THREE.MathUtils.lerp(0.06, 0.14, adsBlend) - weaponKick * 0.2;
      armsPivot.position.x = THREE.MathUtils.damp(armsPivot.position.x, targetArmX, 18, dt);
      armsPivot.position.y = THREE.MathUtils.damp(armsPivot.position.y, targetArmY, 18, dt);
      armsPivot.position.z = THREE.MathUtils.damp(armsPivot.position.z, targetArmZ, 24, dt);
      armsPivot.rotation.x = THREE.MathUtils.damp(
        armsPivot.rotation.x,
        -weaponKick * 0.24 - torsoPivot.rotation.x * 0.45 + reloadBlend * 0.56,
        22,
        dt
      );
      armsPivot.rotation.z = THREE.MathUtils.damp(armsPivot.rotation.z, reloadBlend * 0.42, 16, dt);
      weaponGroup.position.z = 0.42 - weaponKick * 0.16;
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
