/**
 * movementController.ts
 * Módulo desacoplado de física, velocidad, colisiones, ground-snap y buffers de entrada
 * para locomoción competitiva en tercera persona (exclusivamente a pie).
 */

import * as THREE from 'three';
import {
  ACTIVE_HALF_SIZE,
  checkLedgeGrab,
  resolveCircleWorldCollisions,
  sampleGroundHeight,
  type LedgeInfo,
} from '../world/MapLayout';

export type LocomotionIntentState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'slide'
  | 'jump_anticipation'
  | 'jump'
  | 'fall'
  | 'land'
  | 'mantle';

export interface MovementTuning {
  sprintSpeed: number;     // m/s
  walkSpeed: number;       // m/s
  slideImpulse: number;    // velocidad inicial del slide (m/s)
  slideDuration: number;   // segundos
  slideCooldown: number;   // segundos
  cameraSmoothing: number; // lambda de amortiguación
  baseFov: number;         // grados
}

export const DEFAULT_MOVEMENT_TUNING: MovementTuning = {
  sprintSpeed: 13.5,
  walkSpeed: 7.4,
  slideImpulse: 22.5,
  slideDuration: 0.62,
  slideCooldown: 0.42,
  cameraSmoothing: 13,
  baseFov: 64,
};

export interface MovementInput {
  moveX: number;       // -1 izquierda .. +1 derecha (relativo a cámara)
  moveY: number;       // -1 atrás .. +1 adelante (relativo a cámara)
  sprint: boolean;
  jumpPressed: boolean;
  slidePressed: boolean;
  slideHeld: boolean;
  aimYaw: number;      // dirección horizontal donde apunta la cámara
  aimPitch: number;    // ángulo vertical donde apunta la cámara
  grapplePulling?: boolean;
  grappleVx?: number;
  grappleVy?: number;
  grappleVz?: number;
}

export interface MovementSnapshot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  horizSpeed: number;
  groundY: number;
  grounded: boolean;
  onRamp: boolean;
  moveYaw: number;           // dirección real del tren inferior (vector de movimiento)
  aimYaw: number;            // dirección donde apunta el tren superior / cámara
  aimPitch: number;
  localMoveX: number;        // componente lateral normalizado (-1..1) respecto a aimYaw
  localMoveZ: number;        // componente frontal normalizado (-1..1) respecto a aimYaw
  state: LocomotionIntentState;
  slideActive: boolean;
  slideProgress: number;     // 0..1 dentro del slide actual
  slideSideSign: number;     // -1 / +1 para roll sutil de cámara
  slideCooldownRatio: number;
  justStartedSlide: boolean;
  justJumped: boolean;
  justLanded: boolean;
  justStartedMantle: boolean;
  mantleActive: boolean;
  mantleProgress: number;    // 0..1 progreso de escalado
  landingImpact: number;     // 0..1 proporcional a la velocidad vertical de impacto
  anticipationRatio: number; // 0..1 agache previo al despegar
  strideCycle: number;       // fase acumulada de zancada
  isSlideJumpBoosted: boolean;
}

const CAPSULE_RADIUS = 0.56;
const GRAVITY = 28.5;
const JUMP_SPEED = 11.8;
const ANTICIPATION_TIME = 0.055;
const JUMP_BUFFER_TIME = 0.14;
const SLIDE_BUFFER_TIME = 0.13;
const COYOTE_TIME = 0.12;
const LAND_ANIM_TIME = 0.19;

function wrapAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + wrapAngleDiff(target, current) * (1 - Math.exp(-lambda * dt));
}

export class MovementController {
  public x = 0;
  public y = 0;
  public z = 24;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public moveYaw = Math.PI;
  public grounded = true;

  private groundY = 0;
  private onRamp = false;
  private airPeakY = 0;
  private coyoteTimer = 0;

  // Input buffers para respuesta competitiva inmediata
  private jumpBufferTimer = 0;
  private slideBufferTimer = 0;

