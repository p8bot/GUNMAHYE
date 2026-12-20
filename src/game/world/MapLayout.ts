/**
 * MapLayout.ts
 * Estado dinámico de colisiones, plataformas caminables (techos, puentes, pasarelas,
 * contenedores) y detección de bordes (`checkLedgeGrab`) del mapa activo.
 *
 * Al cambiar de mapa mediante `loadActiveMap(mapId)`, todas las listas exportadas
 * (`WORLD_COLLIDERS`, `RAMPS`, `COVER_CRATES`, etc.) se actualizan en sitio para
 * mantener compatibilidad directa con `weaponSystem`, `grappleAbility`, `botSystem`
 * y `movementController`.
 */

import * as THREE from 'three';
import {
  MAP_CATALOG,
  type BarrierDef,
  type BoostPadDef,
  type BuildingDef,
  type CoverCrateDef,
  type MapDefinition,
  type MapId,
  type PlatformDef,
  type RampDef,
} from './mapDefs';

export type { BarrierDef, BoostPadDef, BuildingDef, CoverCrateDef, MapDefinition, MapId, PlatformDef, RampDef };

export interface AABBCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface WorldOBBCollider {
  id: string;
  cx: number;
  cz: number;
  minY: number;
  maxY: number;
  halfX: number;
  halfZ: number;
  cos: number; // Math.cos(-rotY) for world -> local
  sin: number; // Math.sin(-rotY) for world -> local
  rotY: number;
  kind: 'building' | 'wall' | 'barrier' | 'cover' | 'platform';
  /** Si true, el jugador puede pararse sobre maxY y escalar sus bordes */
  walkable?: boolean;
}

export interface LedgeInfo {
  colliderId: string;
  ledgeTopY: number;
  targetX: number; // posición segura encima del borde
  targetY: number;
  targetZ: number;
  normalX: number; // normal de la pared mirando hacia el jugador
  normalZ: number;
}

function makeOBB(
  id: string,
  cx: number,
  cz: number,
  minY: number,
  maxY: number,
  fullX: number,
  fullZ: number,
  rotY: number,
  kind: WorldOBBCollider['kind'],
  walkable = true
): WorldOBBCollider {
  return {
    id,
    cx,
    cz,
    minY,
    maxY,
    halfX: fullX * 0.5,
    halfZ: fullZ * 0.5,
    cos: Math.cos(-rotY),
    sin: Math.sin(-rotY),
    rotY,
    kind,
    walkable,
  };
}

// Arreglos mutables actualizados en sitio por `loadActiveMap(mapId)`
export let ACTIVE_MAP: MapDefinition = MAP_CATALOG.rooftops;
export let ACTIVE_MAP_ID: MapId = 'rooftops';
export let ACTIVE_HALF_SIZE: number = MAP_CATALOG.rooftops.halfSize;

export const BUILDINGS: BuildingDef[] = [];
export const PLATFORMS: PlatformDef[] = [];
export const RAMPS: RampDef[] = [];
export const BOOST_PADS: BoostPadDef[] = [];
export const BARRIERS: BarrierDef[] = [];
export const COVER_CRATES: CoverCrateDef[] = [];
export const BUILDING_COLLIDERS: AABBCollider[] = [];
export const WORLD_COLLIDERS: WorldOBBCollider[] = [];

// Soporte para mapas `.glb` importados (raycast real contra triángulos + obstáculos OBB)
export const GLB_COLLISION_MESHES: THREE.Mesh[] = [];
export let GLB_FLOOR_MIN_Y = -12;
export const GLB_SPAWN_POINTS: Array<{ x: number; y: number; z: number }> = [];

const _groundRay = new THREE.Raycaster();
const _groundOrigin = new THREE.Vector3();
const _groundDown = new THREE.Vector3(0, -1, 0);
const _groundNormMat = new THREE.Matrix3();
const _groundWorldNorm = new THREE.Vector3();

