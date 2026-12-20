/**
 * chibiGltfLoader.ts
 * Cargador y auto-animador universal para skins `.glb` / `.gltf`:
 * - Normaliza matrices heredadas de FBX (escala / rotación / traslación desfasadas).
 * - Escala uniformemente para igualar la altura del personaje original (~1.88m)
 *   y alinea la base de los pies exactamente en `y = 0` centrado en X/Z.
 * - Detecta huesos humanoides (Mixamo / Blender / Sketchfab) para re-targetear
 *   automáticamente las animaciones del juego (`AnimPose`) sobre el esqueleto importado!
 * - Si el archivo es malla única sin huesos, aplica animación procedural viva
 *   (zancada/bote, inclinación, slide, salto, giro de torso y retroceso) para que JAMÁS quede estático.
 * - Aplica `createChibiZoneMaterial` sobre la textura base única para personalización en tiempo real.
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
  head?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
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

const TARGET_CHAR_HEIGHT = 1.88;

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();
const _eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');

function findBoneByKeywords(root: THREE.Object3D, keywords: string[]): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  root.traverse((obj) => {
    if (found) return;
    const nm = (obj.name || '').toLowerCase();
    if (!nm) return;
    for (const kw of keywords) {
      if (nm.includes(kw)) {
        found = obj;
        return;
      }
    }
  });
  return found;
}

function detectHumanoidBones(root: THREE.Object3D): RetargetBoneMap {
  return {
    hips: findBoneByKeywords(root, ['hips', 'pelvis', 'root_bone']),
    spine: findBoneByKeywords(root, ['spine1', 'spine2', 'spine', 'torso', 'chest']),
    head: findBoneByKeywords(root, ['head']),
    leftUpLeg: findBoneByKeywords(root, ['leftupleg', 'thigh_l', 'thigh.l', 'left_thigh', 'upperleg_l']),
    rightUpLeg: findBoneByKeywords(root, ['rightupleg', 'thigh_r', 'thigh.r', 'right_thigh', 'upperleg_r']),
    leftLeg: findBoneByKeywords(root, ['leftleg', 'shin_l', 'calf_l', 'knee_l', 'lowerleg_l']),
    rightLeg: findBoneByKeywords(root, ['rightleg', 'shin_r', 'calf_r', 'knee_r', 'lowerleg_r']),
    leftArm: findBoneByKeywords(root, ['leftarm', 'upperarm_l', 'shoulder_l', 'left_arm']),
    rightArm: findBoneByKeywords(root, ['rightarm', 'upperarm_r', 'shoulder_r', 'right_arm']),
    leftForeArm: findBoneByKeywords(root, ['leftforearm', 'forearm_l', 'elbow_l']),
    rightForeArm: findBoneByKeywords(root, ['rightforearm', 'forearm_r', 'elbow_r']),
  };
}

function processLoadedGltfScene(
  rawScene: THREE.Group,
  clips: THREE.AnimationClip[],
  fileName: string,
  buffer: ArrayBuffer,
  initialColors?: Partial<ChibiZoneColors>,
  customId?: string
): LoadedChibiGltf {
  const container = new THREE.Group();
  container.name = 'chibi_gltf_normalized';
  container.add(rawScene);

  // Corregir transformaciones/escala heredadas de FBX y alinear altura & pivote
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getSize(_size);

  const rawHeight = Math.max(0.001, _size.y);
  const scaleFactor = TARGET_CHAR_HEIGHT / rawHeight;

  rawScene.scale.multiplyScalar(scaleFactor);
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getCenter(_center);

  rawScene.position.x -= _center.x;
  rawScene.position.z -= _center.z;
  rawScene.position.y -= _box.min.y;

  let hasSkeleton = false;
  const shaderHandles: ChibiZoneShaderHandle[] = [];

  rawScene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkeleton = true;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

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
  const mixer = clips.length > 0 ? new THREE.AnimationMixer(rawScene) : null;
  if (mixer && clips[0]) {
    mixer.clipAction(clips[0]).play();
  }

  // Guardar pose base de los huesos para aplicar offsets sin acumular error
  const restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  Object.values(bones).forEach((b) => {
    if (b) restQuats.set(b, b.quaternion.clone());
  });

  const applyBoneOffset = (bone: THREE.Object3D | undefined, rx: number, ry: number, rz: number) => {
    if (!bone) return;
    const base = restQuats.get(bone);
    if (!base) return;
    _eulerTmp.set(rx, ry, rz);
    _qTmp.setFromEuler(_eulerTmp);
    bone.quaternion.copy(base).multiply(_qTmp);
  };

  return {
    id: customId || `skin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: fileName,
    scene: container,
    shaderHandles,
    mixer,
    clips,
    hasSkeleton,
    bones,
    height: TARGET_CHAR_HEIGHT,
    rawBuffer: buffer,
    setColors(colors: Partial<ChibiZoneColors>) {
      for (const h of shaderHandles) h.updateColors(colors);
    },
    setHitFlash(amount: number) {
      for (const h of shaderHandles) h.setHitFlash(amount);
    },
    applyAnimPose(p: AnimPose, dt: number, stridePhase: number) {
      if (mixer) {
        // Ajustar velocidad del clip según velocidad real de movimiento
        mixer.timeScale = p.speed > 0.35 ? Math.min(1.65, 0.7 + p.speed * 0.08) : 0.45;
        mixer.update(dt);
      }

      if (hasSkeleton && Object.keys(bones).length > 0) {
        // Re-targeting directo de huesos sobre la máquina de estados del juego
        applyBoneOffset(bones.spine, p.spineX * 0.7, p.upperBodyYawOffset * 0.85, p.spineZ * 0.7);
        applyBoneOffset(bones.head, p.headX - p.aimPitch * 0.4, p.upperBodyYawOffset * 0.15, p.headZ);
        if (!mixer) {
          const swing = p.grounded && p.speed > 0.35 ? Math.sin(stridePhase) * Math.min(0.65, p.speed * 0.065) : 0;
          applyBoneOffset(bones.leftUpLeg, swing, 0, 0);
          applyBoneOffset(bones.rightUpLeg, -swing, 0, 0);
          applyBoneOffset(bones.leftLeg, Math.max(0, -swing * 0.7), 0, 0);
          applyBoneOffset(bones.rightLeg, Math.max(0, swing * 0.7), 0, 0);
          applyBoneOffset(bones.leftArm, -swing * 0.5 + 0.15, 0, 0.12);
          applyBoneOffset(bones.rightArm, -0.85 - p.weaponKickPitch * 0.5, 0, -0.1);
        }
        container.position.set(p.pelvisShiftX * 0.6, (p.pelvisY - 0.76) * 0.75, 0);
        container.rotation.set(p.pelvisRollX, 0, p.pelvisTiltZ);
      } else {
        // Malla única sin huesos: locomoción expresiva viva (nunca pose congelada!)
        const moving = p.grounded && p.speed > 0.35;
        const hop = moving ? Math.abs(Math.sin(stridePhase)) * Math.min(0.14, p.speed * 0.012) : 0;
        const waddle = moving ? Math.sin(stridePhase) * Math.min(0.09, p.speed * 0.008) : 0;
        const breath = 1 + p.chestBreath * 0.028;
        const squashY = p.grounded ? (moving ? 1 + Math.cos(stridePhase * 2) * 0.028 : breath) : 1.04;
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
      container.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    },
  };
}

export async function parseChibiGltfBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  initialColors?: Partial<ChibiZoneColors>,
  customId?: string
): Promise<LoadedChibiGltf> {
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer.slice(0),
      '',
      (gltf) => {
        resolve(processLoadedGltfScene(gltf.scene, gltf.animations ?? [], fileName, buffer, initialColors, customId));
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('No se pudo leer el archivo glTF/GLB.'));
      }
    );
  });
}

export async function parseChibiGltfFile(
  file: File,
  initialColors?: Partial<ChibiZoneColors>
): Promise<LoadedChibiGltf> {
  const buffer = await file.arrayBuffer();
  return parseChibiGltfBuffer(buffer, file.name, initialColors);
}
