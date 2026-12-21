/**
 * weaponSystem.ts
 * Sistema modular de armas, raycast unificado contra coberturas/paredes/rampas/bots
 * y pool liviano de marcas de impacto en superficies (InstancedMesh zero-GC).
 *
 * Prioridad:
 * - Las balas y perdigones NUNCA atraviesan muros, cajas, barreras ni rampas.
 * - Cada disparo evalúa una lista unificada ordenada por la menor distancia `t`.
 * - La cámara TPS nunca dispara "desde atrás" de una pared si el jugador está pegado a ella.
 */

import * as THREE from 'three';
import { GLB_COLLISION_MESHES, RAMPS, WORLD_COLLIDERS, type WorldOBBCollider } from '../world/MapLayout';

export type PlayerWeaponId = 'rifle' | 'shotgun' | 'smg';

export interface WeaponDef {
  id: PlayerWeaponId;
  label: string;
  shortLabel: string;
  keyHint: string;
  pellets: number;
  cooldown: number;        // segundos entre disparos
  magSize: number;
  reloadTime: number;      // segundos
  damageNear: number;      // daño por proyectil / perdigón cerca
  damageFar: number;       // daño mínimo a larga distancia
  falloffStart: number;    // metros donde empieza la caída de daño
  falloffEnd: number;      // metros donde alcanza daño mínimo
  headshotMult: number;
  spreadHip: number;       // dispersión angular (radianes) sin ADS
  spreadAds: number;       // dispersión angular (radianes) con ADS
  maxRange: number;        // metros
  recoilKick: number;      // retroceso visual brazos/arma (0..1)
  recoilPitch: number;     // cabeceo de cámara por tiro (rad)
  camShake: number;        // intensidad de sacudida corta
  tracerColor: number;
  tracerColorAds: number;
  tracerThickness: number;
  tracerLife: number;
  auto: boolean;
}

export const PLAYER_WEAPONS: Record<PlayerWeaponId, WeaponDef> = {
  rifle: {
    id: 'rifle',
    label: 'Sniper',
    shortLabel: 'SNIPER',
    keyHint: '1',
    pellets: 1,
    cooldown: 0.98,
    magSize: 6,
    reloadTime: 1.55,
    damageNear: 88,
    damageFar: 74,
    falloffStart: 45,
    falloffEnd: 120,
    headshotMult: 2.0,
    spreadHip: 0.022,
    spreadAds: 0.0008,
    maxRange: 140,
    recoilKick: 1.0,
    recoilPitch: 0.068,
    camShake: 0.22,
    tracerColor: 0x7dd3fc,
    tracerColorAds: 0xe0f2fe,
    tracerThickness: 0.072,
    tracerLife: 0.14,
    auto: false,
  },
  shotgun: {
    id: 'shotgun',
    label: 'Escopeta',
    shortLabel: 'ESCOPETA',
    keyHint: '2',
    pellets: 7,
    cooldown: 0.78,
    magSize: 8,
    reloadTime: 1.35,
    damageNear: 22,  // 7 × 22 = 154 a quemarropa
    damageFar: 5,    // caída fuerte de lejos
    falloffStart: 7,
    falloffEnd: 28,
    headshotMult: 1.35,
    spreadHip: 0.072,
    spreadAds: 0.044, // abanico más cerrado en ADS
    maxRange: 48,
    recoilKick: 1.0,
    recoilPitch: 0.058,
    camShake: 0.24,
    tracerColor: 0xfbbf24,
    tracerColorAds: 0xfde68a,
    tracerThickness: 0.046,
    tracerLife: 0.082,
    auto: false,
  },
  smg: {
    id: 'smg',
    label: 'AK-47 Candy',
    shortLabel: 'AK-47',
    keyHint: '3',
    pellets: 1,
    cooldown: 0.08,
    magSize: 36,
    reloadTime: 1.05,
    damageNear: 15,
    damageFar: 9,
    falloffStart: 12,
    falloffEnd: 36,
    headshotMult: 1.45,
    spreadHip: 0.032,
    spreadAds: 0.014,
    maxRange: 68,
    recoilKick: 0.42,
    recoilPitch: 0.012,
    camShake: 0.055,
    tracerColor: 0xffe49e,
    tracerColorAds: 0x93c5fd,
    tracerThickness: 0.042,
    tracerLife: 0.075,
    auto: true,
  },
};