  // Anticipación y aterrizaje
  private anticipationTimer = 0;
  private pendingSlideJump = false;
  private landTimer = 0;
  private lastLandingImpact = 0;

  // Slide
  private slideTimer = 0;
  private slideCooldownTimer = 0;
  private slideDirX = 0;
  private slideDirZ = -1;
  private slideSideSign = 1;
  private slideJumpBoostActive = false;

  // Estado de escalado automático (mantle / climb)
  private mantleTimer = 0;
  private mantleDuration = 0.34;
  private mantleCooldown = 0;
  private mantleStartX = 0;
  private mantleStartY = 0;
  private mantleStartZ = 0;
  private mantleTargetX = 0;
  private mantleTargetY = 0;
  private mantleTargetZ = 0;
  private mantleWallYaw = Math.PI;

  // Fase continua de pisada
  private strideCycle = 0;

  public get isMantling(): boolean {
    return this.mantleTimer > 0;
  }

  public startMantle(ledge: LedgeInfo) {
    this.mantleTimer = this.mantleDuration;
    this.mantleCooldown = 0.45;
    this.mantleStartX = this.x;
    this.mantleStartY = this.y;
    this.mantleStartZ = this.z;
    this.mantleTargetX = ledge.targetX;
    this.mantleTargetY = ledge.targetY;
    this.mantleTargetZ = ledge.targetZ;
    // Mirar hacia la pared que se escala
    this.mantleWallYaw = Math.atan2(-ledge.normalX, -ledge.normalZ);
    this.moveYaw = this.mantleWallYaw;
    this.grounded = false;
    this.slideTimer = 0;
    this.anticipationTimer = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
  }

  public resetAt(x: number, y: number, z: number, yaw = Math.PI) {
    this.x = x;
    this.z = z;
    const g = sampleGroundHeight(this.x, this.z, y + 0.5);
    this.y = Math.max(y, g.height);
    this.groundY = this.y;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.moveYaw = yaw;
    this.grounded = true;
    this.airPeakY = this.y;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.slideBufferTimer = 0;
    this.anticipationTimer = 0;
    this.landTimer = 0;
    this.lastLandingImpact = 0;
    this.slideTimer = 0;
    this.slideCooldownTimer = 0;
    this.slideJumpBoostActive = false;
    this.pendingSlideJump = false;
    this.mantleTimer = 0;
    this.mantleCooldown = 0;
    this.strideCycle = 0;
  }

  public reset() {
    this.resetAt(0, 0, 24, Math.PI);
  }

