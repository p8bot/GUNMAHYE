/**
 * characterAnimController.ts
 * Controlador unificado de animaciones compartido por:
 *   - Jugador local
 *   - Bots de práctica (IA)
 *   - Jugadores remotos (LAN / P2P)
 *
 * Recibe siempre el mismo contrato (`CharacterAnimInput`) y aplica las transiciones
 * suavizadas (`lerp`/`slerp`) mediante `AnimStateMachine` + `AnimRig` para que todos
 * los personajes compartan exactamente las mismas poses y estados.
 */

import * as THREE from 'three';
import type { AnimPose, AnimRig } from './animRig';
import type { AnimStateMachine } from './animStateMachine';
import type { LocomotionIntentState, MovementSnapshot } from './movementController';
import type { PlayerWeaponId } from './weaponSystem';

export interface CharacterAnimInput {
  // Posición y cinemática del personaje
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  moveSpeed: number;
  strafeX: number;   // -1 izquierda .. +1 derecha respecto a aimYaw
  forwardZ: number;  // -1 atrás .. +1 adelante respecto a aimYaw

  // Orientación
  moveYaw: number;
  aimYaw: number;
  aimPitch: number;

  // Flags unificados de estado
  isGrounded: boolean;
  isSliding: boolean;
  isMantling: boolean;
  isGrappling: boolean;
  grappleTargetWorld?: THREE.Vector3 | null;
  grappleElapsed?: number;
  isAiming: boolean;
  isReloading: boolean;
  weaponId: PlayerWeaponId;

  // Datos opcionales para máxima fidelidad (jugador local o paquetes sincronizados)
  stateOverride?: LocomotionIntentState;
  onRamp?: boolean;
  slideProgress?: number;
  slideSideSign?: number;
  slideCooldownRatio?: number;
  mantleProgress?: number;
  landingImpact?: number;
  anticipationRatio?: number;
  strideCycle?: number;
  adsBlend?: number;
  recoilImpulse?: number;
  hitImpulse?: number;
  hitFlash?: number;
}

/**
 * Calcula los componentes normalizados (strafeX, forwardZ) respecto al ángulo de cámara `aimYaw`.
 * Mismo sistema de ejes (+sin, +cos) que MovementController y PlaygroundEngine.
 */
export function computeLocalMoveAxes(
  vx: number,
  vz: number,
  aimYaw: number,
  refSpeed = 13.5
): { strafeX: number; forwardZ: number } {
  const fwdX = Math.sin(aimYaw);
  const fwdZ = Math.cos(aimYaw);
  const rightX = -Math.cos(aimYaw);
  const rightZ = Math.sin(aimYaw);
  const inv = 1 / Math.max(1, refSpeed);
  return {
    strafeX: THREE.MathUtils.clamp((vx * rightX + vz * rightZ) * inv, -1, 1),
    forwardZ: THREE.MathUtils.clamp((vx * fwdX + vz * fwdZ) * inv, -1, 1),
  };
}

/**
 * Resuelve el estado base de locomoción unificado para cualquier personaje (jugador, bot o remoto).
 */
export function resolveCharacterState(input: CharacterAnimInput): LocomotionIntentState {
  if (input.stateOverride) {
    return input.stateOverride;
  }
  if (input.isMantling) return 'mantle';
  if ((input.anticipationRatio ?? 0) > 0.01) return 'jump_anticipation';
  if (!input.isGrounded) return input.vy > 0.45 ? 'jump' : 'fall';
  if (input.isSliding) return 'slide';
  if ((input.landingImpact ?? 0) > 0.05) return 'land';
  if (input.moveSpeed > 8.4) return 'sprint';
  if (input.moveSpeed > 0.35) return 'walk';
  return 'idle';
}

/**
 * Aplica el estado unificado de animación al rig y actualiza posición de la raíz.
 * Retorna la pose final aplicada por `AnimStateMachine`.
 */
export function applyCharacterAnimState(
  dt: number,
  rig: AnimRig,
  animSM: AnimStateMachine,
  input: CharacterAnimInput
): AnimPose {
  const resolvedState = resolveCharacterState(input);
  const moveSnap: MovementSnapshot = {
    x: input.x,
    y: input.y,
    z: input.z,
    vx: input.vx,
    vy: input.vy,
    vz: input.vz,
    speed: Math.hypot(input.vx, input.vy, input.vz),
    horizSpeed: input.moveSpeed,
    groundY: input.y,
    grounded: input.isGrounded,
    onRamp: Boolean(input.onRamp),
    moveYaw: input.moveYaw,
    aimYaw: input.aimYaw,
    aimPitch: input.aimPitch,
    localMoveX: THREE.MathUtils.clamp(input.strafeX, -1, 1),
    localMoveZ: THREE.MathUtils.clamp(input.forwardZ, -1, 1),
    state: resolvedState,
    slideActive: input.isSliding || resolvedState === 'slide',
    slideProgress: input.slideProgress ?? 0,
    slideSideSign: input.slideSideSign ?? 1,
    slideCooldownRatio: input.slideCooldownRatio ?? 0,
    justStartedSlide: false,
    justJumped: false,
    justLanded: false,
    justStartedMantle: false,
    mantleActive: input.isMantling || resolvedState === 'mantle',
    mantleProgress: input.mantleProgress ?? 0,
    landingImpact: input.landingImpact ?? 0,
    anticipationRatio: input.anticipationRatio ?? 0,
    strideCycle: input.strideCycle ?? 0,
    isSlideJumpBoosted: false,
  };

  const adsTarget = input.adsBlend !== undefined ? input.adsBlend : input.isAiming ? 1 : 0;
  rig.setWeaponStyle(input.weaponId);

  const pose = animSM.update(dt, moveSnap, {
    adsBlend: adsTarget,
    recoilImpulse: input.recoilImpulse ?? 0,
    hitImpulse: input.hitImpulse ?? 0,
    hitFlash: input.hitFlash ?? 0,
    grappleActive: input.isGrappling,
    grappleTargetWorld: input.grappleTargetWorld ?? null,
    grappleElapsed: input.grappleElapsed ?? 0,
    isReloading: input.isReloading,
  });

  rig.root.position.set(input.x, input.y, input.z);
  rig.applyPose(pose, dt);
  return pose;
}
