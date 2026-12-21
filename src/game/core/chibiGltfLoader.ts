/**
 * chibiGltfLoader.ts
 * Cargador y auto-animador universal para skins `.glb` / `.gltf`:
 * - Normaliza matrices heredadas de FBX (escala / rotaci贸n / traslaci贸n desfasadas).
 * - Escala uniformemente para igualar la altura del personaje original (~1.88m)
 *   y alinea la base de los pies exactamente en `y = 0` centrado en X/Z.
 * - Detecta huesos humanoides (Mixamo / Blender / Sketchfab) para re-targetear
 *   autom谩ticamente las animaciones del juego (`AnimPose`) sobre el esqueleto importado!
 * - Si el archivo es malla 煤nica sin huesos, aplica animaci贸n procedural viva
 *   (zancada/bote, inclinaci贸n, slide, salto, giro de torso y retroceso) para que JAM脕S quede est谩tico.
 * - Aplica `createChibiZoneMaterial` sobre la textura base 煤nica para personalizaci贸n en tiempo real.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AnimPose } from './animRig';
import {
  createChibiZoneMaterial,
  type ChibiZoneColors,
  type ChibiZoneShaderHandle,
} from './chibiNinjaShader';

export interface RetargetBoneMap {
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  spineUpper?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
}

export interface LoadedChibiGltf {
  id: string;
  name: string;
  scene: THREE.Group;
  shaderHandles: ChibiZoneShaderHandle[];
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  hasSkeleton: boolean;
  bones: RetargetBoneMap;
  height: number;
  rawBuffer: ArrayBuffer;
  setColors: (colors: Partial<ChibiZoneColors>) => void;
  setHitFlash: (amount: number) => void;
  applyAnimPose: (pose: AnimPose, dt: number, stridePhase: number) => void;
  dispose: () => void;
}

export interface LoadChibiGltfOptions {
  /** Conserva materiales PBR originales del .glb en lugar de reemplazarlos por el shader chibi. */
  preserveOriginalMaterial?: boolean;
  /** Altura final normalizada en metros (por defecto 1.88m). */
  targetHeight?: number;
  /** Giro inicial en radianes sobre el eje Y para alinear el frente del modelo con +Z. */
  facingOffsetYaw?: number;
}

const TARGET_CHAR_HEIGHT = 1.88;

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();
const _qLocalDelta = new THREE.Quaternion();
const _qContainerInv = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const _whiteColor = new THREE.Color(0xffffff);

const IGNORED_BONE_FRAGMENTS = [
  '_end',
  'end_',
  'dq_',
  'twist',
  'holster',
  'dummy',
  'ik_',
  'attach',
  'stowed',
  'sling',
  'reflector',
  'proc_',
  'lip',
  'cheek',
  'brow',
  'eyelid',
  'naso',
  'jaw',
  'tongue',
  'gum',
  'eyeball',
  'clavicle',
];

function isHelperBone(nm: string): boolean {
  for (const frag of IGNORED_BONE_FRAGMENTS) {
    if (nm.includes(frag)) return true;
  }
  return false;
}

function findBoneByKeywords(root: THREE.Object3D, keywords: string[]): THREE.Object3D | undefined {
  for (const kw of keywords) {
    let found: THREE.Object3D | undefined;
    root.traverse((obj) => {
      if (found) return;
      const nm = (obj.name || '').toLowerCase();
      if (!nm || isHelperBone(nm)) return;
      if (nm.includes(kw)) {
        found = obj;
      }
    });
    if (found) return found;
  }
  return undefined;
}

function findAllBonesByKeyword(root: THREE.Object3D, keywords: string[]): THREE.Object3D[] {
  const results: THREE.Object3D[] = [];
  root.traverse((obj) => {
    const nm = (obj.name || '').toLowerCase();
    if (!nm || isHelperBone(nm)) return;
    for (const kw of keywords) {
      if (nm.includes(kw)) {
        results.push(obj);
        break;
      }
    }
  });
  return results;
}

function isDescendantOf(node: THREE.Object3D, possibleAncestor: THREE.Object3D): boolean {
  let cur = node.parent;
  while (cur) {
    if (cur === possibleAncestor) return true;
    cur = cur.parent;
  }
  return false;
}

