/**
 * chibiGltfLoader.ts
 * Cargador y normalizador automático para el modelo Chibi Ninja glTF/GLB (`Mesh1_Material.001_0`):
 * - Normaliza matrices heredadas de FBX (escala / rotación / traslación desfasadas).
 * - Escala uniformemente para igualar la altura del personaje original (~1.88m)
 *   y alinea la base de los pies exactamente en `y = 0` centrado en X/Z.
 * - Aplica `createChibiZoneMaterial` sobre la textura base única (`Material.001_baseColor.png`)
 *   para personalización de colores en tiempo real sin perder sombreado ni detalle.
 * - Si el archivo incluye huesos/clips, expone `AnimationMixer`; si es malla única sin huesos,
 *   el `animRig` aplica locomoción/inclinación/salto/slide sobre el grupo raíz manteniendo sockets.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  createChibiZoneMaterial,
  type ChibiZoneColors,
  type ChibiZoneShaderHandle,
} from './chibiNinjaShader';

export interface LoadedChibiGltf {
  name: string;
  scene: THREE.Group;
  shaderHandles: ChibiZoneShaderHandle[];
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  hasSkeleton: boolean;
  height: number;
  setColors: (colors: Partial<ChibiZoneColors>) => void;
  setHitFlash: (amount: number) => void;
  dispose: () => void;
}

const TARGET_CHAR_HEIGHT = 1.88;

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

function processLoadedGltfScene(
  rawScene: THREE.Group,
  clips: THREE.AnimationClip[],
  fileName: string,
  initialColors?: Partial<ChibiZoneColors>
): LoadedChibiGltf {
  // 1. Envolver en contenedor limpio y corregir transformaciones/escala heredadas de FBX
  const container = new THREE.Group();
  container.name = 'chibi_gltf_normalized';
  container.add(rawScene);

  // Actualiza matrices heredadas y mide caja envolvente real en espacio de mundo
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getSize(_size);

  // Evita división por cero si el archivo viene vacío
  const rawHeight = Math.max(0.001, _size.y);
  const scaleFactor = TARGET_CHAR_HEIGHT / rawHeight;

  // Escala uniforme y centrado en suelo (pies en y = 0, centro en x/z = 0)
  rawScene.scale.multiplyScalar(scaleFactor);
  container.updateMatrixWorld(true);
  _box.setFromObject(rawScene);
  _box.getCenter(_center);

  rawScene.position.x -= _center.x;
  rawScene.position.z -= _center.z;
  rawScene.position.y -= _box.min.y;

  // 2. Detectar si trae esqueleto y envolver `Material.001` con el shader de tintado por zonas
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

  const mixer = clips.length > 0 ? new THREE.AnimationMixer(rawScene) : null;

  return {
    name: fileName,
    scene: container,
    shaderHandles,
    mixer,
    clips,
    hasSkeleton,
    height: TARGET_CHAR_HEIGHT,
    setColors(colors: Partial<ChibiZoneColors>) {
      for (const h of shaderHandles) h.updateColors(colors);
    },
    setHitFlash(amount: number) {
      for (const h of shaderHandles) h.setHitFlash(amount);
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

/**
 * Parsea un archivo `.glb` o `.gltf` seleccionado localmente por el usuario (sin 404s).
 */
export async function parseChibiGltfFile(
  file: File,
  initialColors?: Partial<ChibiZoneColors>
): Promise<LoadedChibiGltf> {
  const buffer = await file.arrayBuffer();
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (gltf) => {
        resolve(processLoadedGltfScene(gltf.scene, gltf.animations ?? [], file.name, initialColors));
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('No se pudo leer el archivo glTF/GLB.'));
      }
    );
  });
}
