/**
 * animRig.ts
 * Esqueleto articulado real con pivotes anatómicos independientes:
 *   root -> lowerBodyPivot (cadera/piernas: sigue moveYaw)
 *        -> pelvisPivot -> leftHip  -> leftKnee  -> leftAnkle
 *                       -> rightHip -> rightKnee -> rightAnkle
 *        -> spinePivot (torso/cabeza/brazos: sigue aimYaw/aimPitch de cámara)
 *           -> chestPivot -> neckPivot -> headPivot (capucha ninja + ojos con parpadeo)
 *                         -> leftShoulder  -> leftElbow  -> leftHand
 *                         -> rightShoulder -> rightElbow -> rightHand -> weapon -> muzzlePoint
 *
 * Incluye ground-snap de pisada para que las botas nunca floten ni atraviesen el suelo.
 *
 * ============================================================================
 * DONDE ENCHUFAR UN MODELO .GLB REAL CON ANIMACIONES DE BLENDER:
 * ----------------------------------------------------------------------------
 * 1. Coloca tu archivo en `public/models/ninja.glb` (con esqueleto humanoide
 *    y clips nombrados: `Idle`, `Walk`, `Sprint`, `Slide`, `Jump`, `Fall`, `Land`).
 * 2. Importa `GLTFLoader` desde `three/addons/loaders/GLTFLoader.js` y crea
 *    un `const mixer = new THREE.AnimationMixer(gltf.scene)`.
 * 3. Reemplaza los grupos procedurales dentro de `createAnimRig` por:
 *      const gltf = await loader.loadAsync('/models/ninja.glb');
 *      root.add(gltf.scene);
 *      const spineBone = gltf.scene.getObjectByName('Spine');
 *      const muzzleBone = gltf.scene.getObjectByName('MuzzleSocket');
 * 4. En `applyPose(pose)`, en vez de asignar rotaciones a los pivotes manuales,
 *    aplica `action.setEffectiveWeight(pose.weights[state])` a cada `AnimationAction`
 *    y suma la rotación desacoplada de cámara (`pose.upperBodyYawOffset`, `aimPitch`)
 *    únicamente al hueso `spineBone` y `headBone` en late-update.
 * ============================================================================
 */

import * as THREE from 'three';

export interface AnimPose {
  // Orientación desacoplada
  moveYaw: number;
  upperBodyYawOffset: number; // aimYaw - moveYaw
  aimPitch: number;

  // Cadera y peso
  pelvisY: number;
  pelvisShiftX: number;
  pelvisTiltZ: number;
  pelvisRollX: number;

  // Piernas (cadera, rodilla, tobillo)
  leftHipQ: THREE.Quaternion;
  rightHipQ: THREE.Quaternion;
  leftKneeX: number;
  rightKneeX: number;
  leftAnkleX: number;
  rightAnkleX: number;

  // Tren superior (columna, pecho, cabeza)
  spineX: number;
  spineZ: number;
  chestBreath: number;
  headX: number;
  headZ: number;

  // Hombros, codos y retroceso de arma
  leftShoulderQ: THREE.Quaternion;
  rightShoulderQ: THREE.Quaternion;
  leftElbowX: number;
  rightElbowX: number;
  weaponKickZ: number;
  weaponKickPitch: number;
  adsBlend: number;

  // Visual extra
  speed: number;
  grounded: boolean;
  hitFlash: number;
  tailFlutter: number;
}

export interface AnimRigColors {
  suit: string;
  belt: string;
  skin: string;
  blade: string;
}

export interface AnimRig {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  grapplePoint: THREE.Object3D;
  triggerMuzzleFlash: (scaleMult?: number) => void;
  setWeaponStyle: (style: 'rifle' | 'shotgun' | 'smg') => void;
  setColors: (colors: Partial<AnimRigColors>) => void;
  setHeadVisible: (visible: boolean) => void;
  applyPose: (pose: AnimPose, dt: number) => void;
  dispose: () => void;
}

// Helpers reutilizables para ground-snap sin allocaciones por frame
const _footL = new THREE.Vector3();
const _footR = new THREE.Vector3();