  public step(dt: number, input: MovementInput, tuning: MovementTuning): MovementSnapshot {
    let justStartedSlide = false;
    let justJumped = false;
    let justLanded = false;
    let justStartedMantle = false;

    this.mantleCooldown = Math.max(0, this.mantleCooldown - dt);

    // 0. Si está escalando un borde (`mantle`), interpolar suavemente arriba y hacia adelante
    if (this.mantleTimer > 0) {
      this.mantleTimer = Math.max(0, this.mantleTimer - dt);
      const t = 1 - this.mantleTimer / this.mantleDuration;
      // Primero sube con rapidez para despejar la arista, luego avanza sobre el techo
      const easeY = 1 - Math.pow(1 - Math.min(1, t * 1.25), 2.4);
      const easeXZ = Math.pow(t, 1.45);
      this.x = THREE.MathUtils.lerp(this.mantleStartX, this.mantleTargetX, easeXZ);
      this.z = THREE.MathUtils.lerp(this.mantleStartZ, this.mantleTargetZ, easeXZ);
      this.y = THREE.MathUtils.lerp(this.mantleStartY, this.mantleTargetY, easeY);
      this.moveYaw = dampAngle(this.moveYaw, this.mantleWallYaw, 18, dt);

      const finished = this.mantleTimer <= 0;
      if (finished) {
        this.x = this.mantleTargetX;
        this.y = this.mantleTargetY;
        this.z = this.mantleTargetZ;
        this.groundY = this.mantleTargetY;
        this.grounded = true;
        this.vy = 0;
        // Pequeño impulso hacia adelante para salir listo para disparar o hacer slide
        const fwdX = Math.sin(this.mantleWallYaw);
        const fwdZ = Math.cos(this.mantleWallYaw);
        this.vx = fwdX * 3.4;
        this.vz = fwdZ * 3.4;
      }

      return {
        x: this.x,
        y: this.y,
        z: this.z,
        vx: this.vx,
        vy: this.vy,
        vz: this.vz,
        speed: finished ? 3.4 : 6.0,
        horizSpeed: finished ? 3.4 : 2.5,
        groundY: this.mantleTargetY,
        grounded: finished,
        onRamp: false,
        moveYaw: this.moveYaw,
        aimYaw: input.aimYaw,
        aimPitch: input.aimPitch,
        localMoveX: 0,
        localMoveZ: 0.4,
        state: finished ? 'land' : 'mantle',
        slideActive: false,
        slideProgress: 0,
        slideSideSign: this.slideSideSign,
        slideCooldownRatio: THREE.MathUtils.clamp(this.slideCooldownTimer / Math.max(0.1, tuning.slideCooldown), 0, 1),
        justStartedSlide: false,
        justJumped: false,
        justLanded: false,
        justStartedMantle: false,
        mantleActive: !finished,
        mantleProgress: t,
        landingImpact: 0.22,
        anticipationRatio: 0,
        strideCycle: this.strideCycle,
        isSlideJumpBoosted: false,
      };
    }

    // Decaimiento de timers y buffers
    this.slideCooldownTimer = Math.max(0, this.slideCooldownTimer - dt);
    this.landTimer = Math.max(0, this.landTimer - dt);
    this.jumpBufferTimer = input.jumpPressed ? JUMP_BUFFER_TIME : Math.max(0, this.jumpBufferTimer - dt);
    this.slideBufferTimer = input.slidePressed ? SLIDE_BUFFER_TIME : Math.max(0, this.slideBufferTimer - dt);
    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Normalizar entrada de movimiento 360°
    let inX = input.moveX;
    let inY = input.moveY;
    const inMag = Math.hypot(inX, inY);
    if (inMag > 1) {
      inX /= inMag;
      inY /= inMag;
    }

    // Base espacial relativa hacia donde apunta la cámara (aimYaw)
    const fwdX = Math.sin(input.aimYaw);
    const fwdZ = Math.cos(input.aimYaw);
    const rightX = -Math.cos(input.aimYaw);
    const rightZ = Math.sin(input.aimYaw);

    const wishX = fwdX * inY + rightX * inX;
    const wishZ = fwdZ * inY + rightZ * inX;
    const wishLen = Math.hypot(wishX, wishZ);
    const curHorizSpd = Math.hypot(this.vx, this.vz);

    // 1. Iniciar Slide (solo si corre/se mueve lo suficiente y no está en cooldown)
    const minSlideSpd = Math.max(3.6, tuning.walkSpeed * 0.55);
    if (
      this.slideBufferTimer > 0 &&
      this.grounded &&
      this.slideTimer <= 0 &&
      this.slideCooldownTimer <= 0 &&
      this.anticipationTimer <= 0 &&
      (curHorizSpd >= minSlideSpd || (input.sprint && wishLen > 0.2))
    ) {
      this.slideBufferTimer = 0;
      if (wishLen > 0.15) {
        this.slideDirX = wishX / wishLen;
        this.slideDirZ = wishZ / wishLen;
      } else if (curHorizSpd > 0.5) {
        this.slideDirX = this.vx / curHorizSpd;
        this.slideDirZ = this.vz / curHorizSpd;
      } else {
        this.slideDirX = fwdX;
        this.slideDirZ = fwdZ;
      }

      this.slideTimer = Math.max(0.2, tuning.slideDuration);
      this.slideCooldownTimer = Math.max(0.15, tuning.slideCooldown);
      // Roll sutil de cámara según componente lateral del slide
      const lateralDot = this.slideDirX * rightX + this.slideDirZ * rightZ;
      this.slideSideSign = Math.abs(lateralDot) > 0.2 ? Math.sign(lateralDot) : (Math.random() < 0.5 ? -1 : 1);

      const startSpeed = Math.max(tuning.slideImpulse, curHorizSpd * 1.18);
      this.vx = this.slideDirX * startSpeed;
      this.vz = this.slideDirZ * startSpeed;
      this.moveYaw = Math.atan2(this.slideDirX, this.slideDirZ);
      justStartedSlide = true;
    }

    // 2. Iniciar salto (con slide-jump cancel que conserva impulso horizontal)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && this.anticipationTimer <= 0) {
      this.jumpBufferTimer = 0;
      this.coyoteTimer = 0;
      if (this.slideTimer > 0) {
        // Slide-jump cancel: sale de inmediato con impulso conservado
        this.pendingSlideJump = true;
        this.slideTimer = 0;
        this.anticipationTimer = ANTICIPATION_TIME * 0.55;
      } else {
        this.pendingSlideJump = false;
        this.anticipationTimer = ANTICIPATION_TIME;
      }
    }