export function setGlbMapCollisionData(
  meshes: THREE.Mesh[],
  obstacles: WorldOBBCollider[],
  halfSize: number,
  floorMinY: number,
  spawns: Array<{ x: number; y: number; z: number }>
): void {
  ACTIVE_HALF_SIZE = halfSize;
  GLB_FLOOR_MIN_Y = floorMinY;
  GLB_COLLISION_MESHES.splice(0, GLB_COLLISION_MESHES.length, ...meshes);
  GLB_SPAWN_POINTS.splice(0, GLB_SPAWN_POINTS.length, ...spawns);

  BUILDINGS.splice(0, BUILDINGS.length);
  PLATFORMS.splice(0, PLATFORMS.length);
  RAMPS.splice(0, RAMPS.length);
  BOOST_PADS.splice(0, BOOST_PADS.length);
  BARRIERS.splice(0, BARRIERS.length);
  COVER_CRATES.splice(0, COVER_CRATES.length);
  BUILDING_COLLIDERS.splice(0, BUILDING_COLLIDERS.length);

  // Muros perimetrales de contención para el mapa GLB + obstáculos extraídos
  const hs = halfSize;
  const wh = 24;
  WORLD_COLLIDERS.splice(
    0,
    WORLD_COLLIDERS.length,
    ...obstacles,
    makeOBB('glb-wall-n', 0, -hs, -4, wh, hs * 2 + 2.6, 2.2, 0, 'wall', false),
    makeOBB('glb-wall-s', 0, hs, -4, wh, hs * 2 + 2.6, 2.2, 0, 'wall', false),
    makeOBB('glb-wall-w', -hs, 0, -4, wh, 2.2, hs * 2 + 2.6, 0, 'wall', false),
    makeOBB('glb-wall-e', hs, 0, -4, wh, 2.2, hs * 2 + 2.6, 0, 'wall', false)
  );
}

export function clearGlbMapCollisionData(): void {
  GLB_COLLISION_MESHES.splice(0, GLB_COLLISION_MESHES.length);
  GLB_SPAWN_POINTS.splice(0, GLB_SPAWN_POINTS.length);
  GLB_FLOOR_MIN_Y = -12;
  loadActiveMap(ACTIVE_MAP_ID);
}

export function loadActiveMap(mapId: MapId): MapDefinition {
  const def = MAP_CATALOG[mapId] ?? MAP_CATALOG.rooftops;
  ACTIVE_MAP = def;
  ACTIVE_MAP_ID = def.id;
  ACTIVE_HALF_SIZE = def.halfSize;

  BUILDINGS.splice(0, BUILDINGS.length, ...def.buildings);
  PLATFORMS.splice(0, PLATFORMS.length, ...def.platforms);
  RAMPS.splice(0, RAMPS.length, ...def.ramps);
  BOOST_PADS.splice(0, BOOST_PADS.length, ...def.boostPads);
  BARRIERS.splice(0, BARRIERS.length, ...def.barriers);
  COVER_CRATES.splice(0, COVER_CRATES.length, ...def.coverCrates);

  BUILDING_COLLIDERS.splice(
    0,
    BUILDING_COLLIDERS.length,
    ...def.buildings.map((b) => ({
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
      maxY: b.h,
    }))
  );

  const hs = def.halfSize;
  const wh = def.wallHeight;
  const builtColliders: WorldOBBCollider[] = [
    // Edificios (techos jugables si walkable=true)
    ...def.buildings.map((b) =>
      makeOBB(
        b.id,
        b.x,
        b.z,
        0,
        b.h,
        b.w + 0.25,
        b.d + 0.25,
        0,
        'building',
        Boolean(b.walkable)
      )
    ),
    // Puentes, pasarelas metálicas, balcones y parapetos
    ...def.platforms.map((p) =>
      makeOBB(
        p.id,
        p.x,
        p.z,
        p.minY,
        p.maxY,
        p.w,
        p.d,
        p.rotY ?? 0,
        'platform',
        p.style !== 'roof_parapet'
      )
    ),
    // Muros perimetrales sólidos de la arena
    makeOBB('wall-n', 0, -hs, 0, wh, hs * 2 + 2.6, 2.4, 0, 'wall', false),
    makeOBB('wall-s', 0, hs, 0, wh, hs * 2 + 2.6, 2.4, 0, 'wall', false),
    makeOBB('wall-w', -hs, 0, 0, wh, 2.4, hs * 2 + 2.6, 0, 'wall', false),
    makeOBB('wall-e', hs, 0, 0, wh, 2.4, hs * 2 + 2.6, 0, 'wall', false),
    // Barreras Jersey
    ...def.barriers.map((b) => makeOBB(b.id, b.x, b.z, 0, b.h, b.w, b.l, b.rotY, 'barrier', true)),
    // Cajas tácticas y contenedores de carga (se puede subir encima)
    ...def.coverCrates.map((c) => {
      const base = c.baseY ?? 0;
      return makeOBB(c.id, c.x, c.z, base, base + c.h, c.w, c.d, c.rotY, 'cover', true);
    }),
  ];

  WORLD_COLLIDERS.splice(0, WORLD_COLLIDERS.length, ...builtColliders);
  return def;
}

// Inicializar inmediatamente con Azoteas / Rooftops para demostrar gancho y mantle desde el primer segundo
loadActiveMap('rooftops');