export const WEAPON_ORDER: PlayerWeaponId[] = ['rifle', 'shotgun', 'smg'];

export interface BotHitboxTarget {
  id: string;
  x: number;
  y: number; // ground-level feet Y
  z: number;
  bodyRadius: number;
  bodyHeight: number;
  headCenterY: number;
  headRadius: number;
  alive: boolean;
}

export type HitKind = 'none' | 'world' | 'ground' | 'bot_body' | 'bot_head';

export interface UnifiedRayHit {
  hit: boolean;
  kind: HitKind;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  botId: string | null;
  colliderId: string | null;
}

const _tmpRight = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _pelletDir = new THREE.Vector3();
const _glbRay = new THREE.Raycaster();
const _glbNormMat = new THREE.Matrix3();
const _glbWorldNorm = new THREE.Vector3();

/**
 * Intersección analítica rayo vs OBB rotado solo en eje Y (edificios, muros, barreras y cajas).
 * Devuelve distancia `t` y normal en espacio mundo.
 */
function intersectRayOBB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: WorldOBBCollider,
  maxDist: number
): { t: number; nx: number; ny: number; nz: number } | null {
  // Transformar origen y dirección al espacio local del OBB
  const rx = ox - c.cx;
  const rz = oz - c.cz;
  const lox = rx * c.cos - rz * c.sin;
  const loz = rx * c.sin + rz * c.cos;
  const ldx = dx * c.cos - dz * c.sin;
  const ldz = dx * c.sin + dz * c.cos;

  let tMin = 0.0;
  let tMax = maxDist;
  let hitAxis = -1; // 0=X, 1=Y, 2=Z
  let hitSign = 1;

  // Slab X
  if (Math.abs(ldx) < 1e-8) {
    if (lox < -c.halfX || lox > c.halfX) return null;
  } else {
    const inv = 1 / ldx;
    let t1 = (-c.halfX - lox) * inv;
    let t2 = (c.halfX - lox) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 0;
      hitSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Slab Y
  if (Math.abs(dy) < 1e-8) {
    if (oy < c.minY || oy > c.maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (c.minY - oy) * inv;
    let t2 = (c.maxY - oy) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 1;
      hitSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Slab Z
  if (Math.abs(ldz) < 1e-8) {
    if (loz < -c.halfZ || loz > c.halfZ) return null;
  } else {
    const inv = 1 / ldz;
    let t1 = (-c.halfZ - loz) * inv;
    let t2 = (c.halfZ - loz) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 2;
      hitSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Si el origen está dentro del volumen, ignoramos hitAxis = -1 a menos que sea necesario
  if (tMin <= 0.001 || tMin > maxDist) return null;

  let lnx = 0;
  let ny = 0;
  let lnz = 0;
  if (hitAxis === 0) lnx = hitSign;
  else if (hitAxis === 1) ny = hitSign;
  else if (hitAxis === 2) lnz = hitSign;

  // Normal local -> mundo
  const nx = lnx * c.cos + lnz * c.sin;
  const nz = -lnx * c.sin + lnz * c.cos;
  return { t: tMin, nx, ny, nz };
}

/**
 * Intersección rayo vs cuña curva de rampa (coincide con extrusión de RAMPS en WorldBuilder).
 */
function intersectRayRamps(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number
): { t: number; nx: number; ny: number; nz: number; id: string } | null {
  let best: { t: number; nx: number; ny: number; nz: number; id: string } | null = null;
  let bestT: number = maxDist;

  for (const r of RAMPS) {
    const cos = Math.cos(-r.rotY);
    const sin = Math.sin(-r.rotY);
    const rx = ox - r.x;
    const rz = oz - r.z;
    const lox = rx * cos - rz * sin;
    const loz = rx * sin + rz * cos;
    const ldx = dx * cos - dz * sin;
    const ldz = dx * sin + dz * cos;
    const hw = r.w * 0.5 + 0.14;
    const hl = r.l * 0.5 + 0.12;

    // Primero AABB envolvente de la rampa para descarte ultrarrápido
    let tMin = 0;
    let tMax: number = bestT;

    const slabCheck = (o: number, d: number, lo: number, hi: number): boolean => {
      if (Math.abs(d) < 1e-8) return o >= lo && o <= hi;
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      return tMin <= tMax;
    };

    if (!slabCheck(lox, ldx, -hw, hw)) continue;
    if (!slabCheck(oy, dy, 0, r.h + 0.18)) continue;
    if (!slabCheck(loz, ldz, -hl, hl)) continue;
    if (tMax < 0.01) continue;

    // Marcha fina dentro del tramo de la rampa contra el perfil cuadrático real
    const startT = Math.max(0.01, tMin);
    const steps = 16;
    const span = tMax - startT;
    const stepT = span / steps;
    let prevT = startT;
    for (let i = 0; i <= steps; i++) {
      const t = startT + stepT * i;
      const py = oy + dy * t;
      const pz = loz + ldz * t;
      const u = THREE.MathUtils.clamp((pz + r.l * 0.5) / r.l, 0, 1);
      const surfH = r.h * (0.25 * u + 0.75 * u * u) + 0.14;
      if (py <= surfH) {
        // Bisección simple para mayor precisión en el punto exacto de impacto
        let a = prevT;
        let b = t;
        for (let k = 0; k < 4; k++) {
          const m = (a + b) * 0.5;
          const my = oy + dy * m;
          const mz = loz + ldz * m;
          const mu = THREE.MathUtils.clamp((mz + r.l * 0.5) / r.l, 0, 1);
          const mh = r.h * (0.25 * mu + 0.75 * mu * mu) + 0.14;
          if (my <= mh) b = m;
          else a = m;
        }
        const hitT = b;
        const hz = loz + ldz * hitT;
        const hu = THREE.MathUtils.clamp((hz + r.l * 0.5) / r.l, 0, 1);
        const slope = (r.h * (0.25 + 1.5 * hu)) / r.l;
        // Normal de la pendiente o pared trasera/lateral
        let lnx = 0;
        let ny = 1;
        let lnz = -slope;
        const hx = lox + ldx * hitT;
        if (Math.abs(hx) >= hw - 0.18 && oy + dy * hitT < surfH - 0.08) {
          lnx = Math.sign(hx);
          ny = 0;
          lnz = 0;
        } else if (hz >= hl - 0.18 && oy + dy * hitT < surfH - 0.08) {
          lnx = 0;
          ny = 0;
          lnz = 1;
        } else {
          const len = Math.hypot(lnx, ny, lnz) || 1;
          ny /= len;
          lnz /= len;
        }
        const nx = lnx * cos + lnz * sin;
        const nz = -lnx * sin + lnz * cos;
        best = { t: hitT, nx, ny, nz, id: r.id };
        bestT = hitT;
        break;
      }
      prevT = t;
    }
  }

  return best;
}

/**
 * Intersección rayo vs esfera (cabeza del bot).
 */
function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number
): number | null {
  const vx = ox - cx;
  const vy = oy - cy;
  const vz = oz - cz;
  const b = vx * dx + vy * dy + vz * dz;
  const c = vx * vx + vy * vy + vz * vz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t > 0.01 && t < maxDist) return t;
  return null;
}

/**
 * Intersección rayo vs cilindro vertical acotado (cuerpo del bot).
 */
function intersectRayCylinderY(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  minY: number,
  maxY: number,
  cz: number,
  radius: number,
  maxDist: number
): { t: number; nx: number; ny: number; nz: number } | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  let bestT = maxDist;
  let bestNx = 0;
  let bestNy = 0;
  let bestNz = 0;
  let found = false;

  if (a > 1e-8) {
    const b = rx * dx + rz * dz;
    const c = rx * rx + rz * rz - radius * radius;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      const t1 = (-b - s) / a;
      if (t1 > 0.01 && t1 < bestT) {
        const py = oy + dy * t1;
        if (py >= minY && py <= maxY) {
          bestT = t1;
          bestNx = (rx + dx * t1) / radius;
          bestNy = 0;
          bestNz = (rz + dz * t1) / radius;
          found = true;
        }
      }
    }
  }

  // Tapa superior
  if (Math.abs(dy) > 1e-6) {
    const tCap = (maxY - oy) / dy;
    if (tCap > 0.01 && tCap < bestT) {
      const px = rx + dx * tCap;
      const pz = rz + dz * tCap;
      if (px * px + pz * pz <= radius * radius) {
        bestT = tCap;
        bestNx = 0;
        bestNy = 1;
        bestNz = 0;
        found = true;
      }
    }
  }

  return found ? { t: bestT, nx: bestNx, ny: bestNy, nz: bestNz } : null;
}

