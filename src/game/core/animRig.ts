/**
 * animRig.ts
 * Esqueleto articulado real con la silueta y proporciones fieles al **Chibi Ninja**:
 *   root -> lowerBodyPivot (cadera/piernas: sigue moveYaw)
 *        -> pelvisPivot -> leftHip  -> leftKnee  -> leftAnkle -> solePoint
 *                       -> rightHip -> rightKnee -> rightAnkle -> solePoint
 *        -> spinePivot (torso/cabeza/brazos: sigue aimYaw/aimPitch de cámara)
 *           -> chestPivot -> neckPivot -> headPivot (cabeza chibi + banda naranja +
 *                                         cabello espigado + antifaz + ojos grandes)
 *                         -> leftShoulder  -> leftElbow  -> leftHand (+ grappleGadget)
 *                         -> rightShoulder -> rightElbow -> rightHand -> weapon -> muzzlePoint
 *
 * Incluye:
 *  - Ground-snap exacto de pisada para que los pies jamás floten ni atraviesen el suelo.
 *  - Personalización en tiempo real de todas las zonas de color (suit, belt, hair, mask, skin, eye, blade).
 *  - Soporte directo para acoplar un modelo `.glb` / `.gltf` real (`attachCustomGltf`) con
 *    normalización FBX y shader PBR de tintado por zonas sobre textura base única.
 */

import * as THREE from 'three';
import type { LoadedChibiGltf } from './chibiGltfLoader';
import type { DlqZealotInstance } from './dlqZealotWeapon';
import type { KrmBlazeInstance } from './krmBlazeWeapon';
import {
  createChibiEyeIrisTexture,
  createChibiHairTexture,
  createChibiHeadbandTexture,
  createChibiTunicTexture,
  createChibiWrapTexture,
  DEFAULT_CHIBI_COLORS,
} from './chibiNinjaShader';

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
  grappleTargetWorld?: THREE.Vector3 | null;
  grappleElapsed?: number;
}

export interface AnimRigColors {
  suit: string;
  belt: string;
  skin: string;
  blade: string;
  hair?: string;
  mask?: string;
  eye?: string;
}

export interface AnimRig {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  grapplePoint: THREE.Object3D;
  triggerMuzzleFlash: (scaleMult?: number) => void;
  setWeaponStyle: (style: 'rifle' | 'shotgun' | 'smg') => void;
  setColors: (colors: Partial<AnimRigColors>) => void;
  setHeadVisible: (visible: boolean) => void;
  setOpacity: (alpha: number) => void;
  attachCustomGltf: (model: LoadedChibiGltf | null) => void;
  attachKrmBlaze: (model: KrmBlazeInstance | null) => void;
  attachDlqZealot: (model: DlqZealotInstance | null) => void;
  setGrappleColor: (hex: string) => void;
  applyPose: (pose: AnimPose, dt: number) => void;
  dispose: () => void;
}

// Helpers reutilizables para ground-snap y colores sin allocaciones por frame
const _footL = new THREE.Vector3();
const _footR = new THREE.Vector3();
const _tmpCol = new THREE.Color();
const _grappleLocalDir = new THREE.Vector3();
const _armDownAxis = new THREE.Vector3(0, -1, 0);
const _chestWorldInv = new THREE.Matrix4();
const _shWorldPos = new THREE.Vector3();
const _grappleAimQ = new THREE.Quaternion();
const _grappleShBaseL = new THREE.Vector3(-0.215, 0.13, 0.015);

