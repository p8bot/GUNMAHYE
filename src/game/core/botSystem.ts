/**
 * botSystem.ts
 * Sistema modular de bots de práctica en tiempo real (0 a 6 bots):
 * - Modos: 'static' (blanco fijo), 'strafe' (movimiento lateral), 'combat' (se mueve, cubre y dispara).
 * - Puntos de spawn verificados contra WORLD_COLLIDERS (nunca dentro de muros ni encima del jugador).
 * - Reutiliza createAnimRig + AnimStateMachine para animaciones articuladas coherentes.
 * - Barra de vida flotante ligera + overlay opcional de hitboxes (cuerpo + cabeza).
 */

import * as THREE from 'three';
import {
  ACTIVE_HALF_SIZE,
  ACTIVE_MAP,
  checkLedgeGrab,
  COVER_CRATES,
  isPointClearOfColliders,
  resolveCircleWorldCollisions,
  sampleGroundHeight,
} from '../world/MapLayout';
import { AuraTrailPool } from '../effects/auraTrail';
import { createAnimRig, type AnimRig, type AnimRigColors } from './animRig';
import { AnimStateMachine } from './animStateMachine';
import { applyCharacterAnimState, computeLocalMoveAxes } from './characterAnimController';
import { createDlqZealotInstance, type DlqZealotInstance } from './dlqZealotWeapon';
import { createKrmBlazeInstance, type KrmBlazeInstance } from './krmBlazeWeapon';
import { hasClearLineOfSight, raycastUnified, type BotHitboxTarget, type PlayerWeaponId } from './weaponSystem';

export type BotBehavior = 'static' | 'strafe' | 'combat';

export const MAX_PRACTICE_BOTS = 6;

export interface BotShotEvent {
  from: THREE.Vector3;
  to: THREE.Vector3;
  hitPlayer: boolean;
  damage: number;
}

const BOT_PALETTES: AnimRigColors[] = [
  { suit: '#7f1d1d', belt: '#fbbf24', skin: '#cf956f', blade: '#cbd5e1', hair: '#1e222a', mask: '#27272a', eye: '#f59e0b' },
  { suit: '#1e3a8a', belt: '#38bdf8', skin: '#e0a97d', blade: '#e2e8f0', hair: '#d4d4d8', mask: '#1e293b', eye: '#38bdf8' },
  { suit: '#065f46', belt: '#a3e635', skin: '#cf956f', blade: '#cbd5e1', hair: '#e5e7eb', mask: '#14532d', eye: '#10b981' },
  { suit: '#581c87', belt: '#f472b6', skin: '#b87a52', blade: '#e2e8f0', hair: '#27272a', mask: '#3b0764', eye: '#a855f7' },
  { suit: '#9a3412', belt: '#fde047', skin: '#ffe2cc', blade: '#cbd5e1', hair: '#fef08a', mask: '#292524', eye: '#ef4444' },
  { suit: '#334155', belt: '#ff6a1a', skin: '#e0a97d', blade: '#94a3b8', hair: '#c8c5bf', mask: '#111827', eye: '#2d96d6' },
];

// Los spawns específicos de cada mapa se leen en tiempo real desde `ACTIVE_MAP.botSpawns`.

const BOT_BODY_RADIUS = 0.52;
const BOT_BODY_HEIGHT = 1.04;
const BOT_HEAD_CENTER_Y = 1.42;
const BOT_HEAD_RADIUS = 0.48;
const BOT_MAX_HP = 100;
const BOT_RESPAWN_TIME = 2.1;

interface PracticeBotEntity {
  id: string;
  rig: AnimRig;
  animSM: AnimStateMachine;
  auraTrail: AuraTrailPool;
  dlqInst: DlqZealotInstance | null;
  krmInst: KrmBlazeInstance | null;
  prevSliding: boolean;
  prevGrounded: boolean;
  hpGroup: THREE.Group;
  hpFill: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;
  hitboxGroup: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  landTimer: number;
  landingImpact: number;
  slideTimer: number;
  slideCooldown: number;
  slideDirX: number;
  slideDirZ: number;
  mantleTimer: number;
  mantleStartX: number;
  mantleStartY: number;
  mantleStartZ: number;
  mantleTargetX: number;
  mantleTargetY: number;
  mantleTargetZ: number;
  mantleCooldown: number;
  weaponId: PlayerWeaponId;
  shotsInMag: number;
  reloadTimer: number;
  anchorX: number;
  anchorZ: number;
  moveYaw: number;
  aimYaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  hitFlash: number;
  hitImpulse: number;
  recoilImpulse: number;
  fireCooldown: number;
  strafePhase: number;
  strafeDir: number;
  coverTimer: number;
  coverTargetX: number;
  coverTargetZ: number;
  strideCycle: number;
  damageBurstTimer: number;
}

function wrapAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  return current + wrapAngleDiff(target, current) * (1 - Math.exp(-lambda * dt));
}

const _botEye = new THREE.Vector3();
const _playerChest = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _shotDir = new THREE.Vector3();

export class BotManager {
  private scene: THREE.Scene;
  private contactShadowTex: THREE.CanvasTexture;
  private bots: PracticeBotEntity[] = [];
  private behavior: BotBehavior = 'strafe';
  private showHitboxes = false;
  private nextId = 1;
  private dlqTemplate: THREE.Group | null = null;
  private krmTemplate: THREE.Group | null = null;

  // Geometrías/materiales compartidos para barras de vida y wireframes de hitbox
  private hpBgGeo = new THREE.PlaneGeometry(1.18, 0.14);
  private hpBgMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthTest: true,
  });
  private hpFillGeo = new THREE.PlaneGeometry(1.1, 0.085);
  private bodyBoxGeo = new THREE.CylinderGeometry(BOT_BODY_RADIUS, BOT_BODY_RADIUS, BOT_BODY_HEIGHT, 10, 1, false);
  private headBoxGeo = new THREE.SphereGeometry(BOT_HEAD_RADIUS, 10, 8);
  private bodyWireMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.65 });
  private headWireMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, wireframe: true, transparent: true, opacity: 0.85 });

  constructor(scene: THREE.Scene, contactShadowTex: THREE.CanvasTexture) {
    this.scene = scene;
    this.contactShadowTex = contactShadowTex;
    // Ajusta el pivote de la barra de vida a la izquierda para escalar limpiamente desde el borde izquierdo
    this.hpFillGeo.translate(0.55, 0, 0);
  }

  public get count(): number {
    return this.bots.length;
  }

  public get currentBehavior(): BotBehavior {
    return this.behavior;
  }

  public get hitboxesVisible(): boolean {
    return this.showHitboxes;
  }

  public getTargets(): BotHitboxTarget[] {
    return this.bots.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      z: b.z,
      bodyRadius: BOT_BODY_RADIUS,
      bodyHeight: BOT_BODY_HEIGHT,
      headCenterY: BOT_HEAD_CENTER_Y,
      headRadius: BOT_HEAD_RADIUS,
      alive: b.alive,
    }));
  }

  public setBehavior(behavior: BotBehavior) {
    this.behavior = behavior;
    for (const b of this.bots) {
      b.anchorX = b.x;
      b.anchorZ = b.z;
      b.coverTimer = 0;
    }
  }

  public setShowHitboxes(show: boolean) {
    this.showHitboxes = show;
    for (const b of this.bots) {
      b.hitboxGroup.visible = show && b.alive;
      b.hpGroup.visible = b.alive;
    }
  }

  public setCount(targetCount: number, playerX: number, playerZ: number) {
    const clamped = Math.max(0, Math.min(MAX_PRACTICE_BOTS, targetCount));
    while (this.bots.length < clamped) {
      this.spawnOne(playerX, playerZ);
    }
    while (this.bots.length > clamped) {
      const removed = this.bots.pop()!;
      this.destroyBotVisuals(removed);
    }
  }

  private destroyBotVisuals(removed: PracticeBotEntity) {
    removed.auraTrail.dispose();
    if (removed.dlqInst) {
      removed.rig.attachDlqZealot(null);
      removed.dlqInst.dispose();
    }
    if (removed.krmInst) {
      removed.rig.attachKrmBlaze(null);
      removed.krmInst.dispose();
    }
    this.scene.remove(removed.rig.root);
    this.scene.remove(removed.hpGroup);
    this.scene.remove(removed.hitboxGroup);
    removed.rig.dispose();
    removed.hpFillMat.dispose();
  }

  public setDlqTemplate(template: THREE.Group) {
    this.dlqTemplate = template;
    for (const b of this.bots) {
      if (b.weaponId === 'rifle' && !b.dlqInst) {
        b.dlqInst = createDlqZealotInstance(template, false);
        b.rig.attachDlqZealot(b.dlqInst);
      }
    }
  }

  public setKrmTemplate(template: THREE.Group) {
    this.krmTemplate = template;
    for (const b of this.bots) {
      if (b.weaponId === 'shotgun' && !b.krmInst) {
        b.krmInst = createKrmBlazeInstance(template);
        b.rig.attachKrmBlaze(b.krmInst);
      }
    }
  }

  public getRadarPositions(): Array<{ x: number; y: number; z: number }> {
    const out: Array<{ x: number; y: number; z: number }> = [];
    for (const b of this.bots) {
      if (b.alive) out.push({ x: b.x, y: b.y, z: b.z });
    }
    return out;
  }

  public healAll() {
    for (const b of this.bots) {
      b.hp = b.maxHp;
      if (!b.alive) {
        b.alive = true;
        b.respawnTimer = 0;
        b.rig.root.visible = true;
        b.hpGroup.visible = true;
        b.hitboxGroup.visible = this.showHitboxes;
      }
      b.hitFlash = 0;
      b.hitImpulse = 0;
      this.updateHpVisual(b);
    }
  }

  public resetAll(playerX: number, playerZ: number) {
    const saved = this.bots.length;
    this.setCount(0, playerX, playerZ);
    this.setCount(saved, playerX, playerZ);
  }

  public applyDamage(
    botId: string,
    amount: number
  ): { applied: boolean; killed: boolean; x: number; y: number; z: number } {
    const b = this.bots.find((it) => it.id === botId);
    if (!b || !b.alive) return { applied: false, killed: false, x: 0, y: 0, z: 0 };

    b.hp = Math.max(0, b.hp - amount);
    b.hitFlash = 1.0;
    b.hitImpulse = 0.9;
    b.damageBurstTimer = 0.25;
    this.updateHpVisual(b);

    if (b.hp <= 0) {
      b.alive = false;
      b.respawnTimer = BOT_RESPAWN_TIME;
      b.rig.root.visible = false;
      b.hpGroup.visible = false;
      b.hitboxGroup.visible = false;
      return { applied: true, killed: true, x: b.x, y: b.y + 1.05, z: b.z };
    }
    return { applied: true, killed: false, x: b.x, y: b.y + 1.05, z: b.z };
  }

  private pickClearSpawn(playerX: number, playerZ: number): { x: number; y: number; z: number } {
    // 1. Probar los puntos de spawn diseñados para el mapa activo (incluyen azoteas y pasarelas)
    const shuffled = [...ACTIVE_MAP.botSpawns].sort(() => Math.random() - 0.5);
    for (const [cx, cy, cz] of shuffled) {
      if (!isPointClearOfColliders(cx, cz, 1.0, cy + 0.1)) continue;
      if (Math.hypot(cx - playerX, cz - playerZ) < 7.0 && cy < 2.0) continue;
      const tooClose = this.bots.some((b) => Math.hypot(b.x - cx, b.z - cz) < 3.2 && Math.abs(b.y - cy) < 2.0);
      if (tooClose) continue;
      const g = sampleGroundHeight(cx, cz, cy + 0.8);
      return { x: cx, y: Math.max(cy, g.height), z: cz };
    }

    // 2. Fallback despejado alrededor del centro del mapa activo
    const fallbackMax = Math.min(20, ACTIVE_HALF_SIZE - 8);
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + Math.random() * 0.2;
      const rad = 8 + (i % 3) * (fallbackMax * 0.28);
      const rx = Math.cos(ang) * rad;
      const rz = Math.sin(ang) * rad;
      if (!isPointClearOfColliders(rx, rz, 1.1, 0)) continue;
      if (Math.hypot(rx - playerX, rz - playerZ) < 6.0) continue;
      const tooClose = this.bots.some((b) => Math.hypot(b.x - rx, b.z - rz) < 2.8);
      if (tooClose) continue;
      const g = sampleGroundHeight(rx, rz, 0.5);
      return { x: rx, y: g.height, z: rz };
    }

    const g = sampleGroundHeight(0, 0, 0.5);
    return { x: 0, y: g.height, z: 0 };
  }

  private spawnOne(playerX: number, playerZ: number) {
    const idx = this.bots.length;
    const palette = BOT_PALETTES[idx % BOT_PALETTES.length];
    const weaponId: PlayerWeaponId = idx % 3 === 1 ? 'smg' : idx % 3 === 2 ? 'shotgun' : 'rifle';
    const rig = createAnimRig(this.contactShadowTex, palette);
    rig.setWeaponStyle(weaponId);
    let dlqInst: DlqZealotInstance | null = null;
    let krmInst: KrmBlazeInstance | null = null;
    if (weaponId === 'rifle' && this.dlqTemplate) {
      dlqInst = createDlqZealotInstance(this.dlqTemplate, false);
      rig.attachDlqZealot(dlqInst);
    } else if (weaponId === 'shotgun' && this.krmTemplate) {
      krmInst = createKrmBlazeInstance(this.krmTemplate);
      rig.attachKrmBlaze(krmInst);
    }
    const auraTrail = new AuraTrailPool(this.scene, palette.belt);

    const pos = this.pickClearSpawn(playerX, playerZ);
    rig.root.position.set(pos.x, pos.y, pos.z);
    this.scene.add(rig.root);

    // Barra de vida flotante (siempre legible, 1 plano fondo + 1 plano relleno)
    const hpGroup = new THREE.Group();
    const hpBg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    const hpFillMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      depthTest: true,
    });
    const hpFill = new THREE.Mesh(this.hpFillGeo, hpFillMat);
    hpFill.position.set(-0.55, 0, 0.01);
    hpGroup.add(hpBg, hpFill);
    hpGroup.position.set(pos.x, pos.y + 2.38, pos.z);
    this.scene.add(hpGroup);

    // Hitbox wireframe opcional (cuerpo + cabeza)
    const hitboxGroup = new THREE.Group();
    const bodyWire = new THREE.Mesh(this.bodyBoxGeo, this.bodyWireMat);
    bodyWire.position.y = BOT_BODY_HEIGHT * 0.5 + 0.06;
    const headWire = new THREE.Mesh(this.headBoxGeo, this.headWireMat);
    headWire.position.y = BOT_HEAD_CENTER_Y;
    hitboxGroup.add(bodyWire, headWire);
    hitboxGroup.position.set(pos.x, pos.y, pos.z);
    hitboxGroup.visible = this.showHitboxes;
    this.scene.add(hitboxGroup);

    const bot: PracticeBotEntity = {
      id: `bot-${this.nextId++}`,
      rig,
      animSM: new AnimStateMachine(),
      auraTrail,
      dlqInst,
      krmInst,
      prevSliding: false,
      prevGrounded: true,
      hpGroup,
      hpFill,
      hpFillMat,
      hitboxGroup,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      landTimer: 0,
      landingImpact: 0,
      slideTimer: 0,
      slideCooldown: 1.5,
      slideDirX: 0,
      slideDirZ: -1,
      mantleTimer: 0,
      mantleStartX: pos.x,
      mantleStartY: pos.y,
      mantleStartZ: pos.z,
      mantleTargetX: pos.x,
      mantleTargetY: pos.y,
      mantleTargetZ: pos.z,
      mantleCooldown: 0,
      weaponId,
      shotsInMag: 0,
      reloadTimer: 0,
      anchorX: pos.x,
      anchorZ: pos.z,
      moveYaw: Math.atan2(playerX - pos.x, playerZ - pos.z),
      aimYaw: Math.atan2(playerX - pos.x, playerZ - pos.z),
      hp: BOT_MAX_HP,
      maxHp: BOT_MAX_HP,
      alive: true,
      respawnTimer: 0,
      hitFlash: 0,
      hitImpulse: 0,
      recoilImpulse: 0,
      fireCooldown: 0.9 + Math.random() * 1.1,
      strafePhase: Math.random() * Math.PI * 2,
      strafeDir: idx % 2 === 0 ? 1 : -1,
      coverTimer: 0,
      coverTargetX: pos.x,
      coverTargetZ: pos.z,
      strideCycle: Math.random() * Math.PI * 2,
      damageBurstTimer: 0,
    };

    this.bots.push(bot);
    this.updateHpVisual(bot);
  }

  private updateHpVisual(b: PracticeBotEntity) {
    const ratio = THREE.MathUtils.clamp(b.hp / b.maxHp, 0.001, 1);
    b.hpFill.scale.x = ratio;
    if (ratio > 0.55) b.hpFillMat.color.setHex(0x22c55e);
    else if (ratio > 0.28) b.hpFillMat.color.setHex(0xf59e0b);
    else b.hpFillMat.color.setHex(0xef4444);
  }

  public update(
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    cameraQuat: THREE.Quaternion,
    onBotShot: (ev: BotShotEvent) => void
  ) {
    for (const b of this.bots) {
      if (!b.alive) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          const sp = this.pickClearSpawn(playerX, playerZ);
          b.x = sp.x;
          b.y = sp.y;
          b.z = sp.z;
          b.anchorX = sp.x;
          b.anchorZ = sp.z;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          b.grounded = true;
          b.landTimer = 0;
          b.slideTimer = 0;
          b.mantleTimer = 0;
          b.reloadTimer = 0;
          b.shotsInMag = 0;
          b.hp = b.maxHp;
          b.alive = true;
          b.hitFlash = 0;
          b.hitImpulse = 0;
          b.fireCooldown = 1.0 + Math.random() * 0.9;
          b.rig.root.visible = true;
          b.hpGroup.visible = true;
          b.hitboxGroup.visible = this.showHitboxes;
          this.updateHpVisual(b);
        }
        continue;
      }

      b.slideCooldown = Math.max(0, b.slideCooldown - dt);
      b.mantleCooldown = Math.max(0, b.mantleCooldown - dt);
      b.landTimer = Math.max(0, b.landTimer - dt);
      if (b.reloadTimer > 0) {
        b.reloadTimer = Math.max(0, b.reloadTimer - dt);
        if (b.reloadTimer <= 0) b.shotsInMag = 0;
      }

      // 0. Si el bot está escalando un borde (`mantle`), interpola la subida igual que el jugador
      if (b.mantleTimer > 0) {
        b.mantleTimer = Math.max(0, b.mantleTimer - dt);
        const mt = 1 - b.mantleTimer / 0.36;
        const easeY = 1 - Math.pow(1 - Math.min(1, mt * 1.25), 2.4);
        const easeXZ = Math.pow(mt, 1.45);
        b.x = THREE.MathUtils.lerp(b.mantleStartX, b.mantleTargetX, easeXZ);
        b.z = THREE.MathUtils.lerp(b.mantleStartZ, b.mantleTargetZ, easeXZ);
        b.y = THREE.MathUtils.lerp(b.mantleStartY, b.mantleTargetY, easeY);
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.grounded = b.mantleTimer <= 0;

        b.hitFlash = THREE.MathUtils.damp(b.hitFlash, 0, 10, dt);
        b.hitImpulse = THREE.MathUtils.damp(b.hitImpulse, 0, 12, dt);
        b.recoilImpulse = THREE.MathUtils.damp(b.recoilImpulse, 0, 16, dt);

        applyCharacterAnimState(dt, b.rig, b.animSM, {
          x: b.x,
          y: b.y,
          z: b.z,
          vx: 0,
          vy: 0,
          vz: 0,
          moveSpeed: 2.4,
          strafeX: 0,
          forwardZ: 0.4,
          moveYaw: b.moveYaw,
          aimYaw: b.aimYaw,
          aimPitch: 0,
          isGrounded: false,
          isSliding: false,
          isMantling: true,
          isGrappling: false,
          isAiming: false,
          isReloading: false,
          weaponId: b.weaponId,
          mantleProgress: mt,
          strideCycle: b.strideCycle,
          hitImpulse: b.hitImpulse,
          hitFlash: b.hitFlash,
        });

        b.hpGroup.position.set(b.x, b.y + 2.38, b.z);
        b.hpGroup.quaternion.copy(cameraQuat);
        b.hitboxGroup.position.set(b.x, b.y, b.z);
        b.hitboxGroup.visible = this.showHitboxes;
        continue;
      }

      const toPx = playerX - b.x;
      const toPz = playerZ - b.z;
      const distToPlayer = Math.hypot(toPx, toPz) || 0.001;
      const desiredAimYaw = Math.atan2(toPx, toPz);
      b.aimYaw = dampAngle(b.aimYaw, desiredAimYaw, 14, dt);

      let targetVx = 0;
      let targetVz = 0;

      if (this.behavior === 'strafe') {
        b.strafePhase += dt * 1.45;
        const rightX = -Math.cos(desiredAimYaw);
        const rightZ = Math.sin(desiredAimYaw);
        const osc = Math.sin(b.strafePhase);
        const speed = 5.8;
        targetVx = rightX * osc * speed * b.strafeDir;
        targetVz = rightZ * osc * speed * b.strafeDir;
        const driftX = b.anchorX - b.x;
        const driftZ = b.anchorZ - b.z;
        if (Math.hypot(driftX, driftZ) > 6.5) {
          targetVx += driftX * 0.8;
          targetVz += driftZ * 0.8;
        }
      } else if (this.behavior === 'combat') {
        b.coverTimer -= dt;
        b.strafePhase += dt * 1.85;
        if (b.coverTimer <= 0 || b.damageBurstTimer > 0) {
          b.coverTimer = 2.1 + Math.random() * 1.6;
          const levelCovers = COVER_CRATES.filter((c) => Math.abs((c.baseY ?? 0) - b.y) < 1.8);
          const pool = levelCovers.length > 0 ? levelCovers : COVER_CRATES;
          if (pool.length > 0) {
            const pick = pool[Math.floor(Math.random() * pool.length)];
            const awayLen = Math.hypot(pick.x - playerX, pick.z - playerZ) || 1;
            const ox = ((pick.x - playerX) / awayLen) * (2.2 + Math.random() * 1.4);
            const oz = ((pick.z - playerZ) / awayLen) * (2.2 + Math.random() * 1.4);
            const sideSign = Math.random() < 0.5 ? -1 : 1;
            const cx = pick.x + ox + (-oz * 0.65) * sideSign;
            const cz = pick.z + oz + (ox * 0.65) * sideSign;
            if (isPointClearOfColliders(cx, cz, 0.9, b.y + 0.1)) {
              b.coverTargetX = cx;
              b.coverTargetZ = cz;
            } else {
              b.coverTargetX = b.anchorX + (Math.random() - 0.5) * 6;
              b.coverTargetZ = b.anchorZ + (Math.random() - 0.5) * 6;
            }
          }
          b.strafeDir = -b.strafeDir;
        }

        const dx = b.coverTargetX - b.x;
        const dz = b.coverTargetZ - b.z;
        const dGoal = Math.hypot(dx, dz);
        if (dGoal > 1.2) {
          const sp = 9.2;
          targetVx = (dx / dGoal) * sp;
          targetVz = (dz / dGoal) * sp;
          // Slide táctico ocasional cuando corre hacia una cobertura lejana
          if (dGoal > 6.8 && b.grounded && b.slideTimer <= 0 && b.slideCooldown <= 0 && Math.random() < dt * 0.75) {
            b.slideTimer = 0.55;
            b.slideCooldown = 3.2 + Math.random() * 2.0;
            b.slideDirX = dx / dGoal;
            b.slideDirZ = dz / dGoal;
            b.vx = b.slideDirX * 15.5;
            b.vz = b.slideDirZ * 15.5;
          }
        } else {
          const rightX = -Math.cos(desiredAimYaw);
          const rightZ = Math.sin(desiredAimYaw);
          const s = Math.sin(b.strafePhase) * 4.8 * b.strafeDir;
          targetVx = rightX * s;
          targetVz = rightZ * s;
        }

        // Disparo + ciclo real de recarga (solo si hay línea de visión)
        b.fireCooldown -= dt;
        if (b.fireCooldown <= 0 && b.reloadTimer <= 0 && distToPlayer < 46) {
          _botEye.set(b.x, b.y + 1.45, b.z);
          _playerChest.set(playerX, playerY + 1.15, playerZ);
          if (hasClearLineOfSight(_botEye, _playerChest)) {
            b.shotsInMag++;
            b.fireCooldown = 0.95 + Math.random() * 0.65;
            b.recoilImpulse = 0.78;
            b.rig.triggerMuzzleFlash(0.85);
            b.rig.muzzlePoint.getWorldPosition(_muzzle);

            _shotDir.subVectors(_playerChest, _muzzle).normalize();
            const inaccuracy = distToPlayer < 12 ? 0.045 : 0.075;
            _shotDir.x += (Math.random() - 0.5) * inaccuracy;
            _shotDir.y += (Math.random() - 0.5) * inaccuracy * 0.6;
            _shotDir.z += (Math.random() - 0.5) * inaccuracy;
            _shotDir.normalize();

            const wallHit = raycastUnified(_muzzle, _shotDir, 52, [], true);
            const playerDist = _muzzle.distanceTo(_playerChest);
            const hitPlayer = (!wallHit.hit || playerDist < wallHit.distance) && Math.random() < 0.42;
            const toPt = hitPlayer
              ? _playerChest.clone()
              : wallHit.hit
                ? wallHit.point
                : _muzzle.clone().addScaledVector(_shotDir, 36);

            const botDmg = hitPlayer
              ? Math.round(THREE.MathUtils.lerp(16, 9, THREE.MathUtils.clamp(playerDist / 44, 0, 1)))
              : 0;
            onBotShot({ from: _muzzle.clone(), to: toPt, hitPlayer, damage: botDmg });
            if (b.shotsInMag >= 6) {
              b.reloadTimer = 1.45;
            }
          } else {
            b.fireCooldown = 0.35;
          }
        }
      }

      // Integrar movimiento horizontal (o decaimiento de slide)
      if (b.slideTimer > 0) {
        b.slideTimer = Math.max(0, b.slideTimer - dt);
        const progress = 1 - b.slideTimer / 0.55;
        const slideSpd = 15.5 * (0.38 + 0.62 * (1 - Math.pow(progress, 1.5)));
        b.vx = THREE.MathUtils.damp(b.vx, b.slideDirX * slideSpd, 10, dt);
        b.vz = THREE.MathUtils.damp(b.vz, b.slideDirZ * slideSpd, 10, dt);
      } else {
        b.vx = THREE.MathUtils.damp(b.vx, targetVx, 9.5, dt);
        b.vz = THREE.MathUtils.damp(b.vz, targetVz, 9.5, dt);
      }
      b.x += b.vx * dt;
      b.z += b.vz * dt;

      const col = resolveCircleWorldCollisions(b.x, b.y, b.z, b.vx, b.vz, BOT_BODY_RADIUS);
      b.x = col.x;
      b.z = col.z;
      b.vx = col.vx;
      b.vz = col.vz;

      const lim = ACTIVE_HALF_SIZE - 3;
      b.x = THREE.MathUtils.clamp(b.x, -lim, lim);
      b.z = THREE.MathUtils.clamp(b.z, -lim, lim);

      // Gravedad real + detección de aterrizaje y escalado automático al trepar bordes
      const g = sampleGroundHeight(b.x, b.z, b.y + 0.35);
      if (b.grounded) {
        if (g.height < b.y - 0.65) {
          b.grounded = false;
          b.vy = 0;
        } else {
          b.y = g.height;
          b.vy = 0;
        }
      } else {
        b.vy -= 26 * dt;
        b.y += b.vy * dt;
        if (b.mantleCooldown <= 0 && b.vy > -10 && Math.hypot(b.vx, b.vz) > 1.0) {
          const ledge = checkLedgeGrab(b.x, b.y, b.z, b.vx, b.vz, BOT_BODY_RADIUS, 0.72);
          if (ledge) {
            b.mantleTimer = 0.36;
            b.mantleCooldown = 0.8;
            b.mantleStartX = b.x;
            b.mantleStartY = b.y;
            b.mantleStartZ = b.z;
            b.mantleTargetX = ledge.targetX;
            b.mantleTargetY = ledge.targetY;
            b.mantleTargetZ = ledge.targetZ;
            b.moveYaw = Math.atan2(-ledge.normalX, -ledge.normalZ);
          }
        }
        if (b.mantleTimer <= 0 && b.y <= g.height) {
          b.landingImpact = THREE.MathUtils.clamp(Math.abs(b.vy) / 14, 0.18, 0.9);
          b.landTimer = 0.18;
          b.y = g.height;
          b.vy = 0;
          b.grounded = true;
        }
      }

      const hSpd = Math.hypot(b.vx, b.vz);
      if (b.slideTimer > 0) {
        b.moveYaw = dampAngle(b.moveYaw, Math.atan2(b.slideDirX, b.slideDirZ), 16, dt);
      } else if (hSpd > 0.35) {
        b.moveYaw = dampAngle(b.moveYaw, Math.atan2(b.vx, b.vz), 12, dt);
        if (b.grounded) b.strideCycle += dt * (3.6 + hSpd * 0.78);
      } else {
        b.moveYaw = dampAngle(b.moveYaw, desiredAimYaw, 6, dt);
      }

      const axes = computeLocalMoveAxes(b.vx, b.vz, b.aimYaw, 11.5);

      b.hitFlash = THREE.MathUtils.damp(b.hitFlash, 0, 10, dt);
      b.hitImpulse = THREE.MathUtils.damp(b.hitImpulse, 0, 12, dt);
      b.recoilImpulse = THREE.MathUtils.damp(b.recoilImpulse, 0, 16, dt);
      b.damageBurstTimer = Math.max(0, b.damageBurstTimer - dt);

      // Mismo controlador unificado que el jugador local y los jugadores remotos
      applyCharacterAnimState(dt, b.rig, b.animSM, {
        x: b.x,
        y: b.y,
        z: b.z,
        vx: b.vx,
        vy: b.vy,
        vz: b.vz,
        moveSpeed: hSpd,
        strafeX: axes.strafeX,
        forwardZ: axes.forwardZ,
        moveYaw: b.moveYaw,
        aimYaw: b.aimYaw,
        aimPitch: 0,
        isGrounded: b.grounded,
        isSliding: b.slideTimer > 0,
        isMantling: false,
        isGrappling: false,
        isAiming: this.behavior === 'combat',
        isReloading: b.reloadTimer > 0,
        weaponId: b.weaponId,
        onRamp: g.onRamp,
        slideProgress: b.slideTimer > 0 ? 1 - b.slideTimer / 0.55 : 0,
        landingImpact: b.landTimer > 0 ? b.landingImpact : 0,
        strideCycle: b.strideCycle,
        adsBlend: this.behavior === 'combat' ? 0.65 : 0.15,
        recoilImpulse: b.recoilImpulse,
        hitImpulse: b.hitImpulse,
        hitFlash: b.hitFlash,
      });

      // Estela / aura luminosa visible también en los bots cuando se deslizan o saltan
      const isBotSliding = b.slideTimer > 0;
      if (isBotSliding && !b.prevSliding) {
        b.auraTrail.burst(b.x, b.y, b.z, 'slide');
      }
      if (!b.grounded && b.prevGrounded) {
        b.auraTrail.burst(b.x, b.y, b.z, 'jump');
      }
      b.prevSliding = isBotSliding;
      b.prevGrounded = b.grounded;
      b.auraTrail.update(
        dt,
        b.x,
        b.y,
        b.z,
        b.vx,
        b.vy,
        b.vz,
        isBotSliding ? 'slide' : !b.grounded ? 'jump' : null,
        cameraQuat
      );

      // Barra de vida billboard sobre la cabeza del bot
      b.hpGroup.position.set(b.x, b.y + 2.38, b.z);
      b.hpGroup.quaternion.copy(cameraQuat);

      // Hitbox wireframe sigue al bot
      b.hitboxGroup.position.set(b.x, b.y, b.z);
      b.hitboxGroup.visible = this.showHitboxes;
    }
  }

  public dispose() {
    for (const b of this.bots) {
      this.destroyBotVisuals(b);
    }
    this.bots = [];
    this.hpBgGeo.dispose();
    this.hpBgMat.dispose();
    this.hpFillGeo.dispose();
    this.bodyBoxGeo.dispose();
    this.headBoxGeo.dispose();
    this.bodyWireMat.dispose();
    this.headWireMat.dispose();
  }
}
