/**
 * glbMapLoader.ts
 * Cargador optimizado de mapas `.glb` completos (integrados como Nuketown o importados en LAN/P2P):
 * - Normaliza orientación/escala al suelo real (`y = 0`) y centra en X/Z.
 * - Fusiona mallas estáticas por material (`mergeStaticMeshesByMaterial`) para reducir
 *   drásticamente draw calls en gama media (ej. Nuketown: 1,374 mallas -> ~20 draw calls).
 * - Extrae colisiones físicas precisas (OBBs ajustados por muro/casa/vehículo antes de fusionar
 *   + mallas fusionadas para raycast exacto de balas, gancho y suelo/escaleras/tejados).
 * - Detecta marcadores de spawn o alinea puntos FFA equilibrados mediante raycast al suelo.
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

export interface GlbMapLoadOptions {
  /** Si se indica, fuerza la mayor dimensión horizontal (X o Z) a este tamaño en metros */
  targetLength?: number;
  /** Límite de arena opcional (si no, se calcula automáticamente a partir del bounding box) */
  fixedHalfSize?: number;
  /** Spawns FFA candidatos (X, Z, yaw) que se ajustarán automáticamente a la altura del suelo real */
  spawnCandidates?: Array<{ x: number; z: number; yaw: number }>;
  /** Mejora suave de materiales sin textura (ideal para mapas estilo low-poly/Sketchfab) */
  enhanceMaterials?: boolean;
  /** Límite máximo de cajas de colisión horizontal extraídas */
  maxObstacleBoxes?: number;
}

const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);
const _origin = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _tmpV = new THREE.Vector3();
const _tmpN = new THREE.Vector3();

function isIgnoredDecorativeName(nm: string): boolean {
  return nm.includes('sky') || nm.includes('cloud') || nm.includes('nocollide') || nm.includes('trigger');
}

/**
 * Fusiona un grupo de mallas estáticas con el mismo material en 1 sola geometría no indexada
 * (position + normal + uv si aplica). Cero dependencias externas, ultra-rápido en móvil.
 */