/**
 * Resuelve colisiones horizontales de un círculo (x, z, radius) a la altura y
 * contra muros, edificios, contenedores y bordes de plataformas.
 */
export function resolveCircleWorldCollisions(
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  radius: number
): { x: number; z: number; vx: number; vz: number; collided: boolean } {
  let outX = x;
  let outZ = z;
  let outVx = vx;
  let outVz = vz;
  let collided = false;

  for (const c of WORLD_COLLIDERS) {
    // Permite caminar sobre el techo/plataforma (y >= maxY - 0.16) y pasar debajo de puentes/pasarelas (y + 1.55 <= minY)
    if (y >= c.maxY - 0.16 || y + 1.55 <= c.minY) continue;
    const dx = outX - c.cx;
    const dz = outZ - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    const clx = Math.max(-c.halfX, Math.min(lx, c.halfX));
    const clz = Math.max(-c.halfZ, Math.min(lz, c.halfZ));
    const ex = lx - clx;
    const ez = lz - clz;
    const dSq = ex * ex + ez * ez;
    if (dSq < radius * radius) {
      let lnx = 0;
      let lnz = 0;
      let pen = 0;
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        lnx = ex / d;
        lnz = ez / d;
        pen = radius - d;
      } else {
        const px = c.halfX - Math.abs(lx);
        const pz = c.halfZ - Math.abs(lz);
        if (px < pz) {
          lnx = lx >= 0 ? 1 : -1;
          pen = px + radius;
        } else {
          lnz = lz >= 0 ? 1 : -1;
          pen = pz + radius;
        }
      }
      const wnx = lnx * c.cos + lnz * c.sin;
      const wnz = -lnx * c.sin + lnz * c.cos;
      outX += wnx * pen;
      outZ += wnz * pen;
      const vn = outVx * wnx + outVz * wnz;
      if (vn < 0) {
        outVx -= wnx * vn;
        outVz -= wnz * vn;
      }
      collided = true;
    }
  }

  return { x: outX, z: outZ, vx: outVx, vz: outVz, collided };
}

/**
 * Comprueba si una coordenada está despejada a nivel de suelo (y optional baseY).
 */
export function isPointClearOfColliders(x: number, z: number, clearance = 1.15, baseY = 0): boolean {
  for (const c of WORLD_COLLIDERS) {
    if (baseY >= c.maxY - 0.08 || baseY + 1.6 <= c.minY) continue;
    const dx = x - c.cx;
    const dz = z - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    if (Math.abs(lx) < c.halfX + clearance && Math.abs(lz) < c.halfZ + clearance) {
      return false;
    }
  }
  return true;
}

/**
 * Calcula la altura real del suelo/rampa/techo/puente/contenedor bajo el punto (x, z).
 * `actorY` permite distinguir si el jugador está pasando POR DEBAJO de una pasarela o ENCIMA de ella.
 */