function detectHumanoidBones(root: THREE.Object3D): RetargetBoneMap {
  return {
    hips: findBoneByKeywords(root, ['j_mainroot', 'b_pelvis', 'hips', 'pelvis', 'root_bone', 'hip']),
    spine: findBoneByKeywords(root, ['j_spinelower', 'spine1', 'spine_01', 'spine2', 'spine_02', 'spine', 'torso']),
    spineUpper: findBoneByKeywords(root, ['j_spine4', 'spine4', 'j_spineupper', 'spine2', 'upperchest', 'chest']),
    neck: findBoneByKeywords(root, ['j_neck', 'neck1', 'neck']),
    head: findBoneByKeywords(root, ['j_head', 'head1', 'head']),
    leftUpLeg: findBoneByKeywords(root, ['j_hip_le', 'l_thigh', 'leftupleg', 'thigh_l', 'thigh.l', 'left_thigh', 'upperleg_l', 'upper_leg_l', 'upleg_l', 'hip_l', 'leg_l_upper']),
    rightUpLeg: findBoneByKeywords(root, ['j_hip_ri', 'r_thigh', 'rightupleg', 'thigh_r', 'thigh.r', 'right_thigh', 'upperleg_r', 'upper_leg_r', 'upleg_r', 'hip_r', 'leg_r_upper']),
    leftLeg: findBoneByKeywords(root, ['j_knee_le', 'l_calf', 'leftleg', 'shin_l', 'shin.l', 'calf_l', 'calf.l', 'knee_l', 'lowerleg_l', 'lower_leg_l', 'leg_l']),
    rightLeg: findBoneByKeywords(root, ['j_knee_ri', 'r_calf', 'rightleg', 'shin_r', 'shin.r', 'calf_r', 'calf.r', 'knee_r', 'lowerleg_r', 'lower_leg_r', 'leg_r']),
    leftFoot: findBoneByKeywords(root, ['j_ankle_le', 'l_foot', 'leftfoot', 'foot_l', 'foot.l', 'ankle_l', 'left_foot']),
    rightFoot: findBoneByKeywords(root, ['j_ankle_ri', 'r_foot', 'rightfoot', 'foot_r', 'foot.r', 'ankle_r', 'right_foot']),
    leftArm: findBoneByKeywords(root, ['j_shoulder_le', 'l_upperarm', 'leftarm', 'upperarm_l', 'upperarm.l', 'upper_arm_l', 'left_upperarm', 'shoulder_l', 'left_arm']),
    rightArm: findBoneByKeywords(root, ['j_shoulder_ri', 'r_upperarm', 'rightarm', 'upperarm_r', 'upperarm.r', 'upper_arm_r', 'right_upperarm', 'shoulder_r', 'right_arm']),
    leftForeArm: findBoneByKeywords(root, ['j_elbow_le', 'l_forearm', 'leftforearm', 'forearm_l', 'forearm.l', 'lowerarm_l', 'lower_arm_l', 'elbow_l', 'left_forearm']),
    rightForeArm: findBoneByKeywords(root, ['j_elbow_ri', 'r_forearm', 'rightforearm', 'forearm_r', 'forearm.r', 'lowerarm_r', 'lower_arm_r', 'elbow_r', 'right_forearm']),
  };
}

type ClipBucket = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'slide';

function findClipByKeywords(clips: THREE.AnimationClip[], keywords: string[]): THREE.AnimationClip | null {
  for (const kw of keywords) {
    const match = clips.find((c) => (c.name || '').toLowerCase().includes(kw));
    if (match) return match;
  }
  return null;
}

function buildClipMap(clips: THREE.AnimationClip[]): Partial<Record<ClipBucket, THREE.AnimationClip>> {
  if (clips.length === 0) return {};
  const idle = findClipByKeywords(clips, ['idle', 'stand', 'breath', 'wait']);
  const walk = findClipByKeywords(clips, ['walk', 'jog', 'move']);
  const run = findClipByKeywords(clips, ['sprint', 'run', 'dash', 'fast']);
  const jump = findClipByKeywords(clips, ['jump', 'leap', 'hop']);
  const fall = findClipByKeywords(clips, ['fall', 'air', 'glide', 'float']);
  const slide = findClipByKeywords(clips, ['slide', 'crouch', 'roll', 'duck']);

  const map: Partial<Record<ClipBucket, THREE.AnimationClip>> = {};
  if (idle) map.idle = idle;
  if (walk) map.walk = walk;
  if (run) map.run = run;
  if (jump) map.jump = jump;
  if (fall) map.fall = fall;
  if (slide) map.slide = slide;
  // Si ning煤n clip coincide por nombre, usar el primero como base para locomoci贸n
  if (!map.idle && !map.walk && !map.run && clips[0]) {
    map.idle = clips[0];
    map.walk = clips[0];
    map.run = clips[0];
  }
  return map;
}

