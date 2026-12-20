/**
 * ModelLoader.ts — External .glb / .gltf Asset Hook
 * =================================================
 * By default this prototype renders 100% procedural beveled Three.js geometry
 * so there are zero external network dependencies or 404 errors.
 *
 * WHERE TO PLUG IN EXTERNAL .glb / .gltf MODELS LATER:
 * ----------------------------------------------------
 * 1. Place your exported `.glb` files in `/public/models/` (e.g.
 *    `/public/models/vehicles/strider.glb`, `/public/models/props/palm.glb`,
 *    `/public/models/buildings/tower_a.glb`).
 * 2. Register their URLs in `EXTERNAL_MODEL_MANIFEST` below.
 * 3. Call `preloadExternalModels()` during `GameEngine` init (or lazy-load
 *    per vehicle chassis inside `VehicleFactory.createVehicleMesh()`).
 * 4. Ensure exported Blender/Maya models use:
 *    - +Z forward (or rotate 180° inside `normalizeModel`)
 *    - Pivot centered at bottom (`y = 0` flush on ground)
 *    - Real-world meter scale (cars ~4.4m long, ~2.0m wide)
 *    - Named wheel nodes (`Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`) if
 *      you want automatic steering & spin animation.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { VehicleChassisId } from '../../shared/protocol';

export interface ExternalModelManifest {
  vehicles: Partial<Record<VehicleChassisId, string>>;
  props: Partial<Record<'tree' | 'lamppost' | 'barrier' | 'crate', string>>;
  buildings: string[];
}

/**
 * Populate these paths with `/models/...glb` URLs when you are ready to swap
 * procedural meshes for custom artist-authored assets.
 */
export const EXTERNAL_MODEL_MANIFEST: ExternalModelManifest = {
  vehicles: {
    // strider: '/models/vehicles/strider_gt.glb',
    // viper: '/models/vehicles/viper_xr.glb',
    // bison: '/models/vehicles/bison_4x4.glb',
    // titan: '/models/vehicles/titan_rig.glb',
  },
  props: {
    // tree: '/models/props/palm_tree.glb',
    // lamppost: '/models/props/street_lamp.glb',
  },
  buildings: [
    // '/models/buildings/coastal_tower_a.glb',
  ],
};

const loader = new GLTFLoader();
const cache = new Map<string, THREE.Group>();

export async function loadGlbTemplate(url: string): Promise<THREE.Group | null> {
  if (!url) return null;
  const cached = cache.get(url);
  if (cached) return cached.clone(true);

  try {
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    cache.set(url, root);
    return root.clone(true);
  } catch (err) {
    console.warn(`[ModelLoader] Failed to load "${url}", using procedural fallback.`, err);
    return null;
  }
}

/**
 * Helper called by VehicleFactory if a custom .glb URL is configured for a chassis.
 * Returns null immediately when no external model is registered.
 */
export async function tryLoadVehicleChassisGlb(chassis: VehicleChassisId): Promise<THREE.Group | null> {
  const url = EXTERNAL_MODEL_MANIFEST.vehicles[chassis];
  if (!url) return null;
  return loadGlbTemplate(url);
}