function mergeGeometriesForMaterial(meshes: THREE.Mesh[]): THREE.BufferGeometry | null {
  let totalVerts = 0;
  let allHaveUv = true;

  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) continue;
    totalVerts += g.index ? g.index.count : pos.count;
    if (!g.getAttribute('uv')) allHaveUv = false;
  }

  if (totalVerts === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = allHaveUv ? new Float32Array(totalVerts * 2) : null;

  let cursor = 0;
  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) continue;

    let norm = g.getAttribute('normal');
    if (!norm) {
      g.computeVertexNormals();
      norm = g.getAttribute('normal');
    }
    const uv = allHaveUv ? g.getAttribute('uv') : null;
    const index = g.index;
    const count = index ? index.count : pos.count;

    const wm = m.matrixWorld;
    _normalMat.getNormalMatrix(wm);

    for (let i = 0; i < count; i++) {
      const vi = index ? index.getX(i) : i;
      _tmpV.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(wm);
      const p3 = (cursor + i) * 3;
      positions[p3] = _tmpV.x;
      positions[p3 + 1] = _tmpV.y;
      positions[p3 + 2] = _tmpV.z;

      if (norm) {
        _tmpN.set(norm.getX(vi), norm.getY(vi), norm.getZ(vi)).applyMatrix3(_normalMat).normalize();
        normals[p3] = _tmpN.x;
        normals[p3 + 1] = _tmpN.y;
        normals[p3 + 2] = _tmpN.z;
      } else {
        normals[p3 + 1] = 1;
      }

      if (uvs && uv) {
        const p2 = (cursor + i) * 2;
        uvs[p2] = uv.getX(vi);
        uvs[p2 + 1] = uv.getY(vi);
      }
    }
    cursor += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export async function parseGlbMapBuffer(
  buffer: ArrayBuffer,
  name: string,
  id = `glb_${Date.now()}`,
  options?: GlbMapLoadOptions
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

  const raw = gltf.scene;
  raw.updateMatrixWorld(true);

  _box.setFromObject(raw);
  _box.getSize(_size);
  _box.getCenter(_center);

  // Escala explícita (ej. Nuketown = 90m) o normalización automática si viene diminuto/gigante
  const horizMax = Math.max(_size.x, _size.z, 0.001);
  if (options?.targetLength && options.targetLength > 10) {
    const scale = options.targetLength / horizMax;
    raw.scale.multiplyScalar(scale);
    raw.updateMatrixWorld(true);
    _box.setFromObject(raw);
    _box.getSize(_size);
    _box.getCenter(_center);
  } else if (horizMax < 8 || horizMax > 320) {
    const scale = 90 / horizMax;
    raw.scale.multiplyScalar(scale);
    raw.updateMatrixWorld(true);
    _box.setFromObject(raw);
    _box.getSize(_size);
    _box.getCenter(_center);
  }

  // Centrar en X/Z y apoyar el suelo principal exactamente en y = 0
  raw.position.x -= _center.x;
  raw.position.z -= _center.z;
  raw.position.y -= _box.min.y;
  raw.updateMatrixWorld(true);

  _box.setFromObject(raw);
  _box.getSize(_size);

  const root = new THREE.Group();
  root.name = `glb_map_${id}`;

  const obstacleBoxes: WorldOBBCollider[] = [];
  const detectedSpawns: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const maxBoxes = options?.maxObstacleBoxes ?? 420;

  // Agrupar mallas por material para fusionar draw calls (1,374 mallas -> ~20!)
  const buckets = new Map<string, { mat: THREE.Material; meshes: THREE.Mesh[]; solid: boolean }>();
  const decorativeMeshes: THREE.Mesh[] = [];
  const disposedSrcGeos = new Set<THREE.BufferGeometry>();

  let meshIdx = 0;
  raw.traverse((obj) => {
    const nm = (obj.name || '').toLowerCase();
    if (nm.includes('spawn') || nm.includes('start_pos') || nm.includes('playerstart')) {
      const wp = new THREE.Vector3();
      obj.getWorldPosition(wp);
      detectedSpawns.push({ x: wp.x, y: wp.y + 0.1, z: wp.z, yaw: obj.rotation.y || Math.PI });
    }

    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const solid = !isIgnoredDecorativeName(nm);
    mesh.updateWorldMatrix(true, false);

    // Extraer colisiones OBB precisas desde las mallas individuales ANTES de fusionarlas
    if (solid && obstacleBoxes.length < maxBoxes) {
      const mb = new THREE.Box3().setFromObject(mesh);
      const ms = mb.getSize(new THREE.Vector3());
      const mc = mb.getCenter(new THREE.Vector3());
      const isGroundSlab = ms.y < 0.65 && Math.max(ms.x, ms.z) > 6.5;
      const isGiantOuter = Math.max(ms.x, ms.z) > Math.max(_size.x, _size.z) * 0.72 && ms.y > 4;
      const isTinyClutter = Math.max(ms.x, ms.y, ms.z) < 0.35;
      const isTallSign = mb.min.y > 11.5; // Carteles / antenas aéreas no bloquean a nivel de calle
      if (
        !isGroundSlab &&
        !isGiantOuter &&
        !isTinyClutter &&
        !isTallSign &&
        ms.y >= 0.4 &&
        ms.x >= 0.25 &&
        ms.z >= 0.25
      ) {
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
          kind: ms.y > 3.6 ? 'building' : 'cover',
          walkable: ms.y < 14,
        });
      }
    }

    if (!Array.isArray(mesh.material) && mesh.material) {
      const std = mesh.material as THREE.MeshStandardMaterial;
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
      }
      if (options?.enhanceMaterials && !std.map) {
        if (typeof std.roughness === 'number' && std.roughness > 0.94) {
          std.roughness = 0.86;
        }
        // Evitar negros puros aplastados bajo luz solar directa
        if (std.color && std.color.r < 0.04 && std.color.g < 0.04 && std.color.b < 0.04) {
          std.color.setRGB(0.08, 0.09, 0.11);
        }
      }
      std.side = THREE.DoubleSide;

      const key = `${std.uuid}_${solid ? 's' : 'd'}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { mat: std, meshes: [], solid };
        buckets.set(key, bucket);
      }
      bucket.meshes.push(mesh);
      disposedSrcGeos.add(mesh.geometry);
    } else {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      decorativeMeshes.push(mesh);
    }
  });

  const collisionMeshes: THREE.Mesh[] = [];

  for (const [, bucket] of buckets) {
    const mergedGeo = mergeGeometriesForMaterial(bucket.meshes);
    if (!mergedGeo) continue;
    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.mat);
    mergedMesh.name = `merged_${bucket.mat.name || 'mat'}`;
    mergedMesh.castShadow = true;
    mergedMesh.receiveShadow = true;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    root.add(mergedMesh);
    if (bucket.solid) {
      collisionMeshes.push(mergedMesh);
    }
  }

  for (const dm of decorativeMeshes) {
    root.add(dm);
    collisionMeshes.push(dm);
  }

  // Liberar geometrías fuente sin fusionar para ahorrar RAM en móviles gama media
  for (const g of disposedSrcGeos) g.dispose();

  root.updateMatrixWorld(true);

  const halfSize =
    options?.fixedHalfSize ?? Math.max(24, Math.min(180, Math.max(_size.x, _size.z) * 0.5));
  const floorMinY = _box.min.y - 6.0;

  // Resolver spawns FFA mediante raycast descendente contra la geometría real del mapa
  const snapSpawn = (px: number, pz: number, yaw: number): { x: number; y: number; z: number; yaw: number } => {
    _origin.set(px, _box.max.y + 8, pz);
    _raycaster.set(_origin, _down);
    _raycaster.far = _size.y + 20;
    const hits = _raycaster.intersectObjects(collisionMeshes, false);
    for (const h of hits) {
      if (h.point.y > 6.5) continue; // Evitar spawnear en techos altos o letreros
      if (h.face) {
        _normalMat.getNormalMatrix(h.object.matrixWorld);
        _tmpN.copy(h.face.normal).applyMatrix3(_normalMat).normalize();
        if (_tmpN.y < 0.55) continue;
      }
      return { x: px, y: Math.max(0.02, h.point.y + 0.08), z: pz, yaw };
    }
    return { x: px, y: 0.25, z: pz, yaw };
  };

  if (options?.spawnCandidates && options.spawnCandidates.length > 0) {
    for (const sc of options.spawnCandidates) {
      detectedSpawns.push(snapSpawn(sc.x, sc.z, sc.yaw));
    }
  } else if (detectedSpawns.length === 0) {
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
      detectedSpawns.push(snapSpawn(px, pz, Math.atan2(-px, -pz) || Math.PI));
    }
  }

  if (detectedSpawns.length === 0) {
    detectedSpawns.push({ x: 0, y: 0.25, z: 0, yaw: Math.PI });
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

// Caché de buffers crudos para mapas GLB integrados (ej. Nuketown)
const builtInMapBufferCache = new Map<string, ArrayBuffer>();

export async function loadBuiltInGlbMap(
  url: string,
  id: string,
  name: string,
  options?: GlbMapLoadOptions
): Promise<LoadedGlbMap> {
  let buf = builtInMapBufferCache.get(url);
  if (!buf) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
    buf = await res.arrayBuffer();
    builtInMapBufferCache.set(url, buf);
  }
  return parseGlbMapBuffer(buf.slice(0), name, id, options);
}
