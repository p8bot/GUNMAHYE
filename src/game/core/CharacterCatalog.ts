/**
 * characterCatalog.ts
 * Catálogo de personajes integrados y caché ligero en memoria de sus buffers `.glb`
 * para cambiar al instante y sincronizar por LAN/P2P usando solo `characterId` (0 KB por red).
 */

import type { CharacterId } from '../../shared/protocol';
import { parseChibiGltfBuffer, type LoadedChibiGltf } from './chibiGltfLoader';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  tag: string;
  url: string | null;
  targetHeight: number;
  facingOffsetYaw: number;
  preserveOriginalMaterial: boolean;
  accentHex: string;
}

export const CHARACTER_ORDER: CharacterId[] = ['ninja', 'ghost', 'roze'];

export const CHARACTER_CATALOG: Record<CharacterId, CharacterDef> = {
  ninja: {
    id: 'ninja',
    name: 'Ninja Chibi',
    tag: 'Clásico',
    url: null,
    targetHeight: 1.88,
    facingOffsetYaw: 0,
    preserveOriginalMaterial: false,
    accentHex: '#f07c24',
  },
  ghost: {
    id: 'ghost',
    name: 'Ghost',
    tag: 'Táctico',
    url: '/models/ghost_codm.glb',
    targetHeight: 1.92,
    facingOffsetYaw: 0,
    preserveOriginalMaterial: true,
    accentHex: '#94a3b8',
  },
  roze: {
    id: 'roze',
    name: 'Roze',
    tag: 'Sigilo',
    url: '/models/personaje.glb',
    targetHeight: 1.9,
    facingOffsetYaw: -Math.PI / 2,
    preserveOriginalMaterial: true,
    accentHex: '#38bdf8',
  },
};

export const VALID_CHARACTER_IDS: ReadonlySet<string> = new Set(CHARACTER_ORDER);

const bufferCache = new Map<CharacterId, Promise<ArrayBuffer>>();

function fetchCharacterBuffer(def: CharacterDef): Promise<ArrayBuffer> {
  if (!def.url) {
    return Promise.reject(new Error(`El personaje ${def.id} es procedural y no usa .glb.`));
  }
  let cached = bufferCache.get(def.id);
  if (!cached) {
    cached = fetch(def.url).then((res) => {
      if (!res.ok) {
        throw new Error(`No se pudo cargar ${def.name} (${res.status}).`);
      }
      return res.arrayBuffer();
    });
    cached.catch(() => {
      bufferCache.delete(def.id);
    });
    bufferCache.set(def.id, cached);
  }
  return cached;
}

/**
 * Crea una instancia independiente del personaje `.glb` integrado (usando el buffer cacheado).
 * Retorna `null` si el personaje es `'ninja'` (usa el rig procedural nativo).
 */
export async function loadBuiltinCharacterInstance(id: CharacterId): Promise<LoadedChibiGltf | null> {
  const def = CHARACTER_CATALOG[id];
  if (!def || !def.url) return null;
  const buffer = await fetchCharacterBuffer(def);
  return parseChibiGltfBuffer(buffer, `${def.name}.glb`, undefined, `builtin_${def.id}`, {
    preserveOriginalMaterial: def.preserveOriginalMaterial,
    targetHeight: def.targetHeight,
    facingOffsetYaw: def.facingOffsetYaw,
  });
}