interface BoneRestInfo {
  localQ: THREE.Quaternion;
  modelQ: THREE.Quaternion;
  modelQInv: THREE.Quaternion;
}

function processLoadedGltfScene(
  rawScene: THREE.Group,
  clips: THREE.AnimationClip[],
  fileName: string,
  buffer: ArrayBuffer,
  initialColors?: Partial<ChibiZoneColors>,
  customId?: string,
  options?: LoadChibiGltfOptions
): LoadedChibiGltf {
  const targetHeight = options?.targetHeight ?? TARGET_CHAR_HEIGHT;
  const preserveOriginalMaterial = options?.preserveOriginalMaterial ?? false;
  const facingOffsetYaw = options?.facingOffsetYaw ?? 0;

  const container = new THREE.Group();
  container.name = 'chibi_gltf_normalized';
  container.add(rawScene);

  if (Math.abs(facingOffsetYaw) > 1e-5) {
    rawScene.rotation.y = facingOffsetYaw;
  }

  // Corregir transformaciones/escala heredadas de FBX y alinear altura & pivote
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getSize(_size);

  const rawHeight = Math.max(0.001, _size.y);
  const scaleFactor = targetHeight / rawHeight;

  rawScene.scale.multiplyScalar(scaleFactor);
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getCenter(_center);

  rawScene.position.x -= _center.x;
  rawScene.position.z -= _center.z;
  rawScene.position.y -= _box.min.y;

  let hasSkeleton = false;
  const shaderHandles: ChibiZoneShaderHandle[] = [];
  const origStdMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: THREE.Color; baseIntensity: number }> = [];

  rawScene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkeleton = true;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      if (preserveOriginalMaterial) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std && 'emissive' in std && std.emissive) {
            origStdMaterials.push({
              mat: std,
              baseEmissive: std.emissive.clone(),
              baseIntensity: std.emissiveIntensity ?? 0,
            });
          }
        }
        return;
      }

      const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const stdMat = origMat as THREE.MeshStandardMaterial | undefined;
      const baseMap = stdMat?.map ?? null;
      if (baseMap) {
        baseMap.colorSpace = THREE.SRGBColorSpace;
        baseMap.needsUpdate = true;
      }

      const handle = createChibiZoneMaterial(baseMap, initialColors, {
        roughness: typeof stdMat?.roughness === 'number' ? stdMat.roughness : 0.72,
        metalness: typeof stdMat?.metalness === 'number' ? stdMat.metalness : 0.04,
        side: stdMat?.side ?? THREE.FrontSide,
      });
      mesh.material = handle.material;
      shaderHandles.push(handle);
    }
  });

  const bones = hasSkeleton ? detectHumanoidBones(rawScene) : {};

  // Soldar esqueletos secundarios de cabeza (ej. `personaje.glb` Roze tiene body_skel + head_skel)
  // al hueso `spineUpper` del cuerpo para que la cabeza/capucha/m谩scara jam谩s se despegue del torso.
  const extraHeads: THREE.Object3D[] = [];
  if (hasSkeleton && bones.spineUpper) {
    container.updateMatrixWorld(true);
    const allSpineUppers = findAllBonesByKeyword(rawScene, ['j_spine4']);
    for (const sec of allSpineUppers) {
      if (sec !== bones.spineUpper && !isDescendantOf(sec, bones.spineUpper)) {
        bones.spineUpper.attach(sec);
      }
    }
    const allHeads = findAllBonesByKeyword(rawScene, ['j_head', 'head1']);
    for (const h of allHeads) {
      if (h !== bones.head) extraHeads.push(h);
    }
  }

  container.updateMatrixWorld(true);
  container.getWorldQuaternion(_qContainerInv).invert();

  const mixer = clips.length > 0 ? new THREE.AnimationMixer(rawScene) : null;
  const clipMap = mixer ? buildClipMap(clips) : {};
  const actions = new Map<ClipBucket, THREE.AnimationAction>();
  let activeBucket: ClipBucket | null = null;

  if (mixer) {
    (Object.keys(clipMap) as ClipBucket[]).forEach((bucket) => {
      const clip = clipMap[bucket];
      if (!clip) return;
      const action = mixer.clipAction(clip);
      if (bucket === 'jump') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(bucket, action);
    });
    const startBucket: ClipBucket = actions.has('idle') ? 'idle' : (actions.keys().next().value as ClipBucket);
    const startAction = startBucket ? actions.get(startBucket) : undefined;
    if (startAction) {
      startAction.play();
      activeBucket = startBucket;
    }
  }

  const pickBucket = (p: AnimPose): ClipBucket => {
    if (!p.grounded) {
      if (actions.has('jump') && p.pelvisY > 0.79) return 'jump';
      if (actions.has('fall')) return 'fall';
      if (actions.has('jump')) return 'jump';
    }
    if (p.pelvisY < 0.5 && actions.has('slide')) return 'slide';
    if (p.speed > 7.8) {
      if (actions.has('run')) return 'run';
      if (actions.has('walk')) return 'walk';
    }
    if (p.speed > 0.35) {
      if (actions.has('walk')) return 'walk';
      if (actions.has('run')) return 'run';
    }
    return actions.has('idle') ? 'idle' : (activeBucket ?? 'idle');
  };

  // Guardar pose base local + orientaci贸n respecto al espacio modelo (+Y arriba, +Z frente, +X izquierda)
  // Esto permite re-targeting matem谩tico exacto en ValveBiped, CoD j_*, Mixamo, Blender y Sketchfab.
  const restMap = new Map<THREE.Object3D, BoneRestInfo>();
  const registerBone = (b: THREE.Object3D | undefined) => {
    if (!b || restMap.has(b)) return;
    b.getWorldQuaternion(_qBoneWorld);
    const modelQ = _qContainerInv.clone().multiply(_qBoneWorld);
    restMap.set(b, {
      localQ: b.quaternion.clone(),
      modelQ,
      modelQInv: modelQ.clone().invert(),
    });
  };
  Object.values(bones).forEach(registerBone);
  extraHeads.forEach(registerBone);

  // Saber qu茅 huesos realmente anima el AnimationMixer para evitar acumulaci贸n si un clip no los incluye
  const animatedBoneNames = new Set<string>();
  for (const clip of clips) {
    for (const track of clip.tracks) {
      const targetName = track.name.split('.')[0];
      if (targetName) animatedBoneNames.add(targetName);
    }
  }

  const applyModelDeltaQuat = (
    bone: THREE.Object3D | undefined,
    deltaModelQ: THREE.Quaternion,
    weight = 1,
    mixerActive = false
  ) => {
    if (!bone) return;
    const rest = restMap.get(bone);
    if (!rest) return;
    if (weight < 0.999) {
      _qTmp.identity().slerp(deltaModelQ, weight);
    } else {
      _qTmp.copy(deltaModelQ);
    }
    // Transformar rotaci贸n en espacio modelo al espacio local de reposo del hueso:
    // localDelta = inv(restModelQ) * deltaModelQ * restModelQ
    _qLocalDelta.copy(rest.modelQInv).multiply(_qTmp).multiply(rest.modelQ);
    if (mixerActive && animatedBoneNames.has(bone.name)) {
      bone.quaternion.multiply(_qLocalDelta);
      return;
    }
    bone.quaternion.copy(rest.localQ).multiply(_qLocalDelta);
  };

  const applyModelDeltaEuler = (
    bone: THREE.Object3D | undefined,
    rx: number,
    ry: number,
    rz: number,
    mixerActive = false
  ) => {
    if (!bone) return;
    _eulerTmp.set(rx, ry, rz);
    _qTmp.setFromEuler(_eulerTmp);
    applyModelDeltaQuat(bone, _qTmp, 1, mixerActive);
  };

  const _deltaQ = new THREE.Quaternion();

  return {
    id: customId || `skin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: fileName,
    scene: container,
    shaderHandles,
    mixer,
    clips,
    hasSkeleton,
    bones,
    height: targetHeight,
    rawBuffer: buffer,
    setColors(colors: Partial<ChibiZoneColors>) {
      for (const h of shaderHandles) h.updateColors(colors);
    },
    setHitFlash(amount: number) {
      for (const h of shaderHandles) h.setHitFlash(amount);
      for (const entry of origStdMaterials) {
        if (amount > 0.01) {
          entry.mat.emissive.copy(entry.baseEmissive).lerp(_whiteColor, Math.min(1, amount));
          entry.mat.emissiveIntensity = Math.max(entry.baseIntensity, amount * 0.55);
        } else {
          entry.mat.emissive.copy(entry.baseEmissive);
          entry.mat.emissiveIntensity = entry.baseIntensity;
        }
      }
    },
    applyAnimPose(p: AnimPose, dt: number, _stridePhase: number) {
      if (mixer) {
        const nextBucket = pickBucket(p);
        if (nextBucket !== activeBucket) {
          const prevAction = activeBucket ? actions.get(activeBucket) : undefined;
          const nextAction = actions.get(nextBucket);
          if (nextAction) {
            nextAction.reset().setEffectiveWeight(1).play();
            if (prevAction && prevAction !== nextAction) {
              prevAction.crossFadeTo(nextAction, nextBucket === 'slide' || nextBucket === 'jump' ? 0.12 : 0.2, false);
            }
            activeBucket = nextBucket;
          }
        }
        // Ajustar velocidad del clip de forma natural seg煤n velocidad real
        mixer.timeScale =
          activeBucket === 'idle'
            ? 1.0
            : p.speed > 0.35
              ? Math.min(1.6, Math.max(0.75, p.speed / (activeBucket === 'run' ? 11.5 : 6.0)))
              : 0.9;
        mixer.update(dt);
      }

      if (hasSkeleton && Object.keys(bones).length > 0) {
        const mixerActive = Boolean(mixer);
        // Columna y cabeza siguen siempre el apuntado y el lean del cuerpo en espacio modelo
        applyModelDeltaEuler(bones.spine, p.spineX * 0.7, p.upperBodyYawOffset * 0.85, p.spineZ * 0.7, mixerActive);
        _eulerTmp.set(p.headX - p.aimPitch * 0.42, p.upperBodyYawOffset * 0.15, p.headZ);
        _deltaQ.setFromEuler(_eulerTmp);
        applyModelDeltaQuat(bones.head, _deltaQ, 1, mixerActive);
        for (const eh of extraHeads) {
          applyModelDeltaQuat(eh, _deltaQ, 1, mixerActive);
        }

        if (!mixerActive) {
          // Re-targeting exacto en espacio modelo (+Y arriba, +Z frente, +X izquierda)
          applyModelDeltaQuat(bones.leftUpLeg, p.leftHipQ, 0.92);
          applyModelDeltaQuat(bones.rightUpLeg, p.rightHipQ, 0.92);
          applyModelDeltaEuler(bones.leftLeg, p.leftKneeX * 0.92, 0, 0);
          applyModelDeltaEuler(bones.rightLeg, p.rightKneeX * 0.92, 0, 0);
          applyModelDeltaEuler(bones.leftFoot, p.leftAnkleX * 0.72, 0, 0);
          applyModelDeltaEuler(bones.rightFoot, p.rightAnkleX * 0.72, 0, 0);
          applyModelDeltaQuat(bones.leftArm, p.leftShoulderQ, 0.74);
          applyModelDeltaQuat(bones.rightArm, p.rightShoulderQ, 0.74);
          applyModelDeltaEuler(bones.leftForeArm, p.leftElbowX * 0.78, 0, 0);
          applyModelDeltaEuler(bones.rightForeArm, (p.rightElbowX - p.weaponKickPitch * 0.45) * 0.78, 0, 0);
        }

        container.position.set(p.pelvisShiftX * 0.6, (p.pelvisY - 0.76) * 0.8, 0);
        container.rotation.set(p.pelvisRollX, 0, p.pelvisTiltZ);
      } else {
        // Malla 煤nica sin huesos: locomoci贸n expresiva viva (nunca pose congelada!)
        const moving = p.grounded && p.speed > 0.35;
        const hop = moving ? Math.abs(Math.sin(_stridePhase)) * Math.min(0.14, p.speed * 0.012) : 0;
        const waddle = moving ? Math.sin(_stridePhase) * Math.min(0.09, p.speed * 0.008) : 0;
        const breath = 1 + p.chestBreath * 0.028;
        const squashY = p.grounded ? (moving ? 1 + Math.cos(_stridePhase * 2) * 0.028 : breath) : 1.04;
        container.position.set(p.pelvisShiftX * 0.7, Math.max(-0.22, (p.pelvisY - 0.76) * 0.85 + hop), 0);
        container.scale.set(1 / Math.sqrt(Math.max(0.8, squashY)), squashY, 1 / Math.sqrt(Math.max(0.8, squashY)));
        container.rotation.order = 'YXZ';
        container.rotation.set(
          p.spineX * 0.85 + p.pelvisRollX - p.weaponKickPitch * 0.18,
          p.upperBodyYawOffset,
          p.spineZ + p.pelvisTiltZ + waddle
        );
      }
    },
    dispose() {
      mixer?.stopAllAction();
      for (const h of shaderHandles) h.dispose();
      container.