    // Ejecutar despegue tras anticipación mínima
    if (this.anticipationTimer > 0) {
      this.anticipationTimer -= dt;
      if (this.anticipationTimer <= 0) {
        this.anticipationTimer = 0;
        this.grounded = false;
        this.vy = this.pendingSlideJump ? JUMP_SPEED * 1.07 : JUMP_SPEED;
        if (this.pendingSlideJump) {
          // Conservar y premiar el impulso del slide-jump
          const spd = Math.hypot(this.vx, this.vz);
          const target = Math.max(spd * 1.06, tuning.sprintSpeed * 1.24);
          const dx = spd > 0.2 ? this.vx / spd : fwdX;
          const dz = spd > 0.2 ? this.vz / spd : fwdZ;
          this.vx = dx * target;
          this.vz = dz * target;
          this.slideJumpBoostActive = true;
        }
        this.pendingSlideJump = false;
        this.airPeakY = this.y;
        justJumped = true;
      }
    }

    // 3. Resolver velocidad horizontal según estado (o tirón de gancho)
    const grappling = Boolean(input.grapplePulling);
    if (grappling) {
      this.grounded = false;
      this.slideTimer = 0;
      this.anticipationTimer = 0;
      this.vx = THREE.MathUtils.damp(this.vx, input.grappleVx ?? 0, 14, dt);
      this.vy = THREE.MathUtils.damp(this.vy, input.grappleVy ?? 0, 14, dt);
      this.vz = THREE.MathUtils.damp(this.vz, input.grappleVz ?? 0, 14, dt);
    } else if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      const progress = 1 - this.slideTimer / Math.max(0.15, tuning.slideDuration);
      // Curva suave: conserva impulso al inicio y frena progresivamente hacia el final
      const easeOutDecay = 1.0 - Math.pow(progress, 1.55);
      const steerControl = inX * 0.16;
      const slideSpd = Math.max(
        tuning.walkSpeed * 0.65,
        tuning.slideImpulse * (0.28 + 0.72 * easeOutDecay)
      );
      this.vx = THREE.MathUtils.damp(this.vx, (this.slideDirX + rightX * steerControl) * slideSpd, 10, dt);
      this.vz = THREE.MathUtils.damp(this.vz, (this.slideDirZ + rightZ * steerControl) * slideSpd, 10, dt);
    } else if (this.grounded) {
      const targetMaxSpd = input.sprint ? tuning.sprintSpeed : tuning.walkSpeed;
      const targetVx = wishX * targetMaxSpd;
      const targetVz = wishZ * targetMaxSpd;
      const accelLambda = wishLen > 0.05 ? (input.sprint ? 12.5 : 14.5) : 15.0;
      this.vx = THREE.MathUtils.damp(this.vx, targetVx, accelLambda, dt);
      this.vz = THREE.MathUtils.damp(this.vz, targetVz, accelLambda, dt);
      this.slideJumpBoostActive = false;
    } else {
      // Control aéreo sutil preservando impulso de slide-jump o gancho
      const airMax = this.slideJumpBoostActive
        ? Math.max(tuning.sprintSpeed * 1.32, curHorizSpd)
        : input.sprint
          ? tuning.sprintSpeed * 1.05
          : tuning.walkSpeed * 1.1;
      const desiredVx = wishX * airMax;
      const desiredVz = wishZ * airMax;
      if (wishLen > 0.05) {
        this.vx = THREE.MathUtils.damp(this.vx, desiredVx, 2.8, dt);
        this.vz = THREE.MathUtils.damp(this.vz, desiredVz, 2.8, dt);
      } else {
        this.vx *= Math.exp(-0.45 * dt);
        this.vz *= Math.exp(-0.45 * dt);
      }
    }

    // 4. Integrar posición y resolver colisiones con edificios/bordes
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.resolveCollisions();

    // 5. Ground-snap / gravedad / aterrizaje proporcional a velocidad vertical (con techos y puentes)
    if (grappling) {
      this.y = Math.max(0, this.y + this.vy * dt);
      const gNow = sampleGroundHeight(this.x, this.z, this.y);
      this.groundY = gNow.height;
      this.onRamp = gNow.onRamp;
      if (this.y < gNow.height) {
        this.y = gNow.height;
        if (this.vy < 0) this.vy = 0;
      }
    } else {
      const gSample = sampleGroundHeight(this.x, this.z, this.y);
      this.groundY = gSample.height;
      this.onRamp = gSample.onRamp;
      const prevY = this.y;

      if (this.grounded) {
        if (this.groundY < prevY - 0.65) {
          this.grounded = false;
          this.airPeakY = prevY;
        } else {
          this.y = this.groundY;
          this.vy = 0;
        }
      } else {
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        if (this.y > this.airPeakY) this.airPeakY = this.y;

        // Detección automática de borde (`ledgeCheck`) mientras salta o cae frente a una arista
        if (this.mantleCooldown <= 0 && this.vy > -11.5) {
          const ledge = checkLedgeGrab(this.x, this.y, this.z, wishLen > 0.1 ? wishX : fwdX, wishLen > 0.1 ? wishZ : fwdZ, CAPSULE_RADIUS, 0.72);
          if (ledge) {
            this.startMantle(ledge);
            justStartedMantle = true;
          }
        }

        if (!this.isMantling && this.y <= this.groundY) {
          const fallSpeed = Math.abs(this.vy);
          const fallHeight = Math.max(0, this.airPeakY - this.groundY);
          const impact = THREE.MathUtils.clamp((fallSpeed * 0.85 + fallHeight * 1.45) / 18.5, 0.14, 1.0);
          this.y = this.groundY;
          this.vy = 0;
          this.grounded = true;
          this.landTimer = LAND_ANIM_TIME;
          this.lastLandingImpact = impact;
          this.slideJumpBoostActive = false;
          justLanded = true;
        }
      }
    }

    // 6. Vector de movimiento desacoplado del tren superior
    const horizSpeed = Math.hypot(this.vx, this.vz);
    if (this.slideTimer > 0) {
      const slideTargetYaw = Math.atan2(this.slideDirX, this.slideDirZ);
      this.moveYaw = dampAngle(this.moveYaw, slideTargetYaw, 18, dt);
    } else if (horizSpeed > 0.35) {
      const targetMoveYaw = Math.atan2(this.vx, this.vz);
      this.moveYaw = dampAngle(this.moveYaw, targetMoveYaw, 14, dt);
    } else {
      // En Idle alinea lentamente las piernas hacia la cámara si el giro supera ~45°
      const diff = wrapAngleDiff(input.aimYaw, this.moveYaw);
      if (Math.abs(diff) > 0.78) {
        this.moveYaw = dampAngle(this.moveYaw, input.aimYaw, 5.5, dt);
      }
    }

    // Componentes locales de movimiento respecto a la cámara (para strafe / cruce de pasos)
    const localMoveZ = (this.vx * fwdX + this.vz * fwdZ) / Math.max(1, tuning.sprintSpeed);
    const localMoveX = (this.vx * rightX + this.vz * rightZ) / Math.max(1, tuning.sprintSpeed);

    // Fase de zancada sincronizada a la velocidad real en suelo
    if (this.grounded && this.slideTimer <= 0 && horizSpeed > 0.25) {
      this.strideCycle += dt * (3.6 + horizSpeed * 0.78);
    }

    // Determinar estado de locomoción
    let state: LocomotionIntentState = 'idle';
    if (this.mantleTimer > 0) {
      state = 'mantle';
    } else if (this.anticipationTimer > 0) {
      state = 'jump_anticipation';
    } else if (!this.grounded) {
      state = this.vy > 0.4 ? 'jump' : 'fall';
    } else if (this.slideTimer > 0) {
      state = 'slide';
    } else if (this.landTimer > 0) {
      state = 'land';
    } else if (horizSpeed > tuning.walkSpeed + 1.2) {
      state = 'sprint';
    } else if (horizSpeed > 0.35) {
      state = 'walk';
    } else {
      state = 'idle';
    }

    return {
      x: this.x,
      y: this.y,
      z: this.z,
      vx: this.vx,
      vy: this.vy,
      vz: this.vz,
      speed: Math.hypot(this.vx, this.vy, this.vz),
      horizSpeed,
      groundY: this.groundY,
      grounded: this.grounded,
      onRamp: this.onRamp,
      moveYaw: this.moveYaw,
      aimYaw: input.aimYaw,
      aimPitch: input.aimPitch,
      localMoveX: THREE.MathUtils.clamp(localMoveX, -1, 1),
      localMoveZ: THREE.MathUtils.clamp(localMoveZ, -1, 1),
      state,
      slideActive: this.slideTimer > 0,
      slideProgress: this.slideTimer > 0 ? 1 - this.slideTimer / Math.max(0.15, tuning.slideDuration) : 0,
      slideSideSign: this.slideSideSign,
      slideCooldownRatio: THREE.MathUtils.clamp(this.slideCooldownTimer / Math.max(0.1, tuning.slideCooldown), 0, 1),
      justStartedSlide,
      justJumped,
      justLanded,
      justStartedMantle,
      mantleActive: this.mantleTimer > 0,
      mantleProgress: this.mantleTimer > 0 ? 1 - this.mantleTimer / this.mantleDuration : 0,
      landingImpact: this.lastLandingImpact,
      anticipationRatio: this.anticipationTimer > 0 ? 1 - this.anticipationTimer / ANTICIPATION_TIME : 0,
      strideCycle: this.strideCycle,
      isSlideJumpBoosted: this.slideJumpBoostActive,
    };
  }

  private resolveCollisions() {
    const res = resolveCircleWorldCollisions(this.x, this.y, this.z, this.vx, this.vz, CAPSULE_RADIUS);
    this.x = res.x;
    this.z = res.z;
    this.vx = res.vx;
    this.vz = res.vz;

    const lim = ACTIVE_HALF_SIZE - CAPSULE_RADIUS - 1.5;
    if (this.x > lim) {
      this.x = lim;
      if (this.vx > 0) this.vx = 0;
    } else if (this.x < -lim) {
      this.x = -lim;
      if (this.vx < 0) this.vx = 0;
    }
    if (this.z > lim) {
      this.z = lim;
      if (this.vz > 0) this.vz = 0;
    } else if (this.z < -lim) {
      this.z = -lim;
      if (this.vz < 0) this.vz = 0;
    }
  }
}