// Geometría orgánica de un mechón de cabello espigado y levemente curvado hacia atrás
function createHairSpikeGeo(radius: number, height: number, bendBack = 0.08): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, 7, 4);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / height));
    // Engrosa la zona media y curva suavemente la punta hacia atrás
    const swell = 1.0 + Math.sin(t * Math.PI) * 0.24;
    const curveZ = -bendBack * t * t;
    pos.setXYZ(i, x * swell, y, z * swell + curveZ);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createAnimRig(
  contactShadowTex: THREE.CanvasTexture,
  initialColors?: Partial<AnimRigColors>
): AnimRig {
  const root = new THREE.Group();

  const resolved = {
    suit: initialColors?.suit ?? DEFAULT_CHIBI_COLORS.suit,
    belt: initialColors?.belt ?? DEFAULT_CHIBI_COLORS.belt,
    skin: initialColors?.skin ?? DEFAULT_CHIBI_COLORS.skin,
    blade: initialColors?.blade ?? DEFAULT_CHIBI_COLORS.blade,
    hair: initialColors?.hair ?? DEFAULT_CHIBI_COLORS.hair,
    mask: initialColors?.mask ?? DEFAULT_CHIBI_COLORS.mask,
    eye: initialColors?.eye ?? DEFAULT_CHIBI_COLORS.eye,
  };

  // Texturas procedurales compartidas para sombreado pintado fiel al Chibi Ninja
  const hairTex = createChibiHairTexture();
  const headbandTex = createChibiHeadbandTexture();
  const wrapTex = createChibiWrapTexture();
  const tunicTex = createChibiTunicTexture();
  const eyeWhiteTex = createChibiEyeIrisTexture();

  // Materiales PBR con contraste mate/satinado/metálico
  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.suit),
    map: tunicTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const suitPanelLightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.suit).lerp(new THREE.Color('#c9c1b4'), 0.62),
    map: tunicTex,
    roughness: 0.82,
    metalness: 0.02,
  });
  const strapTanMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.suit).lerp(new THREE.Color('#a8845b'), 0.56),
    map: tunicTex,
    roughness: 0.8,
    metalness: 0.04,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.belt),
    map: headbandTex,
    roughness: 0.64,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.hair),
    map: hairTex,
    roughness: 0.72,
    metalness: 0.06,
  });
  const maskMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.mask),
    roughness: 0.84,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const headWrapMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.mask).lerp(new THREE.Color('#6a899c'), 0.55),
    map: wrapTex,
    roughness: 0.8,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.skin),
    roughness: 0.64,
    metalness: 0.02,
  });
  const calfWrapMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.suit).lerp(new THREE.Color('#7a6a58'), 0.45),
    map: wrapTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const bandageMat = new THREE.MeshStandardMaterial({
    color: 0xc2b29c,
    map: wrapTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.blade),
    roughness: 0.24,
    metalness: 0.86,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(resolved.mask).multiplyScalar(0.85),
    roughness: 0.82,
    metalness: 0.02,
  });
  const eyeWhiteMat = new THREE.MeshBasicMaterial({ map: eyeWhiteTex });
  const eyeIrisMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(resolved.eye) });
  const eyePupilMat = new THREE.MeshBasicMaterial({ color: 0x0c1017 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mouthMat = new THREE.MeshBasicMaterial({ color: 0x8d5b42 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44a,
    roughness: 0.28,
    metalness: 0.82,
  });
  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.78,
  });
  const gunDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1f252e,
    roughness: 0.56,
    metalness: 0.38,
  });

  const syncDerivedMaterials = () => {
    suitPanelLightMat.color.copy(suitMat.color).lerp(_tmpCol.set('#c9c1b4'), 0.62);
    strapTanMat.color.copy(suitMat.color).lerp(_tmpCol.set('#a8845b'), 0.56);
    calfWrapMat.color.copy(suitMat.color).lerp(_tmpCol.set('#7a6a58'), 0.45);
    headWrapMat.color.copy(maskMat.color).lerp(_tmpCol.set('#6a899c'), 0.55);
    browMat.color.copy(maskMat.color).multiplyScalar(0.85);
  };

  // Sombra de contacto pegada al suelo
  const shadowQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
  );
  shadowQuad.position.y = 0.024;
  root.add(shadowQuad);

  // ---- TREN INFERIOR (sigue moveYaw) ----
  const lowerBodyPivot = new THREE.Group();
  root.add(lowerBodyPivot);

  // Contenedor opcional para un modelo .glb / .gltf externo importado
  const customGltfSlot = new THREE.Group();
  customGltfSlot.visible = false;
  lowerBodyPivot.add(customGltfSlot);
  let activeCustomGltf: LoadedChibiGltf | null = null;
  let activeKrmBlaze: KrmBlazeInstance | null = null;
  let activeDlqZealot: DlqZealotInstance | null = null;
  let currentWeaponStyle: 'rifle' | 'shotgun' | 'smg' = 'rifle';

  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.y = 0.52;
  lowerBodyPivot.add(pelvisPivot);

  const pelvisMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), suitMat);
  pelvisMesh.scale.set(1.06, 0.78, 0.88);
  pelvisMesh.castShadow = true;
  pelvisPivot.add(pelvisMesh);

  // Panel trasero/muslo claro asimétrico (como en la vista trasera de referencia)
  const hipPatchR = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), suitPanelLightMat);
  hipPatchR.scale.set(0.68, 0.78, 0.62);
  hipPatchR.position.set(0.068, -0.02, -0.062);
  pelvisPivot.add(hipPatchR);

  // Piernas compactas y ágiles con pivotes reales: cadera -> rodilla -> tobillo
  // Con botas envueltas + dedos descalzos visibles al frente (fiel al Chibi Ninja)
  const buildLeg = (sideX: number) => {
    const hip = new THREE.Group();
    hip.position.set(sideX, -0.04, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.12, 6, 10), suitMat);
    thigh.position.y = -0.11;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.22;
    hip.add(knee);

    const shinWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.056, 0.19, 10), calfWrapMat);
    shinWrap.position.y = -0.1;
    shinWrap.castShadow = true;
    knee.add(shinWrap);

    // Anillo superior de polaina ninja
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.014, 6, 12).rotateX(Math.PI / 2), maskMat);
    cuff.position.y = -0.01;
    knee.add(cuff);

    const ankle = new THREE.Group();
    ankle.position.y = -0.21;
    knee.add(ankle);

    // Empeine envuelto (sandalia tabi)
    const footWrap = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.075, 5, 8), calfWrapMat);
    footWrap.rotation.x = Math.PI / 2;
    footWrap.position.set(0, -0.015, 0.032);
    footWrap.castShadow = true;
    ankle.add(footWrap);

    // Suela plana oscura
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.022, 0.17), suitMat);
    sole.position.set(0, -0.052, 0.046);
    ankle.add(sole);

    // Dedos descalzos visibles al frente de la sandalia
    const toes = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), skinMat);
    toes.scale.set(0.95, 0.52, 0.65);
    toes.position.set(0, -0.032, 0.115);
    ankle.add(toes);

    const solePoint = new THREE.Object3D();
    solePoint.position.set(0, -0.063, 0.048);
    ankle.add(solePoint);

    pelvisPivot.add(hip);
    return { hip, knee, ankle, solePoint };
  };

  const legL = buildLeg(-0.108);
  const legR = buildLeg(0.108);

  // ---- TREN SUPERIOR (desacoplado: sigue aimYaw / aimPitch de la cámara) ----
  const spinePivot = new THREE.Group();
  spinePivot.position.y = 0.04;
  pelvisPivot.add(spinePivot);

  const chestPivot = new THREE.Group();
  chestPivot.position.y = 0.16;
  spinePivot.add(chestPivot);

  // Torso compacto chibi (más fino en hombros, con caída en A suave)
  const torsoMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.162, 0.185, 0.34, 14), suitMat);
  torsoMesh.scale.set(1.02, 1.0, 0.82);
  torsoMesh.position.y = 0.03;
  torsoMesh.castShadow = true;
  chestPivot.add(torsoMesh);

  // Panel trasero bicolor gris-crema (fiel a la vista trasera del Chibi Ninja)
  const backLightPanel = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.31, 0.065), suitPanelLightMat);
  backLightPanel.position.set(0.072, 0.035, -0.125);
  chestPivot.add(backLightPanel);

  // Bandolera/correa diagonal marrón-caqui en el pecho (fiel a la vista frontal)
  const chestStrap = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.39, 0.28), strapTanMat);
  chestStrap.position.set(0.01, 0.06, 0.015);
  chestStrap.rotation.z = 0.66;
  chestPivot.add(chestStrap);

  // Detalle triangular claro frontal en la túnica
  const frontAccent = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.21, 3), suitPanelLightMat);
  frontAccent.rotation.x = Math.PI * 0.5;
  frontAccent.rotation.z = -0.35;
  frontAccent.scale.set(1.0, 0.35, 1.0);
  frontAccent.position.set(-0.04, 0.06, 0.132);
  chestPivot.add(frontAccent);

  // Cuello corto de piel visible entre túnica y barbilla chibi
  const neckSkin = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.12, 10), skinMat);
  neckSkin.position.set(0, 0.24, 0.005);
  chestPivot.add(neckSkin);

  // Faja/obi naranja de cintura envuelta en 2 capas + nudo lateral y cintas colgantes
  const beltMain = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.198, 0.075, 16), beltMat);
  beltMain.scale.set(1.04, 1, 0.86);
  beltMain.position.y = -0.11;
  chestPivot.add(beltMain);

  const beltFold = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.02, 7, 18).rotateX(Math.PI / 2), beltMat);
  beltFold.scale.set(1.08, 0.88, 1.0);
  beltFold.position.y = -0.135;
  beltFold.rotation.z = 0.06;
  chestPivot.add(beltFold);

  // Nudo y flecos de la faja en el costado derecho (+X = izquierda en pantalla frontal)
  const obiKnot = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), beltMat);
  obiKnot.position.set(0.13, -0.125, 0.13);
  chestPivot.add(obiKnot);

  const obiTailA = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.16, 0.018), beltMat);
  obiTailA.position.set(0.155, -0.2, 0.125);
  obiTailA.rotation.set(0.1, 0.2, 0.24);
  const obiTailB = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.135, 0.018), beltMat);
  obiTailB.position.set(0.12, -0.195, 0.142);
  obiTailB.rotation.set(0.16, -0.1, 0.1);
  chestPivot.add(obiTailA, obiTailB);

  // Daga sai / kunai en el cinturón (socket conservado)
  const sai = new THREE.Group();
  sai.position.set(-0.15, -0.12, 0.13);
  sai.rotation.set(0.18, 0, -0.45);
  const saiBlade = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.17, 6), bladeMat);
  saiBlade.rotation.z = Math.PI;
  saiBlade.position.y = -0.1;
  const saiGuard = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.016, 0.018), bladeMat);
  saiGuard.position.y = -0.015;
  const saiHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.09, 6), beltMat);
  saiHilt.position.y = 0.04;
  sai.add(saiBlade, saiGuard, saiHilt);
  chestPivot.add(sai);

  // Dos katanas compactas cruzadas en la espalda baja (sin tapar la gran cabeza chibi)
  const buildKatana = (rotZ: number) => {
    const k = new THREE.Group();
    k.position.set(0, 0.04, -0.185);
    k.rotation.z = rotZ;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.18, 8), maskMat);
    hilt.position.y = 0.21;
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.03, 8), goldMat);
    pommel.position.y = 0.3;
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.016, 10), goldMat);
    tsuba.position.y = 0.11;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.56, 0.014), bladeMat);
    blade.position.y = -0.18;
    blade.castShadow = true;
    k.add(hilt, pommel, tsuba, blade);
    return k;
  };
  chestPivot.add(buildKatana(0.76), buildKatana(-0.76));

  // ---- CABEZA CHIBI NINJA ICÓNICA (fiel a las 4 capturas de Sketchfab) ----
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.26, 0.015);
  chestPivot.add(neckPivot);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.39, 0.02);
  neckPivot.add(headPivot);

  // Cráneo/rostro grande redondeado chibi
  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.415, 24, 20), skinMat);
  headSphere.scale.set(1.04, 0.96, 1.02);
  headSphere.castShadow = true;
  headPivot.add(headSphere);

  // Mejillas/barbilla suavemente adelantadas (perfil chibi de la vista lateral)
  const chinCheeks = new THREE.Mesh(new THREE.SphereGeometry(0.35, 18, 14), skinMat);
  chinCheeks.scale.set(1.04, 0.72, 0.96);
  chinCheeks.position.set(0, -0.125, 0.085);
  headPivot.add(chinCheeks);

  // Nariz chibi diminuta y boca sutil
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), skinMat);
  nose.scale.set(1.1, 0.78, 0.9);
  nose.position.set(0, -0.095, 0.432);
  headPivot.add(nose);

  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.006, 5, 10, Math.PI * 0.65), mouthMat);
  mouth.rotation.z = -Math.PI * 0.82;
  mouth.position.set(0, -0.175, 0.405);
  headPivot.add(mouth);

  // Orejas redondeadas a ambos lados
  const buildEar = (sideX: number) => {
    const ear = new THREE.Group();
    ear.position.set(sideX * 0.425, -0.045, -0.025);
    const outer = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), skinMat);
    outer.scale.set(0.46, 1.05, 0.78);
    outer.rotation.z = sideX * -0.18;
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), mouthMat);
    inner.scale.set(0.3, 0.72, 0.5);
    inner.position.set(sideX * 0.015, 0, 0.015);
    ear.add(outer, inner);
    return ear;
  };
  headPivot.add(buildEar(-1), buildEar(1));

  // Tela trasera azul-gris envuelta en nuca y laterales (deja la cara +Z completamente libre)
  const rearWrapGeo = new THREE.SphereGeometry(0.428, 22, 14, Math.PI * 0.88, Math.PI * 1.24, Math.PI * 0.34, Math.PI * 0.34);
  const rearWrap = new THREE.Mesh(rearWrapGeo, headWrapMat);
  rearWrap.scale.set(1.03, 0.96, 1.01);
  headPivot.add(rearWrap);

  // Tapa superior del cuero cabelludo bajo el cabello espigado
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.418, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairMat
  );
  hairCap.position.y = 0.06;
  hairCap.scale.set(1.04, 0.94, 1.04);
  headPivot.add(hairCap);

  // Banda frontal naranja ancha con textura de pliegues
  const headband = new THREE.Mesh(new THREE.CylinderGeometry(0.432, 0.448, 0.195, 28, 2, true), beltMat);
  headband.position.set(0, 0.175, 0.015);
  headband.scale.set(1.05, 1.0, 1.04);
  headband.rotation.x = -0.09;
  headband.castShadow = true;
  headPivot.add(headband);

  // Espesor real superior/inferior de la banda para que no se vea fina como papel
  const bandRimTop = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.022, 7, 26).rotateX(Math.PI / 2), beltMat);
  bandRimTop.position.set(0, 0.27, 0.008);
  bandRimTop.scale.set(1.05, 1.04, 1.0);
  bandRimTop.rotation.x = -0.09;
  const bandRimBot = new THREE.Mesh(new THREE.TorusGeometry(0.446, 0.022, 7, 26).rotateX(Math.PI / 2), beltMat);
  bandRimBot.position.set(0, 0.08, 0.022);
  bandRimBot.scale.set(1.05, 1.04, 1.0);
  bandRimBot.rotation.x = -0.09;
  headPivot.add(bandRimTop, bandRimBot);

  // Nudo y lazo doblado de la banda naranja (en el lado +X = izquierda en pantalla frontal)
  const knotGroup = new THREE.Group();
  knotGroup.position.set(0.44, 0.18, 0.14);
  knotGroup.rotation.set(0.1, 0.35, -0.18);
  const knotCore = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.12), beltMat);
  knotCore.rotation.set(0.3, 0.4, 0.2);
  knotGroup.add(knotCore);
  const bandTailL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.045), beltMat);
  bandTailL.position.set(0.06, -0.04, -0.03);
  bandTailL.rotation.set(0.35, 0.25, -0.55);
  const bandTailR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.042), beltMat);
  bandTailR.position.set(0.05, -0.01, 0.04);
  bandTailR.rotation.set(-0.2, 0.15, -0.75);
  knotGroup.add(bandTailL, bandTailR);
  headPivot.add(knotGroup);

  // Antifaz carbón mate (domino mask) ajustado sobre la zona ocular
  const maskBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.422, 0.402, 0.185, 22, 1, false, -Math.PI * 0.33, Math.PI * 0.66),
    maskMat
  );
  maskBand.position.set(0, -0.018, 0.036);
  maskBand.scale.set(1.03, 1.0, 1.02);
  headPivot.add(maskBand);

  // Cejas expresivas oscuras sobre la máscara
  const buildBrow = (sideX: number) => {
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.13, 4, 8), browMat);
    b.position.set(sideX * 0.15, 0.072, 0.415);
    b.rotation.set(0.15, sideX * -0.22, Math.PI * 0.5 + sideX * -0.14);
    return b;
  };
  headPivot.add(buildBrow(-1), buildBrow(1));

  // Ojos grandes expresivos anime (blancos, iris azul personalizable, pupila negra, destello)
  const eyesGroup = new THREE.Group();
  eyesGroup.position.set(0, -0.016, 0.415);
  headPivot.add(eyesGroup);
  const buildEye = (sideX: number) => {
    const g = new THREE.Group();
    g.position.set(sideX * 0.158, 0, -0.018);
    g.rotation.y = sideX * 0.24;

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), eyeWhiteMat);
    sclera.scale.set(1.02, 1.04, 0.34);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), eyeIrisMat);
    iris.scale.set(0.92, 1.0, 0.28);
    iris.position.set(sideX * -0.01, -0.002, 0.022);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), eyePupilMat);
    pupil.scale.set(0.9, 1.02, 0.26);
    pupil.position.set(sideX * -0.01, -0.002, 0.036);

    const glintBig = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 8), glintMat);
    glintBig.position.set(sideX * -0.01 + 0.022, 0.026, 0.046);

    const glintSm = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 6), glintMat);
    glintSm.position.set(sideX * -0.01 - 0.02, -0.024, 0.046);

    g.add(sclera, iris, pupil, glintBig, glintSm);
    return g;
  };
  eyesGroup.add(buildEye(-1), buildEye(1));

  // Corona densa de cabello espigado gris plateado (2 capas + mechones frontales en mejillas)
  const hairCluster = new THREE.Group();
  hairCluster.position.y = 0.2;
  headPivot.add(hairCluster);

  const spikeTallGeo = createHairSpikeGeo(0.115, 0.48, 0.14);
  const spikeMidGeo = createHairSpikeGeo(0.1, 0.38, 0.11);
  const spikeSideGeo = createHairSpikeGeo(0.088, 0.31, 0.08);
  const bangGeo = createHairSpikeGeo(0.068, 0.38, -0.05);

  const addSpike = (
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    s = 1
  ) => {
    const m = new THREE.Mesh(geo, hairMat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.setScalar(s);
    m.castShadow = true;
    hairCluster.add(m);
  };

  // Corona superior central (puntas más altas como en el arte)
  addSpike(spikeTallGeo, 0.0, 0.12, 0.04, -0.18, 0, 0.06, 1.15);
  addSpike(spikeTallGeo, -0.14, 0.11, 0.08, -0.12, 0.18, 0.34, 1.02);
  addSpike(spikeTallGeo, 0.14, 0.11, 0.08, -0.14, -0.18, -0.32, 1.0);
  addSpike(spikeTallGeo, 0.04, 0.13, -0.1, -0.45, 0.1, -0.12, 1.08);
  addSpike(spikeTallGeo, -0.11, 0.12, -0.12, -0.5, -0.1, 0.28, 1.04);

  // Capa intermedia abriendo en abanico hacia los costados y arriba
  const midRing = 9;
  for (let i = 0; i < midRing; i++) {
    const a = (i / midRing) * Math.PI * 2;
    const rad = 0.255;
    const x = Math.sin(a) * rad;
    const z = Math.cos(a) * rad;
    const tiltOut = 0.56 + (Math.abs(Math.sin(a)) * 0.2);
    addSpike(
      spikeMidGeo,
      x,
      0.06,
      z,
      Math.cos(a) * tiltOut - 0.18,
      a,
      -Math.sin(a) * tiltOut,
      0.92 + (i % 3) * 0.11
    );
  }

  // Capa inferior trasera/lateral para volumen completo desde la vista trasera
  const outerRing = 11;
  for (let i = 0; i < outerRing; i++) {
    const a = Math.PI * 0.22 + (i / (outerRing - 1)) * Math.PI * 1.56;
    const rad = 0.36;
    const x = Math.sin(a) * rad;
    const z = Math.cos(a) * rad;
    addSpike(
      spikeSideGeo,
      x,
      0.02,
      z,
      Math.cos(a) * 0.82 - 0.15,
      a,
      -Math.sin(a) * 0.82,
      0.86 + (i % 2) * 0.14
    );
  }

  // Dos mechones/patillas largas cayendo por delante de las orejas (rasgo muy icónico!)
  const bangL = new THREE.Mesh(bangGeo, hairMat);
  bangL.position.set(-0.35, -0.12, 0.17);
  bangL.rotation.set(Math.PI + 0.1, 0.18, -0.16);
  bangL.scale.set(1.0, 1.05, 0.72);
  bangL.castShadow = true;

  const bangR = new THREE.Mesh(bangGeo, hairMat);
  bangR.position.set(0.35, -0.12, 0.17);
  bangR.rotation.set(Math.PI + 0.1, -0.18, 0.16);
  bangR.scale.set(1.0, 1.05, 0.72);
  bangR.castShadow = true;
  headPivot.add(bangL, bangR);

  // ---- BRAZOS ARTICULADOS: manga corta + piel + vendas + muñequera oscura + arma ----
  const buildArm = (sideX: number, withWeapon: boolean) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideX, 0.13, 0.015);

    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.09, 5, 8), suitMat);
    sleeve.position.y = -0.07;
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.12, 5, 8), skinMat);
    upperArm.position.y = -0.165;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.22;
    shoulder.add(elbow);

    const forearmWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.12, 8), bandageMat);
    forearmWrap.position.y = -0.075;
    forearmWrap.castShadow = true;
    elbow.add(forearmWrap);

    const wristGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.054, 0.095, 8), maskMat);
    wristGuard.position.y = -0.16;
    wristGuard.castShadow = true;
    elbow.add(wristGuard);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), skinMat);
    hand.position.y = -0.225;
    elbow.add(hand);

    let weaponGroup: THREE.Group | null = null;
    let muzzlePoint: THREE.Object3D | null = null;
    let rifleMesh: THREE.Group | null = null;
    let shotgunMesh: THREE.Group | null = null;
    let smgMesh: THREE.Group | null = null;

    if (withWeapon) {
      weaponGroup = new THREE.Group();
      weaponGroup.position.set(0, -0.22, 0.08);
      weaponGroup.rotation.x = Math.PI * 0.5;

      // 1. Sniper de alto impacto (cañón largo, freno de boca, mira óptica y culata)
      rifleMesh = new THREE.Group();
      const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.095, 0.24), maskMat);
      sStock.position.set(0, -0.01, -0.2);
      const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.105, 0.36), gunMat);
      rBody.castShadow = true;
      const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.11, 0.078), gunDarkMat);
      rMag.position.set(0, -0.095, 0.03);
      const rBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.024, 0.68, 8).rotateX(Math.PI / 2),
        gunDarkMat
      );
      rBarrel.position.set(0, 0.024, 0.48);
      rBarrel.castShadow = true;
      const rBrake = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.05, 0.09), bladeMat);
      rBrake.position.set(0, 0.024, 0.83);
      const scopeMount = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.12), gunDarkMat);
      scopeMount.position.set(0, 0.075, -0.01);
      const scopeTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.026, 0.28, 10).rotateX(Math.PI / 2),
        gunDarkMat
      );
      scopeTube.position.set(0, 0.115, 0.01);
      const scopeBell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.03, 0.075, 10).rotateX(Math.PI / 2),
        gunMat
      );
      scopeBell.position.set(0, 0.115, 0.145);
      const scopeLens = new THREE.Mesh(
        new THREE.CircleGeometry(0.032, 10),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      scopeLens.position.set(0, 0.115, 0.184);
      const scopeRing = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.018, 0.032), beltMat);
      scopeRing.position.set(0, 0.115, -0.05);
      rifleMesh.add(sStock, rBody, rMag, rBarrel, rBrake, scopeMount, scopeTube, scopeBell, scopeLens, scopeRing);

      // 2. Escopeta táctica
      shotgunMesh = new THREE.Group();
      const sReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.125, 0.4), gunMat);
      sReceiver.castShadow = true;
      const sBarrelTop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.035, 0.45, 8).rotateX(Math.PI / 2),
        gunDarkMat
      );
      sBarrelTop.position.set(0, 0.034, 0.34);
      const sTubeBot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.36, 8).rotateX(Math.PI / 2),
        bladeMat
      );
      sTubeBot.position.set(0, -0.02, 0.28);
      const sPump = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.072, 0.19), beltMat);
      sPump.position.set(0, -0.024, 0.25);
      shotgunMesh.add(sReceiver, sBarrelTop, sTubeBot, sPump);
      shotgunMesh.visible = false;

      // 3. Subfusil compacto (SMG)
      smgMesh = new THREE.Group();
      const mBody = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.11, 0.28), gunMat);
      mBody.castShadow = true;
      const mMag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.175, 0.064), gunDarkMat);
      mMag.position.set(0, -0.12, 0.04);
      mMag.rotation.x = 0.16;
      const mTip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.023, 0.023, 0.18, 8).rotateX(Math.PI / 2),
        bladeMat
      );
      mTip.position.set(0, 0.02, 0.21);
      const mStripe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.034, 0.095), beltMat);
      mStripe.position.set(0, 0.042, 0.02);
      smgMesh.add(mBody, mMag, mTip, mStripe);
      smgMesh.visible = false;

      muzzlePoint = new THREE.Object3D();
      muzzlePoint.position.set(0, 0.02, 0.54);
      weaponGroup.add(rifleMesh, shotgunMesh, smgMesh, muzzlePoint);
      elbow.add(weaponGroup);
    }

    chestPivot.add(shoulder);
    return { shoulder, elbow, weaponGroup, muzzlePoint, rifleMesh, shotgunMesh, smgMesh };
  };

  const armL = buildArm(-0.215, false);
  const armR = buildArm(0.215, true);
  const muzzlePoint = armR.muzzlePoint!;

  // Pistola de gancho compacta en la muñeca izquierda (socket conservado)
  const grappleGadget = new THREE.Group();
  grappleGadget.position.set(0, -0.21, 0.05);
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.068, 0.15), gunMat);
  const grappleNozzleMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const gNozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.026, 0.085, 6).rotateX(Math.PI / 2),
    grappleNozzleMat
  );
  gNozzle.position.set(0, 0.008, 0.095);
  grappleGadget.add(gBody, gNozzle);
  armL.elbow.add(grappleGadget);
  const grapplePoint = new THREE.Object3D();
  grapplePoint.position.set(0, 0.008, 0.135);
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
  let gltfStride = 0;
  let currentAlpha = 1;

  const syncAttachmentState = () => {
    if (activeCustomGltf) {
      customGltfSlot.visible = true;
      pelvisPivot.visible = false;
    } else {
      customGltfSlot.visible = false;
      pelvisPivot.visible = true;
    }
  };

  const getColorSnapshot = (): AnimRigColors => ({
    suit: '#' + suitMat.color.getHexString(),
    belt: '#' + beltMat.color.getHexString(),
    skin: '#' + skinMat.color.getHexString(),
    blade: '#' + bladeMat.color.getHexString(),
    hair: '#' + hairMat.color.getHexString(),
    mask: '#' + maskMat.color.getHexString(),
    eye: '#' + eyeIrisMat.color.getHexString(),
  });

  const syncWeaponVisuals = () => {
    const shotgunMesh = armR.shotgunMesh;
    if (shotgunMesh) {
      for (const child of shotgunMesh.children) {
        if (activeKrmBlaze && child === activeKrmBlaze.group) {
          child.visible = true;
        } else {
          child.visible = !activeKrmBlaze;
        }
      }
    }
    const rifleMesh = armR.rifleMesh;
    if (rifleMesh) {
      for (const child of rifleMesh.children) {
        if (activeDlqZealot && child === activeDlqZealot.group) {
          child.visible = true;
        } else {
          child.visible = !activeDlqZealot;
        }
      }
    }
    if (currentWeaponStyle === 'shotgun') {
      if (activeKrmBlaze) {
        muzzlePoint.position.copy(activeKrmBlaze.muzzleLocalPos);
      } else {
        muzzlePoint.position.set(0, 0.034, 0.59);
      }
    } else if (currentWeaponStyle === 'smg') {
      muzzlePoint.position.set(0, 0.02, 0.32);
    } else {
      if (activeDlqZealot) {
        muzzlePoint.position.copy(activeDlqZealot.muzzleLocalPos);
      } else {
        muzzlePoint.position.set(0, 0.024, 0.88);
      }
    }
  };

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
      if (currentWeaponStyle === 'shotgun') {
        activeKrmBlaze?.triggerBlazeFlash();
      } else if (currentWeaponStyle === 'rifle') {
        activeDlqZealot?.triggerShotFlash();
      }
    },
    setWeaponStyle(style: 'rifle' | 'shotgun' | 'smg') {
      currentWeaponStyle = style;
      if (armR.rifleMesh) armR.rifleMesh.visible = style === 'rifle';
      if (armR.shotgunMesh) armR.shotgunMesh.visible = style === 'shotgun';
      if (armR.smgMesh) armR.smgMesh.visible = style === 'smg';
      syncWeaponVisuals();
    },
    setColors(colors: Partial<AnimRigColors>) {
      if (colors.suit) suitMat.color.set(colors.suit);
      if (colors.belt) beltMat.color.set(colors.belt);
      if (colors.skin) skinMat.color.set(colors.skin);
      if (colors.blade) bladeMat.color.set(colors.blade);
      if (colors.hair) hairMat.color.set(colors.hair);
      if (colors.mask) maskMat.color.set(colors.mask);
      if (colors.eye) eyeIrisMat.color.set(colors.eye);
      syncDerivedMaterials();
      if (activeCustomGltf) activeCustomGltf.setColors(colors);
    },
    setHeadVisible(visible: boolean) {
      headPivot.visible = visible;
    },
    setOpacity(alpha: number) {
      const a = Math.max(0.05, Math.min(1, alpha));
      if (Math.abs(a - currentAlpha) < 0.01) return;
      currentAlpha = a;
      const transparent = a < 0.99;
      root.traverse((obj) => {
        if (obj === shadowQuad || obj === muzzleFlash) return;
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ('opacity' in m) {
            const mat = m as THREE.Material & { opacity: number; transparent: boolean };
            mat.transparent = transparent;
            mat.opacity = a;
          }
        }
      });
    },
    attachCustomGltf(model: LoadedChibiGltf | null) {
      if (activeCustomGltf) {
        customGltfSlot.remove(activeCustomGltf.scene);
        activeCustomGltf = null;
      }
      if (model) {
        customGltfSlot.add(model.scene);
        activeCustomGltf = model;
        model.setColors(getColorSnapshot());
      }
      syncAttachmentState();
    },
    attachKrmBlaze(model: KrmBlazeInstance | null) {
      if (activeKrmBlaze && activeKrmBlaze !== model && armR.shotgunMesh) {
        armR.shotgunMesh.remove(activeKrmBlaze.group);
      }
      activeKrmBlaze = model;
      if (model && armR.shotgunMesh && model.group.parent !== armR.shotgunMesh) {
        armR.shotgunMesh.add(model.group);
      }
      syncWeaponVisuals();
    },
    attachDlqZealot(model: DlqZealotInstance | null) {
      if (activeDlqZealot && activeDlqZealot !== model && armR.rifleMesh) {
        armR.rifleMesh.remove(activeDlqZealot.group);
      }
      activeDlqZealot = model;
      if (model && armR.rifleMesh && model.group.parent !== armR.rifleMesh) {
        armR.rifleMesh.add(model.group);
      }
      syncWeaponVisuals();
    },
    setGrappleColor(hex: string) {
      try {
        grappleNozzleMat.color.set(hex);
      } catch {
        // Ignore invalid hex
      }
    },
    applyPose(p: AnimPose, dt: number) {
      // Garantiza que la raíz no se rote dos veces: solo lowerBodyPivot aplica moveYaw
      root.rotation.set(0, 0, 0);
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) muzzleFlash.visible = false;
      }

      if (currentWeaponStyle === 'shotgun' && activeKrmBlaze) {
        activeKrmBlaze.update(dt);
      } else if (currentWeaponStyle === 'rifle' && activeDlqZealot) {
        activeDlqZealot.update(dt);
      }

      // 1. Tren inferior gira hacia la dirección real del movimiento (moveYaw)
      lowerBodyPivot.rotation.y = p.moveYaw;

      // Si hay un modelo .glb/.gltf externo cargado por el usuario, tiene prioridad
      if (activeCustomGltf) {
        if (p.grounded && p.speed > 0.35) {
          gltfStride += dt * (4.5 + p.speed * 0.95);
        }
        activeCustomGltf.setHitFlash(p.hitFlash);
        activeCustomGltf.applyAnimPose(p, dt, gltfStride);
        shadowQuad.scale.setScalar(p.grounded ? 1.0 : 0.72);
        return;
      }

      // Parpadeo natural en el modelo chibi integrado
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

      // Hit flash visual
      suitMat.emissive.setHex(0xffffff);
      suitMat.emissiveIntensity = p.hitFlash * 0.55;
      hairMat.emissive.setHex(0xffffff);
      hairMat.emissiveIntensity = p.hitFlash * 0.35;

      // 2. Cadera y pivotes de piernas (adaptados a la proporción compacta del Chibi Ninja)
      const chibiPelvisY = 0.52 + (p.pelvisY - 0.76) * 0.72;
      pelvisPivot.position.set(p.pelvisShiftX * 0.85, chibiPelvisY, 0);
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

      // Cabeza chibi compensa la inclinación de columna y sigue pitch de cámara suavemente
      headPivot.rotation.set(p.headX - p.aimPitch * 0.42, 0, p.headZ);

      // Hombros, codos y retroceso aditivo del arma
      armL.shoulder.position.copy(_grappleShBaseL);
      armL.shoulder.scale.setScalar(1);
      armL.shoulder.quaternion.copy(p.leftShoulderQ);
      armR.shoulder.quaternion.copy(p.rightShoulderQ);
      armL.elbow.rotation.x = p.leftElbowX;
      armR.elbow.rotation.x = p.rightElbowX - p.weaponKickPitch * 0.65;

      // Animación dinámica del brazo de gancho: apunta y se estira hacia el punto de anclaje real + tirón visual
      if (p.grappleTargetWorld) {
        root.updateMatrixWorld(true);
        _chestWorldInv.copy(chestPivot.matrixWorld).invert();
        _shWorldPos.copy(p.grappleTargetWorld).applyMatrix4(_chestWorldInv);
        _grappleLocalDir.subVectors(_shWorldPos, _grappleShBaseL);
        const targetDist = _grappleLocalDir.length();
        if (targetDist > 0.15) {
          _grappleLocalDir.divideScalar(targetDist);
          _grappleAimQ.setFromUnitVectors(_armDownAxis, _grappleLocalDir);
          armL.shoulder.quaternion.copy(_grappleAimQ);
          armL.elbow.rotation.x = 0;

          // Estiramiento claro al lanzar (0..0.14s) + tirón firme de recogida mientras vuela
          const el = p.grappleElapsed ?? 0;
          const stretch =
            el < 0.14
              ? 1.0 + Math.sin((el / 0.14) * Math.PI * 0.5) * 0.52
              : 1.52 - Math.min(1, (el - 0.14) / 0.45) * 0.34;
          const tugForward = el > 0.12 ? 0.08 + Math.sin(el * 18) * 0.025 : el * 0.6;
          armL.shoulder.position.copy(_grappleShBaseL).addScaledVector(_grappleLocalDir, tugForward);
          armL.shoulder.scale.set(1, stretch, 1);
        }
      }

      if (armR.weaponGroup) {
        armR.weaponGroup.position.set(0, -0.22 + p.weaponKickZ * 0.07, 0.08 + p.adsBlend * 0.03);
        armR.weaponGroup.rotation.x = Math.PI * 0.5 - p.weaponKickPitch * 0.45;
      }

      // Lazo de la banda y flecos de la faja ondean suavemente con la velocidad
      bandTailL.rotation.x = 0.35 + p.tailFlutter * 0.9;
      bandTailR.rotation.x = -0.2 + p.tailFlutter * 1.1;
      obiTailA.rotation.x = 0.1 + p.tailFlutter * 0.55;
      obiTailB.rotation.x = 0.16 + p.tailFlutter * 0.7;

      // 4. Ground-snap de pisada: mantiene la suela más baja exactamente apoyada en y = 0
      root.updateMatrixWorld(true);
      if (p.grounded) {
        legL.solePoint.getWorldPosition(_footL);
        legR.solePoint.getWorldPosition(_footR);
        const minFootLocalY = Math.min(_footL.y, _footR.y) - root.position.y;
        const snapCorrection = THREE.MathUtils.clamp(-minFootLocalY, -0.28, 0.38);
        pelvisPivot.position.y += snapCorrection;
      }
      shadowQuad.scale.setScalar(p.grounded ? 1.0 : 0.72);
    },
    dispose() {
      // Desacoplar adjuntos GLB externos antes de liberar geometrías procedurales para no corromper cachés compartidos
      if (activeKrmBlaze && armR.shotgunMesh) {
        armR.shotgunMesh.remove(activeKrmBlaze.group);
        activeKrmBlaze = null;
      }
      if (activeDlqZealot && armR.rifleMesh) {
        armR.rifleMesh.remove(activeDlqZealot.group);
        activeDlqZealot = null;
      }
      if (activeCustomGltf) {
        customGltfSlot.remove(activeCustomGltf.scene);
        activeCustomGltf = null;
      }
      hairTex.dispose();
      headbandTex.dispose();
      wrapTex.dispose();
      tunicTex.dispose();
      eyeWhiteTex.dispose();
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