export function createAnimRig(contactShadowTex: THREE.CanvasTexture, initialColors?: Partial<AnimRigColors>): AnimRig {
  const root = new THREE.Group();

  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialColors?.suit ?? '#191d24'),
    roughness: 0.7,
    metalness: 0.1,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialColors?.belt ?? '#dc2626'),
    roughness: 0.52,
    metalness: 0.14,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialColors?.skin ?? '#ffd1b3'),
    roughness: 0.62,
    metalness: 0.02,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialColors?.blade ?? '#cbd5e1'),
    roughness: 0.22,
    metalness: 0.88,
  });
  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0x262b35,
    roughness: 0.82,
    metalness: 0.08,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44a,
    roughness: 0.28,
    metalness: 0.82,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f1218 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.78,
  });

  // Sombra de contacto pegada al suelo (evita sensación de flotación)
  const shadowQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(1.65, 1.65).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  shadowQuad.position.y = 0.025;
  root.add(shadowQuad);

  // ---- TREN INFERIOR (sigue moveYaw) ----
  const lowerBodyPivot = new THREE.Group();
  root.add(lowerBodyPivot);

  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.y = 0.76;
  lowerBodyPivot.add(pelvisPivot);

  const pelvisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 10), suitMat);
  pelvisMesh.scale.set(1.08, 0.74, 0.9);
  pelvisMesh.castShadow = true;
  pelvisPivot.add(pelvisMesh);

  // Construcción de pierna con pivotes reales: cadera -> rodilla -> tobillo
  const buildLeg = (sideX: number) => {
    const hip = new THREE.Group();
    hip.position.set(sideX, -0.04, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.22, 6, 10), suitMat);
    thigh.position.y = -0.19;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.37;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.21, 6, 10), suitMat);
    shin.position.y = -0.17;
    shin.castShadow = true;
    knee.add(shin);

    const ankle = new THREE.Group();
    ankle.position.y = -0.34;
    knee.add(ankle);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.12, 6, 8), suitMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.02, 0.055);
    boot.castShadow = true;
    ankle.add(boot);

    // Marcador exacto de la suela del pie para ground-snap
    const solePoint = new THREE.Object3D();
    solePoint.position.set(0, -0.085, 0.05);
    ankle.add(solePoint);

    pelvisPivot.add(hip);
    return { hip, knee, ankle, solePoint };
  };

  const legL = buildLeg(-0.145);
  const legR = buildLeg(0.145);

  // ---- TREN SUPERIOR (desacoplado: sigue aimYaw / aimPitch de la cámara) ----
  const spinePivot = new THREE.Group();
  spinePivot.position.y = 0.06;
  pelvisPivot.add(spinePivot);

  const chestPivot = new THREE.Group();
  chestPivot.position.y = 0.22;
  spinePivot.add(chestPivot);

  const torsoMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.235, 0.26, 8, 14), suitMat);
  torsoMesh.scale.set(1.06, 1.0, 0.86);
  torsoMesh.position.y = 0.06;
  torsoMesh.castShadow = true;
  chestPivot.add(torsoMesh);

  // Cinturón / faja ninja + cinta cruzada + lazo + daga sai
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.25, 0.09, 16), beltMat);
  belt.scale.set(1.08, 1, 0.9);
  belt.position.y = -0.09;
  chestPivot.add(belt);

  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.62, 0.43), beltMat);
  strap.position.set(0, 0.1, 0);
  strap.rotation.z = -0.68;
  chestPivot.add(strap);

  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), beltMat);
  knot.position.set(-0.08, -0.1, 0.22);
  chestPivot.add(knot);

  const sai = new THREE.Group();
  sai.position.set(-0.12, -0.1, 0.23);
  sai.rotation.set(0.14, 0, -0.45);
  const saiBlade = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.22, 6), bladeMat);
  saiBlade.rotation.z = Math.PI;
  saiBlade.position.y = -0.13;
  const saiGuard = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.022), bladeMat);
  saiGuard.position.y = -0.02;
  const saiHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.12, 6), beltMat);
  saiHilt.position.y = 0.05;
  sai.add(saiBlade, saiGuard, saiHilt);
  chestPivot.add(sai);

  // Dos katanas cruzadas en X en la espalda
  const buildKatana = (rotZ: number) => {
    const k = new THREE.Group();
    k.position.set(0, 0.12, -0.24);
    k.rotation.z = rotZ;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.025, 0.28, 8), wrapMat);
    hilt.position.y = 0.34;
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.04, 8), goldMat);
    pommel.position.y = 0.48;
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.022, 10), goldMat);
    tsuba.position.y = 0.19;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.86, 0.018), bladeMat);
    blade.position.y = -0.25;
    blade.castShadow = true;
    k.add(hilt, pommel, tsuba, blade);
    return k;
  };
  chestPivot.add(buildKatana(0.68), buildKatana(-0.68));

  // Cuello y cabeza chibi ninja
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.36, 0.01);
  chestPivot.add(neckPivot);

  const headPivot = new THREE.Group();
  headPivot.position.y = 0.24;
  neckPivot.add(headPivot);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.41, 20, 16), suitMat);
  hood.scale.set(1.04, 0.96, 1.0);
  hood.castShadow = true;
  headPivot.add(hood);

  // Cintas traseras de la capucha que ondean con la velocidad
  const tailGeo = new THREE.BoxGeometry(0.072, 0.26, 0.028);
  const bandTailL = new THREE.Mesh(tailGeo, beltMat);
  bandTailL.position.set(-0.065, -0.02, -0.41);
  bandTailL.rotation.set(0.55, 0.1, 0.25);
  const bandTailR = new THREE.Mesh(tailGeo, beltMat);
  bandTailR.position.set(0.065, -0.04, -0.41);
  bandTailR.rotation.set(0.7, -0.1, -0.22);
  headPivot.add(bandTailL, bandTailR);

  // Abertura facial + ojos expresivos con parpadeo
  const faceWin = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.23, 8, 14), skinMat);
  faceWin.rotation.z = Math.PI / 2;
  faceWin.scale.set(1, 1, 0.6);
  faceWin.position.set(0, -0.02, 0.34);
  headPivot.add(faceWin);

  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, -0.02, 0.43);
  headPivot.add(eyesGroup);
  const buildEye = (x: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, 0);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.043, 10, 10), eyeMat);
    pupil.scale.set(0.9, 1.15, 0.42);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), glintMat);
    glint.position.set(0.014, 0.019, 0.018);
    g.add(pupil, glint);
    return g;
  };
  eyesGroup.add(buildEye(-0.115), buildEye(0.115));

  // Brazos articulados reales: hombro -> codo -> mano (+ arma en mano derecha)
  const buildArm = (sideX: number, withWeapon: boolean) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideX, 0.2, 0.02);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 5, 8), suitMat);
    upperArm.position.y = -0.15;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 5, 8), suitMat);
    forearm.position.y = -0.14;
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.066, 10, 8), skinMat);
    hand.position.y = -0.27;
    elbow.add(hand);

    let weaponGroup: THREE.Group | null = null;
    let muzzlePoint: THREE.Object3D | null = null;
    let rifleMesh: THREE.Group | null = null;
    let shotgunMesh: THREE.Group | null = null;
    let smgMesh: THREE.Group | null = null;

    if (withWeapon) {
      weaponGroup = new THREE.Group();
      weaponGroup.position.set(0, -0.26, 0.08);
      weaponGroup.rotation.x = Math.PI * 0.5;

      // 1. Carabina (rifle)
      rifleMesh = new THREE.Group();
      const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.125, 0.44), gunMat);
      rBody.castShadow = true;
      const rBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.032, 0.34, 8).rotateX(Math.PI / 2),
        wrapMat
      );
      rBarrel.position.set(0, 0.022, 0.34);
      const rSight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.052, 0.11), beltMat);
      rSight.position.set(0, 0.092, -0.02);
      rifleMesh.add(rBody, rBarrel, rSight);

      // 2. Escopeta táctica (doble tubo + guardamanos naranja/oscuro)
      shotgunMesh = new THREE.Group();
      const sReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.135, 0.42), gunMat);
      sReceiver.castShadow = true;
      const sBarrelTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.038, 0.46, 8).rotateX(Math.PI / 2),
        wrapMat
      );
      sBarrelTop.position.set(0, 0.036, 0.35);
      const sTubeBot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.38, 8).rotateX(Math.PI / 2),
        bladeMat
      );
      sTubeBot.position.set(0, -0.022, 0.29);
      const sPump = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.075, 0.2), beltMat);
      sPump.position.set(0, -0.025, 0.26);
      shotgunMesh.add(sReceiver, sBarrelTop, sTubeBot, sPump);
      shotgunMesh.visible = false;

      // 3. Subfusil compacto (SMG)
      smgMesh = new THREE.Group();
      const mBody = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.12, 0.3), gunMat);
      mBody.castShadow = true;
      const mMag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.19, 0.068), wrapMat);
      mMag.position.set(0, -0.13, 0.04);
      mMag.rotation.x = 0.16;
      const mTip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8).rotateX(Math.PI / 2),
        bladeMat
      );
      mTip.position.set(0, 0.022, 0.22);
      const mStripe = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.035, 0.1), beltMat);
      mStripe.position.set(0, 0.045, 0.02);
      smgMesh.add(mBody, mMag, mTip, mStripe);
      smgMesh.visible = false;

      muzzlePoint = new THREE.Object3D();
      muzzlePoint.position.set(0, 0.022, 0.54);
      weaponGroup.add(rifleMesh, shotgunMesh, smgMesh, muzzlePoint);
      elbow.add(weaponGroup);
    }

    chestPivot.add(shoulder);
    return { shoulder, elbow, weaponGroup, muzzlePoint, rifleMesh, shotgunMesh, smgMesh };
  };

  const armL = buildArm(-0.29, false);
  const armR = buildArm(0.29, true);
  const muzzlePoint = armR.muzzlePoint!;

  // Pistola de gancho compacta en la muñeca/mano libre izquierda (accesorio táctico, no arma)
  const grappleGadget = new THREE.Group();
  grappleGadget.position.set(0, -0.25, 0.055);
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.072, 0.16), gunMat);
  const gNozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.09, 6).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  gNozzle.position.set(0, 0.008, 0.1);
  grappleGadget.add(gBody, gNozzle);
  armL.elbow.add(grappleGadget);
  const grapplePoint = new THREE.Object3D();
  grapplePoint.position.set(0, 0.008, 0.14);
  grappleGadget.add(grapplePoint);

  // Destello de disparo instantáneo en boca del arma
  const muzzleFlash = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.16, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.96 })
  );
  muzzleFlash.scale.set(0.9, 0.9, 2.0);
  muzzleFlash.visible = false;
  muzzlePoint.add(muzzleFlash);
  let flashTimer = 0;

  let blinkTimer = 2.5;
  let blinkDur = 0;

  return {
    root,
    muzzlePoint,
    grapplePoint,
    triggerMuzzleFlash(scaleMult = 1.0) {
      flashTimer = scaleMult > 1.2 ? 0.075 : 0.05;
      muzzleFlash.visible = true;
      muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const s = (0.85 + Math.random() * 0.45) * scaleMult;
      muzzleFlash.scale.set(s, s, s * 2.1);
    },
    setWeaponStyle(style: 'rifle' | 'shotgun' | 'smg') {
      if (armR.rifleMesh) armR.rifleMesh.visible = style === 'rifle';
      if (armR.shotgunMesh) armR.shotgunMesh.visible = style === 'shotgun';
      if (armR.smgMesh) armR.smgMesh.visible = style === 'smg';
      if (style === 'shotgun') muzzlePoint.position.set(0, 0.035, 0.61);
      else if (style === 'smg') muzzlePoint.position.set(0, 0.022, 0.34);
      else muzzlePoint.position.set(0, 0.022, 0.54);
    },
    setColors(colors: Partial<AnimRigColors>) {
      if (colors.suit) suitMat.color.set(colors.suit);
      if (colors.belt) beltMat.color.set(colors.belt);
      if (colors.skin) skinMat.color.set(colors.skin);
      if (colors.blade) bladeMat.color.set(colors.blade);
    },
    setHeadVisible(visible: boolean) {
      headPivot.visible = visible;
    },
    applyPose(p: AnimPose, dt: number) {
      // Garantiza que la raíz no se rote dos veces: solo lowerBodyPivot aplica moveYaw
      root.rotation.set(0, 0, 0);
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) muzzleFlash.visible = false;
      }

      // Parpadeo natural
      blinkTimer -= dt;
      if (blinkTimer <= 0 && blinkDur <= 0) {
        blinkDur = 0.12;
        blinkTimer = 2.6 + Math.random() * 3.0;
      }
      if (blinkDur > 0) {
        blinkDur -= dt;
        eyesGroup.scale.y = blinkDur > 0.025 ? 0.14 : 1.0;
      } else {
        eyesGroup.scale.y = 1.0;
      }

      // Hit flash visual sobre el traje
      suitMat.emissive.setHex(0xffffff);
      suitMat.emissiveIntensity = p.hitFlash * 0.65;

      // 1. Tren inferior gira hacia la dirección real del movimiento (moveYaw)
      lowerBodyPivot.rotation.y = p.moveYaw;

      // 2. Cadera y pivotes de piernas (con quaternions mezclados por la state machine)
      pelvisPivot.position.set(p.pelvisShiftX, p.pelvisY, 0);
      pelvisPivot.rotation.set(p.pelvisRollX, 0, p.pelvisTiltZ);

      legL.hip.quaternion.copy(p.leftHipQ);
      legR.hip.quaternion.copy(p.rightHipQ);
      legL.knee.rotation.x = p.leftKneeX;
      legR.knee.rotation.x = p.rightKneeX;
      legL.ankle.rotation.x = p.leftAnkleX;
      legR.ankle.rotation.x = p.rightAnkleX;

      // 3. Tren superior desacoplado gira hacia la cámara (aimYaw - moveYaw)
      spinePivot.rotation.order = 'YXZ';
      spinePivot.rotation.set(p.spineX, p.upperBodyYawOffset, p.spineZ);

      // Respiración en pecho
      chestPivot.scale.set(1 + p.chestBreath * 0.032, 1 + p.chestBreath * 0.022, 1 + p.chestBreath * 0.042);

      // Cabeza compensa la inclinación de columna y sigue pitch de cámara suavemente
      headPivot.rotation.set(p.headX - p.aimPitch * 0.45, 0, p.headZ);

      // Hombros, codos y retroceso aditivo del arma
      armL.shoulder.quaternion.copy(p.leftShoulderQ);
      armR.shoulder.quaternion.copy(p.rightShoulderQ);
      armL.elbow.rotation.x = p.leftElbowX;
      armR.elbow.rotation.x = p.rightElbowX - p.weaponKickPitch * 0.65;

      if (armR.weaponGroup) {
        armR.weaponGroup.position.set(0, -0.26 + p.weaponKickZ * 0.08, 0.08 + p.adsBlend * 0.03);
        armR.weaponGroup.rotation.x = Math.PI * 0.5 - p.weaponKickPitch * 0.45;
      }

      // Cintas de capucha reaccionan a la velocidad
      bandTailL.rotation.x = 0.52 + p.tailFlutter;
      bandTailR.rotation.x = 0.68 + p.tailFlutter * 1.15;

      // 4. Ground-snap de pisada: cuando está en suelo, alinea la suela más baja a root.y = 0
      //    para que el personaje jamás flote ni atraviese el piso.
      root.updateMatrixWorld(true);
      if (p.grounded) {
        legL.solePoint.getWorldPosition(_footL);
        legR.solePoint.getWorldPosition(_footR);
        const minFootLocalY = Math.min(_footL.y, _footR.y) - root.position.y;
        const snapCorrection = THREE.MathUtils.clamp(-minFootLocalY, -0.35, 0.42);
        pelvisPivot.position.y += snapCorrection;
      }
      shadowQuad.scale.setScalar(p.grounded ? 1.0 : 0.72);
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
    },
  };
}
