/**
 * ak47CandyWeapon.ts
 * Cargador y controlador visual del rifle **AK-47 - Candy Cottage** (`/models/ak47_candy_cottage.glb`)
 * para reemplazar la skin del slot `smg` tanto en tercera persona (jugador, bots, enemigos LAN/P2P)
 * como en la vista ADS de primera persona.
 *
 * Medidas reales verificadas de `codm_ak47_-_candy_cottageak47.glb` en espacio mundo Y-up:
 *   - Eje largo: X = -1.761 (punta del cañón Object_28) hasta +1.503 (culata Object_26) => 3.264 u.
 *   - Cargador: bajo el receptor (Y = -0.773 .. 0.08).
 *   - Empuñadura: X = +0.19 .. +0.58.
 *   - Rotamos Y = +PI/2 para que el cañón (-X) apunte exactamente hacia +Z en animRig.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface Ak47CandyInstance {
  group: THREE.Group;
  muzzleLocalPos: THREE.Vector3;
  update: (dt: number) => void;
  triggerShotFlash: () => void;
  dispose: () => void;
}

const AK47_URL = '/models/ak47_candy_cottage.glb';
const TARGET_LENGTH = 0.96;

let cachedAk47Promise: Promise<THREE.Group> | null = null;

export function loadAk47CandyTemplate(): Promise<THREE.Group> {
  if (cachedAk47Promise) return cachedAk47Promise;
  cachedAk47Promise = new Promise<THREE.Group>((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      AK47_URL,
      (gltf) => {
        const wrapper = new THREE.Group();
        wrapper.name = 'ak47_candy_normalized';

        const model = gltf.scene;
        // Rotar -X (cañón/punta) hacia +Z (dirección de disparo del arma en animRig)
        model.rotation.y = Math.PI * 0.5;
        wrapper.add(model);
        wrapper.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(wrapper);
        const size = box.getSize(new THREE.Vector3());
        const scale = TARGET_LENGTH / Math.max(0.01, size.z);
        model.scale.multiplyScalar(scale);
        wrapper.updateMatrixWorld(true);

        // Re-centrar para que la empuñadura/receptor descanse en la mano derecha (0,0,0)
        // (~34% culata atrás, ~66% cañón hacia el frente +Z)
        const b2 = new THREE.Box3().setFromObject(wrapper);
        const c2 = b2.getCenter(new THREE.Vector3());
        model.position.x -= c2.x;
        model.position.y -= c2.y - 0.045;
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
            if (std.emissiveMap) {
              std.emissiveMap.colorSpace = THREE.SRGBColorSpace;
              std.emissiveIntensity = 0.72;
            }
            // Reparar alphaMode BLEND exportado por Sketchfab en piezas sólidas (evita glitches de orden)
            if (std.transparent) {
              std.depthWrite = true;
              std.alphaTest = std.emissiveMap ? 0.18 : 0.42;
              if (!std.emissiveMap) {
                std.transparent = false;
              }
            }
            std.side = THREE.DoubleSide;
          }
        });

        resolve(wrapper);
      },
      undefined,
      (err) => reject(err instanceof Error ? err : new Error('No se pudo cargar ak47_candy_cottage.glb'))
    );
  });
  return cachedAk47Promise;
}

export function createAk47CandyInstance(template: THREE.Group, enableGlow = true): Ak47CandyInstance {
  const group = template.clone(true);

  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const muzzleLocalPos = new THREE.Vector3(0, (box.min.y + box.max.y) * 0.5 + 0.052, box.max.z + 0.025);

  let muzzleGlow: THREE.Mesh | null = null;
  if (enableGlow) {
    muzzleGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.044, 8, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    muzzleGlow.position.copy(muzzleLocalPos).add(new THREE.Vector3(0, 0, -0.04));
    group.add(muzzleGlow);
  }

  let flashBoost = 0;

  return {
    group,
    muzzleLocalPos,
    triggerShotFlash() {
      flashBoost = 1.0;
    },
    update(dt: number) {
      if (flashBoost > 0) {
        flashBoost = Math.max(0, flashBoost - dt * 8.5);
        if (muzzleGlow) {
          const gm = muzzleGlow.material as THREE.MeshBasicMaterial;
          gm.opacity = Math.min(0.92, flashBoost * 0.85);
          muzzleGlow.scale.setScalar(0.75 + flashBoost * 0.95);
        }
      }
    },
    dispose() {
      if (muzzleGlow) {
        muzzleGlow.geometry.dispose();
        (muzzleGlow.material as THREE.Material).dispose();
      }
    },
  };
}
