/**
 * dlqZealotWeapon.ts
 * Cargador y controlador visual del rifle **DL Q33 - Zealot** (`/models/dl_q33_-_zealot.glb`)
 * para reemplazar la skin del Sniper tanto en el rig 3D (jugador, bots, enemigos) como en la
 * vista ADS de primera persona.
 *
 * Medidas reales verificadas de `dl_q33_-_zealot.glb` en espacio mundo Y-up (tras node 0 matrix):
 *   - Eje largo: X = -18.306 (freno de boca / punta del cañón) hasta +8.647 (culata) => 26.953 u.
 *   - Cargador: bajo el receptor (Y = -3.25 .. 0).
 *   - Mira óptica: sobre el receptor (Y = +1.16 .. +2.50), Material__34 es el lente oscuro brillante.
 *   - Rotamos Y = +PI/2 para que el cañón (-X) apunte exactamente hacia +Z.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface DlqZealotInstance {
  group: THREE.Group;
  muzzleLocalPos: THREE.Vector3;
  update: (dt: number) => void;
  triggerShotFlash: () => void;
  dispose: () => void;
}

const DLQ_URL = '/models/dl_q33_-_zealot.glb';
const DEFAULT_TARGET_LENGTH = 1.38;

let cachedDlqPromise: Promise<THREE.Group> | null = null;

export function loadDlqZealotTemplate(): Promise<THREE.Group> {
  if (cachedDlqPromise) return cachedDlqPromise;
  cachedDlqPromise = new Promise<THREE.Group>((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      DLQ_URL,
      (gltf) => {
        const wrapper = new THREE.Group();
        wrapper.name = 'dlq_zealot_normalized';

        const model = gltf.scene;
        // Rotar -X (cañón/punta) hacia +Z (dirección de disparo del arma)
        model.rotation.y = Math.PI * 0.5;
        wrapper.add(model);
        wrapper.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(wrapper);
        const size = box.getSize(new THREE.Vector3());
        const scale = DEFAULT_TARGET_LENGTH / Math.max(0.01, size.z);
        model.scale.multiplyScalar(scale);
        wrapper.updateMatrixWorld(true);

        // Re-centrar para que la empuñadura/receptor descanse en (0, 0, 0)
        // y el cañón largo sobresalga con fuerza hacia +Z
        const b2 = new THREE.Box3().setFromObject(wrapper);
        const c2 = b2.getCenter(new THREE.Vector3());
        model.position.x -= c2.x;
        model.position.y -= c2.y - 0.035;
        model.position.z -= b2.min.z + (b2.max.z - b2.min.z) * 0.34;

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
      (err) => reject(err instanceof Error ? err : new Error('No se pudo cargar dl_q33_-_zealot.glb'))
    );
  });
  return cachedDlqPromise;
}

export function createDlqZealotInstance(template: THREE.Group, enableGlow = true): DlqZealotInstance {
  const group = template.clone(true);
  const accentMats: THREE.MeshStandardMaterial[] = [];

  // Clonar materiales de piezas de acento/lente para pulso Zealot sutil al disparar
  group.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const nm = (mesh.name || '').toLowerCase();
    const matName = !Array.isArray(mesh.material) ? (mesh.material?.name || '').toLowerCase() : '';
    const isLens = matName.includes('material__34') || nm.includes('object_8');
    const isAccent = matName.includes('material__33') || nm.includes('object_7');
    if ((isLens || isAccent) && !Array.isArray(mesh.material)) {
      const cloned = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (isLens) {
        cloned.emissive.setHex(0x22d3ee);
        cloned.emissiveIntensity = 0.35;
        cloned.roughness = 0.08;
        cloned.metalness = 0.9;
      } else {
        cloned.emissive.setHex(0x0ea5e9);
        cloned.emissiveIntensity = 0.16;
      }
      mesh.material = cloned;
      accentMats.push(cloned);
    }
  });

  // Punta exacta del cañón (+Z)
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const muzzleLocalPos = new THREE.Vector3(0, (box.min.y + box.max.y) * 0.5 + 0.025, box.max.z + 0.03);

  // Brillo sutil en la punta del cañón al disparar (muy ligero, sin sombras)
  let muzzleGlow: THREE.Mesh | null = null;
  if (enableGlow) {
    muzzleGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    muzzleGlow.position.copy(muzzleLocalPos).add(new THREE.Vector3(0, 0, -0.05));
    group.add(muzzleGlow);
  }

  let phase = Math.random() * 6;
  let flashBoost = 0;

  return {
    group,
    muzzleLocalPos,
    triggerShotFlash() {
      flashBoost = 1.0;
    },
    update(dt: number) {
      phase += dt * 3.4;
      flashBoost = Math.max(0, flashBoost - dt * 5.2);
      const pulse = 0.18 + Math.sin(phase) * 0.08 + flashBoost * 1.1;
      for (const m of accentMats) {
        m.emissiveIntensity = pulse;
      }
      if (muzzleGlow) {
        const gm = muzzleGlow.material as THREE.MeshBasicMaterial;
        gm.opacity = Math.min(0.95, flashBoost * 0.85);
        muzzleGlow.scale.setScalar(0.75 + flashBoost * 1.15);
      }
    },
    dispose() {
      for (const m of accentMats) m.dispose();
      if (muzzleGlow) {
        muzzleGlow.geometry.dispose();
        (muzzleGlow.material as THREE.Material).dispose();
      }
    },
  };
}
