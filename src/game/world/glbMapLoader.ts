/**
 * glbMapLoader.ts
 * Cargador de mapas `.glb` completos (locales o sincronizados por LAN/P2P):
 * - Normaliza orientación/escala razonable (si viene en cm de FBX o gigante).
 * - Genera colisiones estáticas reales (mallas para raycast de balas/gancho/suelo
 *   + AABBs horizontales para muros/obstáculos/props sin atravesarlos).
 * - Detecta marcadores de spawn (`spawn`, `SpawnPoint`, `player_spawn`, etc.) o
 *   calcula automáticamente puntos despejados sobre el suelo válido.
 * - Incluye límite de arena y altura mínima de rescate para evitar caer al vacío.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { WorldOBBCollider } from './MapLayout';

export interface LoadedGlbMap {
  id: string;
  name: string;
  root: THREE.Group;
  collisionMeshes: THREE.Mesh[];
  obstacleBoxes: WorldOBBCollider[];
  spawns: Array<{ x: number; y: number; z: number; yaw: number }>;
  halfSize: number;
  floorMinY: number;
  rawBuffer: ArrayBuffer;
  dispose: () => void;
}

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);
const _origin = new THREE.Vector3();

export async function parseGlbMapBuffer(
  buffer: ArrayBuffer,
  name: string,
  id = `glb_${Date.now()}`
): Promise<LoadedGlbMap> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer.slice(0),
      '',
      (g) => resolve(g),
      (err) => reject(err instanceof Error ? err : new Error('No se pudo leer el mapa .glb'))
    );
  });

  const root = new THREE.Group();
  root.name = `glb_map_${id}`;
  const raw = gltf.scene;
  root.add(raw);
  root.updateMatrixWorld(true);

  _box.setFromObject(raw);
  _box.getSize(_size);
  _box.getCenter(_center);

  // Si viene muy pequeño (<8m) o gigante (>320m) por escala FBX/Blender, normalizar a ~90m
  const horizMax = Math.max(_size.x, _size.z, 0.001);
  if (horizMax < 8 || horizMax > 320) {
    const scale = 90 / horizMax;
    raw.scale.multiplyScalar(scale);
    root.updateMatrixWorld(true);
    _box.setFromObject(raw);
    _box.getSize(_size);
    _box.getCenter(_center);
  }

  // Centrar en X/Z y apoyar el suelo principal en y = 0
  raw.position.x -= _center.x;
  raw.position.z -= _center.z;
  raw.position.y -= _box.min.y;
  root.updateMatrixWorld(true);

  _box.setFromObject(raw);
  _box.getSize(_size);

  const collisionMeshes: THREE.Mesh[] = [];
  const obstacleBoxes: WorldOBBCollider[] = [];
  const detectedSpawns: Array<{ x: number; y: number; z: number; yaw: number }> = [];

  let meshIdx = 0;
  raw.traverse((obj) => {
    const nm = (obj.name || '').toLowerCase();
    // Detectar empties / nodos marcados como Spawn
    if (nm.includes('spawn') || nm.includes('start_pos') || nm.includes('playerstart')) {
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      detectedSpawns.push({
        x: wp.x,
        y: wp.y + 0.1,
        z: wp.z,
        yaw: obj.rotation.y || Math.PI,
      });
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Materiales estables y culling correcto para mantener FPS altos en móvil
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
        }
        std.side = THREE.DoubleSide;
      }
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();

      // Ignorar mallas puramente decorativas si su nombre incluye "sky" o "cloud" o "fx"
      if (!nm.includes('sky') && !nm.includes('cloud') && !nm.includes('nocollide') && !nm.includes('trigger')) {
        collisionMeshes.push(mesh);

        // Extraer cajas sólidas AABB para muros/cajas/pilares pequeños (evita atravesar paredes)
        const mb = new THREE.Box3().setFromObject(mesh);
        const ms = mb.getSize(new THREE.Vector3());
        const mc = mb.getCenter(new THREE.Vector3());
        const isGroundSlab = ms.y < 1.2 && Math.max(ms.x, ms.z) > 12;
        const isGiantOuter = Math.max(ms.x, ms.z) > Math.max(_size.x, _size.z) * 0.72 && ms.y > 4;
        if (!isGroundSlab && !isGiantOuter && ms.y >= 0.45 && ms.x >= 0.3 && ms.z >= 0.3 && obstacleBoxes.length < 180) {
          obstacleBoxes.push({
            id: `glb-col-${meshIdx++}`,
            cx: mc.x,
            cz: mc.z,
            minY: mb.min.y,
            maxY: mb.max.y,
            halfX: ms.x * 0.48,
            halfZ: ms.z * 0.48,
            cos: 1,
            sin: 0,
            rotY: 0,
            kind: ms.y > 4.2 ? 'building' : 'cover',
            walkable: ms.y < 14,
          });
        }
      }
    }
  });

  const halfSize = Math.max(24, Math.min(180, Math.max(_size.x, _size.z) * 0.5));
  const floorMinY = _box.min.y - 6.0;

  // Fallback automático de puntos de spawn sobre suelo válido vía raycast descendente
  if (detectedSpawns.length === 0) {
    const probes: Array<[number, number]> = [
      [0, 0],
      [halfSize * 0.35, 0],
      [-halfSize * 0.35, 0],
      [0, halfSize * 0.35],
      [0, -halfSize * 0.35],
      [halfSize * 0.28, halfSize * 0.28],
      [-halfSize * 0.28, -halfSize * 0.28],
    ];
    for (const [px, pz] of probes) {
      _origin.set(px, _box.max.y + 8, pz);
      _raycaster.set(_origin, _down);
      _raycaster.far = _size.y + 20;
      const hits = _raycaster.intersectObjects(collisionMeshes, false);
      if (hits.length > 0 && hits[0].face) {
        const worldNormal = hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld);
        if (worldNormal.y > 0.55) {
          detectedSpawns.push({
            x: px,
            y: hits[0].point.y + 0.08,
            z: pz,
            yaw: Math.atan2(-px, -pz) || Math.PI,
          });
        }
      }
    }
  }

  if (detectedSpawns.length === 0) {
    detectedSpawns.push({ x: 0, y: 0.2, z: 0, yaw: Math.PI });
  }

  return {
    id,
    name: name.slice(0, 48),
    root,
    collisionMeshes,
    obstacleBoxes,
    spawns: detectedSpawns,
    halfSize,
    floorMinY,
    rawBuffer: buffer,
    dispose() {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material?.dispose();
        }
      });
    },
  };
}