/**
 * Raycast unificado contra WORLD_COLLIDERS + RAMPS + suelo + hitboxes de bots.
 * Siempre retorna el primer impacto más cercano válido.
 */
export function raycastUnified(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  bots: readonly BotHitboxTarget[] = [],
  includeWorld = true
): UnifiedRayHit {
  let bestT = maxDist;
  let kind: HitKind = 'none';
  let nx = 0;
  let ny = 1;
  let nz = 0;
  let botId: string | null = null;
  let colliderId: string | null = null;

  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = dir.x;
  const dy = dir.y;
  const dz = dir.z;

  if (includeWorld) {
    // 1. Edificios, muros perimetrales, barreras Jersey y cajas de cobertura
    for (const c of WORLD_COLLIDERS) {
      const h = intersectRayOBB(ox, oy, oz, dx, dy, dz, c, bestT);
      if (h && h.t < bestT) {
        bestT = h.t;
        kind = 'world';
        nx = h.nx;
        ny = h.ny;
        nz = h.nz;
        botId = null;
        colliderId = c.id;
      }
    }

    // 2. Rampas curvas
    const rh = intersectRayRamps(ox, oy, oz, dx, dy, dz, bestT);
    if (rh && rh.t < bestT) {
      bestT = rh.t;
      kind = 'world';
      nx = rh.nx;
      ny = rh.ny;
      nz = rh.nz;
      botId = null;
      colliderId = rh.id;
    }

    // 2.5 Mallas reales de mapa `.glb` importado (balas y gancho se detienen/anclan en cada triángulo)
    if (GLB_COLLISION_MESHES.length > 0) {
      _glbRay.set(origin, dir);
      _glbRay.near = 0.05;
      _glbRay.far = bestT;
      const glbHits = _glbRay.intersectObjects(GLB_COLLISION_MESHES, false);
      if (glbHits.length > 0) {
        const gh = glbHits[0];
        if (gh.distance < bestT) {
          bestT = gh.distance;
          kind = 'world';
          if (gh.face) {
            _glbNormMat.getNormalMatrix(gh.object.matrixWorld);
            _glbWorldNorm.copy(gh.face.normal).applyMatrix3(_glbNormMat).normalize();
            nx = _glbWorldNorm.x;
            ny = _glbWorldNorm.y;
            nz = _glbWorldNorm.z;
          } else {
            nx = -dx;
            ny = -dy;
            nz = -dz;
          }
          botId = null;
          colliderId = gh.object.name || 'glb_mesh';
        }
      }
    }

    // 3. Suelo plano (y = 0)
    if (dy < -0.0005) {
      const tg = -oy / dy;
      if (tg > 0.01 && tg < bestT) {
        bestT = tg;
        kind = 'ground';
        nx = 0;
        ny = 1;
        nz = 0;
        botId = null;
        colliderId = 'ground';
      }
    }
  }

  // 4. Bots (cabeza primero para prioridad de headshot, luego torso)
  for (const bot of bots) {
    if (!bot.alive) continue;
    const th = intersectRaySphere(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      bot.x,
      bot.y + bot.headCenterY,
      bot.z,
      bot.headRadius,
      bestT
    );
    if (th !== null && th < bestT) {
      bestT = th;
      kind = 'bot_head';
      const px = ox + dx * th;
      const py = oy + dy * th;
      const pz = oz + dz * th;
      const l = Math.hypot(px - bot.x, py - (bot.y + bot.headCenterY), pz - bot.z) || 1;
      nx = (px - bot.x) / l;
      ny = (py - (bot.y + bot.headCenterY)) / l;
      nz = (pz - bot.z) / l;
      botId = bot.id;
      colliderId = null;
    }

    const tb = intersectRayCylinderY(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      bot.x,
      bot.y + 0.06,
      bot.y + bot.bodyHeight,
      bot.z,
      bot.bodyRadius,
      bestT
    );
    if (tb && tb.t < bestT) {
      bestT = tb.t;
      kind = 'bot_body';
      nx = tb.nx;
      ny = tb.ny;
      nz = tb.nz;
      botId = bot.id;
      colliderId = null;
    }
  }

  return {
    hit: kind !== 'none',
    kind,
    distance: bestT,
    point: new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT),
    normal: new THREE.Vector3(nx, ny, nz),
    botId,
    colliderId,
  };
}

