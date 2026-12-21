/**
 * krmBlazeWeapon.ts
 * Cargador y controlador visual del arma **Glorious Blaze KRM** (`/models/glorious_blaze_krm.glb`)
 * para reemplazar la skin de la escopeta.
 *
 * Medidas reales verificadas de `glorious_blaze_krm.glb` en espacio mundo Y-up:
 *   - Eje largo: X = -4.438 (culata) hasta +9.286 (punta del cañón) => 13.723 unidades
 *   - Alto: Y = -2.496 hasta +3.038, Ancho: Z = -1.188 hasta +1.188
 *   - Rotamos Y = -PI/2 para que el cañón (+X) apunte exactamente hacia +Z en animRig.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface KrmBlazeInstance {
  group: THREE.Group;
  muzzleLocalPos: THREE.Vector3;
  update: (dt: number) => void;
  triggerBlazeFlash: () => void;
  dispose: () => void;
}

const KRM_URL = '/models/glorious_blaze_krm.glb';
const TARGET_LENGTH = 1.02;

let cachedKrmPromise: Promise<THREE.Group> | null = null;

export function loadKrmBlazeTemplate(): Promise<THREE.Group> {
  if (cachedKrmPromise) return cachedKrmPromise;
  cachedKrmPromise = new Promise<THREE.Group>((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      KRM_URL,
      (gltf) => {
        const wrapper = new THREE.Group();
        wrapper.name = 'krm_blaze_normalized';

        const model = gltf.scene;
        // Rotar +X (cañón) hacia +Z (dirección de disparo del arma)
        model.rotation.y = -Math.PI * 0.5;
        wrapper.add(model);
        wrapper.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(wrapper);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const scale = TARGET_LENGTH / Math.max(0.01, size.z);
        model.scale.multiplyScalar(scale);
        wrapper.updateMatrixWorld(true);

        // Re-centrar para que la empuñadura/receptor descanse justo en la mano derecha (0,0,0)
        // y el cañón sobresalga con fuerza hacia +Z
        const b2 = new THREE.Box3().setFromObject(wrapper);
        const c2 = b2.getCenter(new THREE.Vector3());
        model.position.x -= c2.x;
        model.position.y -= c2.y - 0.04;
        // Colocar ~32% atrás de la mano (culata) y ~68% hacia el frente (cañón)
        model.position.z -= b2.min.z + (b2.max.z - b2.min.z) * 0.34;
        void center;

        wrapper.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (!m) continue;
            const std = m as THREE.MeshStandardMaterial;
            if (std.map) {
              std.map.colorSpace = THREE.SRGBColorSpace;
            }
            std.side = THREE.DoubleSide;
          }
        });

        resolve(wrapper);
      },
      undefined,
      (err) => reject(err instanceof Error ? err : new Error('No se pudo cargar glorious_blaze_krm.glb'))
    );
  });
  return cachedKrmPromise;
}

export function createKrmBlazeInstance(template: THREE.Group): KrmBlazeInstance {
  const group = template.clone(true);
  const blazeMats: THREE.MeshStandardMaterial[] = [];

  // Clonar materiales de piezas ardientes/doradas para animar el brillo de lava
  group.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const nm = (mesh.name || '').toLowerCase();
    const isBlazePart =
      nm.includes('object_8') ||
      nm.includes('object_9') ||
      nm.includes('object_10') ||
      nm.includes('object_11') ||
      nm.includes('object_7');
    if (isBlazePart && !Array.isArray(mesh.material)) {
      const cloned = (mesh.material as THREE.MeshStandardMaterial).clone();
      cloned.emissive.setHex(0xff5a12);
      cloned.emissiveIntensity = 0.28;
      mesh.material = cloned;
      blazeMats.push(cloned);
    }
  });

  // Calcular punta exacta del cañón (+Z)
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const muzzleLocalPos = new THREE.Vector3(0, (box.min.y + box.max.y) * 0.5 + 0.04, box.max.z + 0.03);

  // Brillo cálido sutil de brasa cerca del cañón (muy ligero, sin sombras)
  const emberGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    new THREE.MeshBasicMaterial({
      color: 0xff8a2b,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  emberGlow.position.copy(muzzleLocalPos).add(new THREE.Vector3(0, 0.01, -0.14));
  group.add(emberGlow);

  let phase = Math.random() * 6;
  let flashBoost = 0;

  return {
    group,
    muzzleLocalPos,
    triggerBlazeFlash() {
      flashBoost = 1.0;
    },
    update(dt: number) {
      phase += dt * 4.5;
      flashBoost = Math.max(0, flashBoost - dt * 4.5);
      const pulse = 0.24 + Math.sin(phase) * 0.1 + flashBoost * 1.1;
      for (const m of blazeMats) {
        m.emissiveIntensity = pulse;
      }
      const gm = emberGlow.material as THREE.MeshBasicMaterial;
      gm.opacity = Math.min(0.95, 0.28 + Math.sin(phase * 1.3) * 0.12 + flashBoost * 0.55);
      const s = 0.85 + Math.sin(phase * 1.8) * 0.15 + flashBoost * 1.1;
      emberGlow.scale.setScalar(s);
    },
    dispose() {
      for (const m of blazeMats) m.dispose();
      emberGlow.geometry.dispose();
      (emberGlow.material as THREE.Material).dispose();
    },
  };
}