export function sampleGroundHeight(
  x: number,
  z: number,
  actorY = 0
): { height: number; slopePitch: number; onRamp: boolean } {
  let maxH = 0;
  let pitch = 0;
  let onRamp = false;

  // 1. Rampas curvas
  for (const r of RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    const cos = Math.cos(-r.rotY);
    const sin = Math.sin(-r.rotY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    if (Math.abs(lx) <= r.w * 0.5 + 0.55 && Math.abs(lz) <= r.l * 0.5) {
      const t = (lz + r.l * 0.5) / r.l;
      const h = r.h * (0.25 * t + 0.75 * t * t);
      if (h > maxH && h <= actorY + 0.95) {
        maxH = h;
        const slope = (r.h * (0.25 + 1.5 * t)) / r.l;
        pitch = Math.atan(slope);
        onRamp = true;
      }
    }
  }

  // 2. Techos, puentes, pasarelas, contenedores y cajas caminables
  const footMargin = 0.28;
  for (const c of WORLD_COLLIDERS) {
    if (!c.walkable) continue;
    // Solo se considera "suelo" si la cima no está demasiado por encima de los pies del jugador
    if (c.maxY > actorY + 0.68) continue;
    const dx = x - c.cx;
    const dz = z - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;
    if (Math.abs(lx) <= c.halfX + footMargin && Math.abs(lz) <= c.halfZ + footMargin) {
      if (c.maxY > maxH) {
        maxH = c.maxY;
        pitch = 0;
        onRamp = false;
      }
    }
  }

  // 3. Mallas reales de mapa `.glb` importado (suelos, rampas y plataformas)
  if (GLB_COLLISION_MESHES.length > 0) {
    _groundOrigin.set(x, actorY + 1.65, z);
    _groundRay.set(_groundOrigin, _groundDown);
    _groundRay.near = 0;
    _groundRay.far = 42;
    const hits = _groundRay.intersectObjects(GLB_COLLISION_MESHES, false);
    for (const h of hits) {
      if (h.point.y > actorY + 1.05) continue;
      if (h.face) {
        _groundNormMat.getNormalMatrix(h.object.matrixWorld);
        _groundWorldNorm.copy(h.face.normal).applyMatrix3(_groundNormMat).normalize();
        if (_groundWorldNorm.y < 0.48) continue; // ignorar paredes verticales
      }
      if (h.point.y > maxH || maxH === 0) {
        maxH = h.point.y;
        pitch = h.face ? Math.acos(Math.max(-1, Math.min(1, _groundWorldNorm.y))) : 0;
        onRamp = pitch > 0.12;
      }
      break;
    }
  }

  return { height: maxH, slopePitch: pitch, onRamp };
}

/**
 * Detección automática de borde (`ledgeCheck`) para animar el escalado (`mantle`).
 * Revisa si el jugador se encuentra justo frente y ligeramente por debajo de la arista
 * superior de un techo, caja, contenedor o pasarela caminable.
 */
export function checkLedgeGrab(
  x: number,
  y: number,
  z: number,
  moveDirX: number,
  moveDirZ: number,
  radius = 0.56,
  reachMargin = 0.72
): LedgeInfo | null {
  const dirLen = Math.hypot(moveDirX, moveDirZ);
  const fx = dirLen > 0.05 ? moveDirX / dirLen : 0;
  const fz = dirLen > 0.05 ? moveDirZ / dirLen : 0;

  let best: LedgeInfo | null = null;
  let bestScore = Infinity;

  for (const c of WORLD_COLLIDERS) {
    if (!c.walkable) continue;
    // La arista debe estar a la altura de las manos/pecho o ligeramente por encima de la cabeza
    const heightDiff = c.maxY - y;
    if (heightDiff < 0.35 || heightDiff > 2.35) continue;

    const dx = x - c.cx;
    const dz = z - c.cz;
    const lx = dx * c.cos - dz * c.sin;
    const lz = dx * c.sin + dz * c.cos;

    const clx = Math.max(-c.halfX, Math.min(lx, c.halfX));
    const clz = Math.max(-c.halfZ, Math.min(lz, c.halfZ));
    const ex = lx - clx;
    const ez = lz - clz;
    const dist = Math.hypot(ex, ez);

    // Debe estar tocando o muy cerca de la cara lateral exterior
    if (dist > radius + reachMargin || dist < 0.001) continue;

    // Normal en mundo desde la pared hacia el jugador
    const lnx = ex / dist;
    const lnz = ez / dist;
    const wnx = lnx * c.cos + lnz * c.sin;
    const wnz = -lnx * c.sin + lnz * c.cos;

    // Si el jugador se mueve, exigir que esté encarando mínimamente el borde
    if (dirLen > 0.05) {
      const facing = -(fx * wnx + fz * wnz);
      if (facing < 0.28) continue;
    }

    // Calcular punto de aterrizaje seguro sobre la cima (adentro del borde)
    const insetX = clx - lnx * 0.62;
    const insetZ = clz - lnz * 0.62;
    const safeLX = Math.max(-c.halfX + 0.35, Math.min(insetX, c.halfX - 0.35));
    const safeLZ = Math.max(-c.halfZ + 0.35, Math.min(insetZ, c.halfZ - 0.35));
    const targetX = c.cx + safeLX * c.cos + safeLZ * c.sin;
    const targetZ = c.cz - safeLX * c.sin + safeLZ * c.cos;

    // Asegura que no haya un parapeto/obstáculo bloqueando el punto exacto sobre el borde
    let blocked = false;
    for (const o of WORLD_COLLIDERS) {
      if (o.id === c.id) continue;
      if (o.minY >= c.maxY + 1.5 || o.maxY <= c.maxY + 0.1) continue;
      const odx = targetX - o.cx;
      const odz = targetZ - o.cz;
      const olx = odx * o.cos - odz * o.sin;
      const olz = odx * o.sin + odz * o.cos;
      if (Math.abs(olx) < o.halfX + 0.3 && Math.abs(olz) < o.halfZ + 0.3) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const score = dist + Math.abs(heightDiff - 1.15) * 0.5;
    if (score < bestScore) {
      bestScore = score;
      best = {
        colliderId: c.id,
        ledgeTopY: c.maxY,
        targetX,
        targetY: c.maxY,
        targetZ,
        normalX: wnx,
        normalZ: wnz,
      };
    }
  }

  return best;
}