/**
 * Comprueba si hay línea de visión despejada entre dos puntos (para IA de bots y cámara TPS).
 */
export function hasClearLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
  const dir = new THREE.Vector3().subVectors(to, from);
  const dist = dir.length();
  if (dist < 0.05) return true;
  dir.divideScalar(dist);
  const res = raycastUnified(from, dir, dist - 0.12, [], true);
  return !res.hit;
}

/**
 * Calcula daño aplicando caída por distancia y multiplicador de headshot.
 */
export function computeDamageAtDistance(spec: WeaponDef, dist: number, isHeadshot: boolean): number {
  let dmg = spec.damageNear;
  if (dist > spec.falloffStart) {
    const t = THREE.MathUtils.clamp(
      (dist - spec.falloffStart) / Math.max(0.1, spec.falloffEnd - spec.falloffStart),
      0,
      1
    );
    dmg = THREE.MathUtils.lerp(spec.damageNear, spec.damageFar, t);
  }
  if (isHeadshot) dmg *= spec.headshotMult;
  return Math.round(dmg);
}

/**
 * Resuelve el rayo central + dispersión de perdigones respetando paredes frente a cámara y boca del arma.
 * Evita disparar "desde atrás" de una pared si el jugador está pegado a ella.
 */
export function fireWeaponRaycasts(
  spec: WeaponDef,
  camPos: THREE.Vector3,
  camForward: THREE.Vector3,
  muzzlePos: THREE.Vector3,
  adsBlend: number,
  bots: readonly BotHitboxTarget[]
): UnifiedRayHit[] {
  const camToMuzzle = new THREE.Vector3().subVectors(muzzlePos, camPos);
  const camToMuzzleDist = Math.max(0.3, camToMuzzle.dot(camForward));

  // Paso 1: determinar hacia qué punto real apunta la mira desde cámara
  const camHit = raycastUnified(camPos, camForward, spec.maxRange + camToMuzzleDist, bots, true);

  let aimPoint: THREE.Vector3;
  // Si el primer impacto desde cámara queda DETRÁS de la boca del arma, la cámara está atrás de un muro:
  // ignoramos ese muro trasero y apuntamos recto desde la boca del arma hacia adelante.
  if (camHit.hit && camHit.distance < camToMuzzleDist - 0.12) {
    aimPoint = new THREE.Vector3().copy(muzzlePos).addScaledVector(camForward, spec.maxRange);
  } else {
    aimPoint = camHit.hit
      ? camHit.point
      : new THREE.Vector3().copy(camPos).addScaledVector(camForward, spec.maxRange);
  }

  // Base ortogonal para dispersión cónica controlada (ideal para abanico de escopeta)
  const baseDir = new THREE.Vector3().subVectors(aimPoint, muzzlePos);
  if (baseDir.lengthSq() < 0.04) {
    baseDir.copy(camForward);
  } else {
    baseDir.normalize();
  }
  // Evitar que el arma dispare hacia atrás si un objetivo quedó demasiado cerca del pecho
  if (baseDir.dot(camForward) < 0.25) {
    baseDir.copy(camForward);
  }

  _tmpRight.crossVectors(baseDir, _worldUp);
  if (_tmpRight.lengthSq() < 0.001) _tmpRight.set(1, 0, 0);
  else _tmpRight.normalize();
  _tmpUp.crossVectors(_tmpRight, baseDir).normalize();

  const spread = THREE.MathUtils.lerp(spec.spreadHip, spec.spreadAds, adsBlend);
  const hits: UnifiedRayHit[] = [];

  for (let i = 0; i < spec.pellets; i++) {
    _pelletDir.copy(baseDir);
    if (spec.pellets > 1) {
      // Distribución en abanico con anillo interno/externo + jitter para patrón realista y legible
      if (i === 0) {
        // Perdigón central casi exacto
        _pelletDir.addScaledVector(_tmpRight, (Math.random() - 0.5) * spread * 0.18);
        _pelletDir.addScaledVector(_tmpUp, (Math.random() - 0.5) * spread * 0.18);
      } else {
        const angle = ((i - 1) / (spec.pellets - 1)) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const radius = spread * (0.42 + Math.random() * 0.58);
        _pelletDir.addScaledVector(_tmpRight, Math.cos(angle) * radius);
        _pelletDir.addScaledVector(_tmpUp, Math.sin(angle) * radius * 0.85);
      }
    } else {
      const r = Math.sqrt(Math.random()) * spread;
      const a = Math.random() * Math.PI * 2;
      _pelletDir.addScaledVector(_tmpRight, Math.cos(a) * r);
      _pelletDir.addScaledVector(_tmpUp, Math.sin(a) * r);
    }
    _pelletDir.normalize();

    // Paso 2: raycast físico real desde la BOCA DEL ARMA contra paredes/cajas/rampas/bots
    const pelletHit = raycastUnified(muzzlePos, _pelletDir, spec.maxRange, bots, true);
    hits.push(pelletHit);
  }

  return hits;
}

