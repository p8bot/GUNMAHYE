/**
 * animStateMachine.ts
 * Máquina de estados de animación con mezcla ponderada (`lerp` / `slerp`) y
 * capa aditiva de `hit` / `recoil` que nunca corta la locomoción base.
 *
 * Estados principales:
 *   idle | walk | sprint | slide | jump_anticipation | jump | fall | land
 * Capas aditivas:
 *   recoil (hombros/codos/arma) + hit (sacudida breve torso/cabeza + flash)
 */

import * as THREE from 'three';
import type { AnimPose } from './animRig';
import type { LocomotionIntentState, MovementSnapshot } from './movementController';

// Helpers pre-asignados (zero-GC por frame)
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _qTarget = new THREE.Quaternion();

function qFromEuler(out: THREE.Quaternion, x: number, y: number, z: number): THREE.Quaternion {
  _e.set(x, y, z);
  return out.setFromEuler(_e);
}

function wrapAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export interface AnimOverlayInput {
  adsBlend: number;
  recoilImpulse: number; // 0..1 decaimiento suave
  hitImpulse: number;    // 0..1 decaimiento suave
  hitFlash: number;      // 0..1
  grappleActive?: boolean;
  grappleTargetWorld?: THREE.Vector3 | null;
  grappleElapsed?: number;
  isReloading?: boolean;
}

export class AnimStateMachine {
  private elapsed = 0;
  private reloadBlend = 0;

  // Pesos normalizados para mezcla suave entre estados
  private weights: Record<LocomotionIntentState, number> = {
    idle: 1,
    walk: 0,
    sprint: 0,
    slide: 0,
    jump_anticipation: 0,
    jump: 0,
    fall: 0,
    land: 0,
    mantle: 0,
  };

  // Pose actual suavizada (salida persistente)
  private pose: AnimPose = {
    moveYaw: Math.PI,
    upperBodyYawOffset: 0,
    aimPitch: 0,
    pelvisY: 0.76,
    pelvisShiftX: 0,
    pelvisTiltZ: 0,
    pelvisRollX: 0,
    leftHipQ: new THREE.Quaternion(),
    rightHipQ: new THREE.Quaternion(),
    leftKneeX: 0,
    rightKneeX: 0,
    leftAnkleX: 0,
    rightAnkleX: 0,
    spineX: 0,
    spineZ: 0,
    chestBreath: 0,
    headX: 0,
    headZ: 0,
    leftShoulderQ: new THREE.Quaternion(),
    rightShoulderQ: new THREE.Quaternion(),
    leftElbowX: -0.6,
    rightElbowX: -0.6,
    weaponKickZ: 0,
    weaponKickPitch: 0,
    adsBlend: 0,
    speed: 0,
    grounded: true,
    hitFlash: 0,
    tailFlutter: 0,
    grappleTargetWorld: null,
    grappleElapsed: 0,
  };

  private targetLeftHipQ = new THREE.Quaternion();
  private targetRightHipQ = new THREE.Quaternion();
  private targetLeftShQ = new THREE.Quaternion();
  private targetRightShQ = new THREE.Quaternion();