/**
 * Pool ligero de marcas de bala sobre paredes, cajas, rampas y suelo (1 solo draw call).
 */
const MAX_IMPACT_MARKS = 64;
const _markDummy = new THREE.Object3D();
const _markQuat = new THREE.Quaternion();
const _markZ = new THREE.Vector3(0, 0, 1);

export class ImpactDecalPool {
  public readonly mesh: THREE.InstancedMesh;
  private cursor = 0;

  constructor() {
    const geo = new THREE.CircleGeometry(0.11, 8);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x161920,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_IMPACT_MARKS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_IMPACT_MARKS; i++) {
      _markDummy.position.set(0, -100, 0);
      _markDummy.scale.setScalar(0.0001);
      _markDummy.updateMatrix();
      this.mesh.setMatrixAt(i, _markDummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  stamp(point: THREE.Vector3, normal: THREE.Vector3, scale = 1.0) {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_IMPACT_MARKS;
    _markQuat.setFromUnitVectors(_markZ, normal);
    _markDummy.position.copy(point).addScaledVector(normal, 0.025);
    _markDummy.quaternion.copy(_markQuat);
    _markDummy.rotateZ(Math.random() * Math.PI * 2);
    _markDummy.scale.setScalar(scale * (0.8 + Math.random() * 0.45));
    _markDummy.updateMatrix();
    this.mesh.setMatrixAt(idx, _markDummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (let i = 0; i < MAX_IMPACT_MARKS; i++) {
      _markDummy.position.set(0, -100, 0);
      _markDummy.scale.setScalar(0.0001);
      _markDummy.updateMatrix();
      this.mesh.setMatrixAt(i, _markDummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