  public update(dt: number, move: MovementSnapshot, overlay: AnimOverlayInput): AnimPose {
    this.elapsed += dt;

    // 1. Mezcla de pesos (blend times ajustados para sensación reactiva)
    const blendSpeeds: Record<LocomotionIntentState, number> = {
      idle: 9,
      walk: 11,
      sprint: 11,
      slide: 17,
      jump_anticipation: 24,
      jump: 14,
      fall: 10,
      land: 20,
      mantle: 22,
    };
    const keys = Object.keys(this.weights) as LocomotionIntentState[];
    let sum = 0;
    for (const k of keys) {
      const target = move.state === k ? 1 : 0;
      this.weights[k] = THREE.MathUtils.damp(this.weights[k], target, blendSpeeds[k], dt);
      sum += this.weights[k];
    }
    if (sum > 0.0001) {
      for (const k of keys) this.weights[k] /= sum;
    }

    // 2. Calcular pose combinada a partir de los pesos activos
    const breath = Math.sin(this.elapsed * 2.55);
    const weightShift = Math.sin(this.elapsed * 1.35) * 0.025;
    const stride = move.strideCycle;
    const sinS = Math.sin(stride);
    const cosS = Math.cos(stride);
    const absCos = Math.abs(cosS);

    // Cruce y balanceo atlético de pasos durante strafe lateral (compartido por jugador y bots)
    const strafeMag = Math.abs(move.localMoveX);
    const strafeBoost = 1 + strafeMag * 0.45;
    const strafeAngle = THREE.MathUtils.clamp(move.localMoveX * 0.34, -0.36, 0.36);

    // Mezcla suave del gesto de recarga (no corta locomoción ni slide)
    this.reloadBlend = THREE.MathUtils.damp(this.reloadBlend, overlay.isReloading ? 1 : 0, 12, dt);

    // Pesos abreviados
    const wIdle = this.weights.idle;
    const wWalk = this.weights.walk;
    const wSprint = this.weights.sprint;
    const wSlide = this.weights.slide;
    const wAnt = this.weights.jump_anticipation;
    const wJump = this.weights.jump;
    const wFall = this.weights.fall;
    const wLand = this.weights.land;
    const wMantle = this.weights.mantle;
    const mantleT = move.mantleProgress;
    const mantleDrive = Math.sin(mantleT * Math.PI);

    // Intensidad de zancada según walk vs sprint
    const strideAmp = wWalk * 0.56 + wSprint * 0.94;
    const kneeAmp = wWalk * 0.72 + wSprint * 1.24;

    // ---- Cadera y torso ----
    const landCompression = move.landingImpact * 0.24;
    const targetPelvisY =
      wIdle * (0.76 + breath * 0.008) +
      wWalk * (0.76 + absCos * 0.045) +
      wSprint * (0.77 + absCos * 0.075) +
      wSlide * 0.36 +
      wAnt * 0.58 +
      wJump * 0.8 +
      wFall * 0.78 +
      wLand * (0.74 - landCompression) +
      wMantle * (0.64 + mantleDrive * 0.14);

    const targetPelvisShiftX = wIdle * weightShift + wWalk * (sinS * 0.02) + wSprint * (sinS * 0.032);
    const targetPelvisTiltZ =
      wIdle * (weightShift * 0.7) +
      wSlide * (move.slideSideSign * 0.14) +
      (wWalk + wSprint) * (-strafeAngle * 0.35);
    const targetPelvisRollX = wSlide * -0.18 + wAnt * 0.1 + wLand * (landCompression * 0.5) + wMantle * 0.22;

    // Inclinación del torso hacia adelante según velocidad, hacia atrás en slide, inclinada en mantle
    const targetSpineX =
      wIdle * (0.04 + breath * 0.015) +
      wWalk * 0.14 +
      wSprint * 0.3 +
      wSlide * -0.66 +
      wAnt * 0.24 +
      wJump * 0.14 +
      wFall * -0.05 +
      wLand * (0.28 * move.landingImpact + 0.12) +
      wMantle * (0.58 - mantleT * 0.25);

    const targetSpineZ =
      (wWalk + wSprint) * (-move.localMoveX * 0.14 * strafeBoost) +
      wSlide * (move.slideSideSign * 0.18);

    // ---- Piernas (cadera, rodilla, tobillo) ----
    const lHipX =
      wIdle * 0.02 +
      (wWalk + wSprint) * (sinS * strideAmp) +
      wSlide * 0.58 +         // pierna trasera recogida bajo el cuerpo
      wAnt * -0.48 +
      wJump * -0.62 +
      wFall * -0.28 +
      wLand * (-0.52 * move.landingImpact - 0.18) +
      wMantle * (-1.15 + mantleT * 0.65);

    const rHipX =
      wIdle * -0.02 +
      (wWalk + wSprint) * (-sinS * strideAmp) +
      wSlide * -1.32 +        // pierna delantera extendida hacia adelante en slide
      wAnt * -0.48 +
      wJump * -0.26 +
      wFall * -0.42 +
      wLand * (-0.52 * move.landingImpact - 0.18) +
      wMantle * (-0.42 - mantleT * 0.25);

    const lHipZ = wIdle * 0.04 + (wWalk + wSprint) * (strafeAngle * 0.55) + wSlide * 0.14;
    const rHipZ = wIdle * -0.04 + (wWalk + wSprint) * (strafeAngle * 0.55) + wSlide * -0.08;

    const lKneeX =
      wIdle * 0.08 +
      (wWalk + wSprint) * Math.max(0.08, Math.sin(stride + 0.72) * kneeAmp) +
      wSlide * 1.32 +         // rodilla trasera fuertemente doblada
      wAnt * 0.92 +
      wJump * 1.12 +
      wFall * 0.56 +
      wLand * (1.02 * move.landingImpact + 0.34) +
      wMantle * (1.42 - mantleT * 0.75);

    const rKneeX =
      wIdle * 0.08 +
      (wWalk + wSprint) * Math.max(0.08, Math.sin(stride + Math.PI + 0.72) * kneeAmp) +
      wSlide * 0.14 +         // rodilla delantera casi recta
      wAnt * 0.92 +
      wJump * 0.68 +
      wFall * 0.76 +
      wLand * (1.02 * move.landingImpact + 0.34) +
      wMantle * (0.95 - mantleT * 0.45);

    const lAnkleX =
      wIdle * -0.05 +
      (wWalk + wSprint) * (-Math.sin(stride + 0.35) * 0.25) +
      wSlide * 0.45 +
      wJump * 0.38 +
      wFall * 0.22 +
      wLand * (-0.28 * move.landingImpact);

    const rAnkleX =
      wIdle * -0.05 +
      (wWalk + wSprint) * (-Math.sin(stride + Math.PI + 0.35) * 0.25) +
      wSlide * -0.35 +
      wJump * 0.32 +
      wFall * 0.2 +
      wLand * (-0.28 * move.landingImpact);

    // ---- Brazos y hombros (balanceo opuesto + postura táctica / ADS + recoil + gancho + mantle) ----
    const armSwing = (wWalk * 0.22 + wSprint * 0.42) * sinS;
    const adsLift = overlay.adsBlend;
    const grappleLift = overlay.grappleActive ? 1 : 0;

    // Brazo izquierdo: apunta adelante durante gancho, apoya borde durante mantle, sostiene arma en ADS
    let lShX =
      THREE.MathUtils.lerp(
        wIdle * -0.18 + (wWalk + wSprint) * (-armSwing - 0.18) + wSlide * -0.58 + wJump * -0.82 + wFall * -0.45,
        -1.26,
        adsLift * 0.85
      ) -
      overlay.recoilImpulse * 0.18;
    let lShY = THREE.MathUtils.lerp(0.18 + wSlide * 0.28, 0.56, adsLift);
    let lShZ = THREE.MathUtils.lerp(0.16 + wJump * 0.36 + wSlide * 0.32, 0.12, adsLift);
    let lElbX = THREE.MathUtils.lerp(-0.42 + wSlide * -0.25, -0.78, adsLift) - overlay.recoilImpulse * 0.16;

    if (grappleLift > 0) {
      lShX = THREE.MathUtils.lerp(lShX, -1.65 - move.aimPitch * 0.6, 0.92);
      lShY = THREE.MathUtils.lerp(lShY, 0.08, 0.9);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.05, 0.9);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.14, 0.9);
    }
    if (wMantle > 0.02) {
      lShX = THREE.MathUtils.lerp(lShX, -1.95 + mantleT * 1.15, wMantle);
      lShY = THREE.MathUtils.lerp(lShY, 0.12, wMantle);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.22, wMantle);
      lElbX = THREE.MathUtils.lerp(lElbX, -0.42 - mantleDrive * 0.55, wMantle);
    }

    // Brazo derecho: apoya el borde durante mantle; fuera de él siempre mantiene el arma lista
    let rShX =
      THREE.MathUtils.lerp(
        wIdle * -0.88 + (wWalk + wSprint) * (-0.98 + armSwing * 0.26) + wSlide * -0.92 + wJump * -1.04,
        -1.36,
        adsLift
      ) -
      move.aimPitch * 0.72 -
      overlay.recoilImpulse * 0.26;
    const rShY = THREE.MathUtils.lerp(-0.08, -0.02, adsLift);
    const rShZ = THREE.MathUtils.lerp(-0.1, -0.04, adsLift);
    let rElbX = THREE.MathUtils.lerp(-0.46, -0.24, adsLift) - overlay.recoilImpulse * 0.22;
    if (wMantle > 0.02) {
      rShX = THREE.MathUtils.lerp(rShX, -1.85 + mantleT * 1.05, wMantle);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.48 - mantleDrive * 0.45, wMantle);
    }

    // Capa de recarga unificada (mano libre baja/entra al cargador con cadencia rítmica)
    if (this.reloadBlend > 0.01 && wMantle < 0.2 && grappleLift === 0) {
      const rBob = Math.sin(this.elapsed * 14.0) * 0.12;
      lShX = THREE.MathUtils.lerp(lShX, -1.18 + rBob, this.reloadBlend * 0.92);
      lShY = THREE.MathUtils.lerp(lShY, 0.72, this.reloadBlend * 0.92);
      lShZ = THREE.MathUtils.lerp(lShZ, 0.28, this.reloadBlend * 0.9);
      lElbX = THREE.MathUtils.lerp(lElbX, -1.08 + rBob * 0.8, this.reloadBlend * 0.92);
      rShX = THREE.MathUtils.lerp(rShX, -0.82 + rBob * 0.35, this.reloadBlend * 0.65);
      rElbX = THREE.MathUtils.lerp(rElbX, -0.68, this.reloadBlend * 0.65);
    }

    // Capa aditiva de impacto (`hit`): breve latigazo del torso/cabeza sin frenar piernas
    const hitTiltX = -overlay.hitImpulse * 0.34;
    const hitTiltZ = Math.sin(this.elapsed * 32) * overlay.hitImpulse * 0.14;

    // 3. Mezclar suavemente pose actual con objetivos (`lerp` / `slerp`)
    const slerpT = 1 - Math.exp(-15 * dt);
    const lerpLambda = 15;

    this.pose.moveYaw = move.moveYaw;
    const desiredUpperOffset = wrapAngleDiff(move.aimYaw, move.moveYaw);
    // Limitar torsión de columna para que se sienta natural en strafe extremo
    const clampedUpperOffset = THREE.MathUtils.clamp(desiredUpperOffset, -1.18, 1.18);
    this.pose.upperBodyYawOffset = THREE.MathUtils.damp(this.pose.upperBodyYawOffset, clampedUpperOffset, 15, dt);
    this.pose.aimPitch = THREE.MathUtils.damp(this.pose.aimPitch, move.aimPitch, 18, dt);

    this.pose.pelvisY = THREE.MathUtils.damp(this.pose.pelvisY, targetPelvisY, 16, dt);
    this.pose.pelvisShiftX = THREE.MathUtils.damp(this.pose.pelvisShiftX, targetPelvisShiftX, lerpLambda, dt);
    this.pose.pelvisTiltZ = THREE.MathUtils.damp(this.pose.pelvisTiltZ, targetPelvisTiltZ, lerpLambda, dt);
    this.pose.pelvisRollX = THREE.MathUtils.damp(this.pose.pelvisRollX, targetPelvisRollX, lerpLambda, dt);

    qFromEuler(this.targetLeftHipQ, lHipX, 0, lHipZ);
    qFromEuler(this.targetRightHipQ, rHipX, 0, rHipZ);
    this.pose.leftHipQ.slerp(this.targetLeftHipQ, slerpT);
    this.pose.rightHipQ.slerp(this.targetRightHipQ, slerpT);

    this.pose.leftKneeX = THREE.MathUtils.damp(this.pose.leftKneeX, lKneeX, 17, dt);
    this.pose.rightKneeX = THREE.MathUtils.damp(this.pose.rightKneeX, rKneeX, 17, dt);
    this.pose.leftAnkleX = THREE.MathUtils.damp(this.pose.leftAnkleX, lAnkleX, 15, dt);
    this.pose.rightAnkleX = THREE.MathUtils.damp(this.pose.rightAnkleX, rAnkleX, 15, dt);

    this.pose.spineX = THREE.MathUtils.damp(this.pose.spineX, targetSpineX + hitTiltX, 15, dt);
    this.pose.spineZ = THREE.MathUtils.damp(this.pose.spineZ, targetSpineZ + hitTiltZ, 15, dt);
    this.pose.chestBreath = breath;

    // Cabeza contrarresta parte del slide/sprint lean para seguir mirando al horizonte
    this.pose.headX = THREE.MathUtils.damp(this.pose.headX, -(targetSpineX * 0.55) + hitTiltX * 0.6, 15, dt);
    this.pose.headZ = THREE.MathUtils.damp(this.pose.headZ, -(targetSpineZ * 0.45), 14, dt);

    qFromEuler(this.targetLeftShQ, lShX, lShY, lShZ);
    qFromEuler(this.targetRightShQ, rShX, rShY, rShZ);
    this.pose.leftShoulderQ.slerp(_qTarget.copy(this.targetLeftShQ), slerpT);
    this.pose.rightShoulderQ.slerp(_qTarget.copy(this.targetRightShQ), slerpT);

    this.pose.leftElbowX = THREE.MathUtils.damp(this.pose.leftElbowX, lElbX, 18, dt);
    this.pose.rightElbowX = THREE.MathUtils.damp(this.pose.rightElbowX, rElbX, 20, dt);
    this.pose.weaponKickZ = THREE.MathUtils.damp(this.pose.weaponKickZ, overlay.recoilImpulse, 24, dt);
    this.pose.weaponKickPitch = THREE.MathUtils.damp(this.pose.weaponKickPitch, overlay.recoilImpulse, 22, dt);
    this.pose.adsBlend = overlay.adsBlend;
    this.pose.speed = move.horizSpeed;
    this.pose.grounded = move.grounded;
    this.pose.hitFlash = overlay.hitFlash;
    this.pose.tailFlutter = Math.min(0.75, move.horizSpeed * 0.042) + Math.sin(this.elapsed * 9.0) * (0.06 + move.horizSpeed * 0.008);
    this.pose.grappleTargetWorld = overlay.grappleActive && overlay.grappleTargetWorld ? overlay.grappleTargetWorld : null;
    this.pose.grappleElapsed = overlay.grappleElapsed ?? 0;

    return this.pose;
  }
}
