/**
 * P2PClient.ts
 * Multijugador real en tiempo real P2P (WebRTC vía PeerJS) que funciona directamente
 * en Android APK y navegadores sin necesidad de levantar un servidor Node.js ni escribir IPs.
 *
 * - Crear Sala: genera un código corto de 5 caracteres (ej. K7M2P) y actúa como Host autoritativo.
 * - Unirse por código: conecta directo al Host usando WebRTC DataChannel y sincroniza jugadores,
 *   colores del ninja, posturas (slide/crouch), disparos, daño y eliminaciones a 20Hz.
 */

import Peer, { type DataConnection } from 'peerjs';
import {
  CHASSIS_CATALOG,
  type ClientMessage,
  type GameModeId,
  type KillFeedEntry,
  type PlayerNetState,
  type RoomSummary,
  type ServerMessage,
  type VehicleConfig,
} from '../../shared/protocol';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'torquebay-room-';

function makeRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function makeId(prefix = 'p'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

interface HostPeerPlayer extends PlayerNetState {
  conn?: DataConnection;
}

type MessageHandler = (msg: ServerMessage) => void;
type StatusHandler = (status: 'idle' | 'hosting' | 'connected' | 'connecting' | 'error', info?: string) => void;

export class P2PClient {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private players = new Map<string, HostPeerPlayer>();
  private killFeed: KillFeedEntry[] = [];
  private room: RoomSummary | null = null;
  private role: 'none' | 'host' | 'guest' = 'none';
  private snapshotTimer = 0;
  private connectTimeout = 0;
  public playerId = makeId('p2p');

  private onMessage: MessageHandler;
  private onStatus: StatusHandler;

  constructor(onMessage: MessageHandler, onStatus: StatusHandler) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  get isActive(): boolean {
    return this.role !== 'none';
  }

  get currentRoomCode(): string | null {
    return this.room?.code ?? null;
  }

  private createPeerInstance(customId?: string): Peer {
    const opts = {
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      },
    };
    return customId ? new Peer(customId, opts) : new Peer(opts);
  }

  private makeInitialPlayer(id: string, name: string, vehicle: VehicleConfig, spawnIdx: number): HostPeerPlayer {
    const maxHp = CHASSIS_CATALOG[vehicle.chassis]?.maxHp ?? 120;
    const angle = (spawnIdx * 1.9) % (Math.PI * 2);
    const radius = spawnIdx === 0 ? 0 : 12;
    return {
      id,
      name: (name || 'Ninja').slice(0, 16),
      x: Math.cos(angle) * radius,
      y: 0,
      z: spawnIdx === 0 ? 34 : 18 + Math.sin(angle) * radius,
      yaw: Math.PI,
      pitch: 0,
      roll: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      steer: 0,
      speed: 0,
      hp: maxHp,
      maxHp,
      nitro: 100,
      alive: true,
      respawnTimer: 0,
      kills: 0,
      deaths: 0,
      score: 0,
      boostActive: false,
      onFoot: true,
      stance: 'stand',
      vehicle: { ...vehicle },
    };
  }

  private serializePlayers(): PlayerNetState[] {
    return Array.from(this.players.values()).map(({ conn: _c, ...rest }) => rest);
  }

  createRoom(name: string, mode: GameModeId, maxPlayers: number, playerName: string, vehicle: VehicleConfig) {
    this.leave();
    this.role = 'host';
    this.playerId = makeId('host');
    const code = makeRoomCode();
    this.room = {
      code,
      name: (name || 'Sala Ninja').slice(0, 28),
      mode,
      playerCount: 1,
      maxPlayers,
      createdAt: Date.now(),
    };
    this.killFeed = [];
    this.players.clear();
    this.players.set(this.playerId, this.makeInitialPlayer(this.playerId, playerName, vehicle, 0));

    this.onStatus('connecting', code);

    // Entrar inmediatamente a la sala en pantalla mientras PeerJS abre el canal para recibir amigos
    this.onMessage({ type: 'welcome', playerId: this.playerId, rooms: [this.room] });
    this.onMessage({
      type: 'joined_room',
      room: this.room,
      players: this.serializePlayers(),
      pickups: [],
      drones: [],
      projectiles: [],
      killFeed: [],
    });

    const peer = this.createPeerInstance(`${PEER_PREFIX}${code}`);
    this.peer = peer;

    peer.on('open', () => {
      this.onStatus('hosting', code);
    });

    peer.on('connection', (conn) => {
      conn.on('data', (raw) => {
        this.handleHostIncoming(conn, raw as ClientMessage);
      });
      conn.on('close', () => {
        const pid = this.findPlayerIdByConn(conn);
        if (pid) {
          this.guestConns.delete(pid);
          this.players.delete(pid);
          if (this.room) this.room.playerCount = this.players.size;
          const leftMsg: ServerMessage = { type: 'player_left', playerId: pid };
          this.onMessage(leftMsg);
          this.broadcast(leftMsg);
          this.broadcastSnapshot();
        }
      });
    });

    peer.on('error', (err) => {
      const msg =
        err.type === 'unavailable-id'
          ? 'Ese código ya está en uso. Intenta crear la sala otra vez.'
          : 'Sin acceso al servidor P2P (revisa tu conexión a internet). Sigues jugando en modo local.';
      this.onStatus('error', msg);
    });

    this.snapshotTimer = window.setInterval(() => this.broadcastSnapshot(), 55);
  }

  joinRoom(codeInput: string, playerName: string, vehicle: VehicleConfig) {
    const code = codeInput.trim().toUpperCase();
    if (!code) return;
    this.leave();
    this.role = 'guest';
    this.playerId = makeId('guest');
    this.onStatus('connecting', code);

    const peer = this.createPeerInstance();
    this.peer = peer;

    this.connectTimeout = window.setTimeout(() => {
      if (this.role === 'guest' && (!this.hostConn || !this.hostConn.open)) {
        this.onMessage({
          type: 'room_error',
          message: `No se encontró la sala "${code}". Verifica el código con el anfitrión.`,
        });
        this.leave();
      }
    }, 8500);

    peer.on('open', () => {
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: false });
      this.hostConn = conn;

      conn.on('open', () => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = 0;
        }
        this.onStatus('connected', code);
        conn.send({
          type: 'join_room',
          code,
          playerName,
          vehicle,
          _peerPlayerId: this.playerId,
        });
      });

      conn.on('data', (raw) => {
        const msg = raw as ServerMessage;
        this.onMessage(msg);
      });

      conn.on('close', () => {
        if (this.role === 'guest') {
          this.onMessage({
            type: 'room_error',
            message: 'El anfitrión cerró la sala.',
          });
          this.leave();
        }
      });

      conn.on('error', () => {
        if (this.connectTimeout) clearTimeout(this.connectTimeout);
        this.onMessage({
          type: 'room_error',
          message: `No se pudo conectar a la sala "${code}".`,
        });
        this.leave();
      });
    });

    peer.on('error', () => {
      if (this.connectTimeout) clearTimeout(this.connectTimeout);
      this.onMessage({
        type: 'room_error',
        message: `No se encontró la sala "${code}" o no hay internet.`,
      });
      this.leave();
    });
  }

  send(msg: ClientMessage) {
    if (this.role === 'host') {
      this.handleHostMessage(this.playerId, msg);
    } else if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ ...msg, _peerPlayerId: this.playerId });
    }
  }

  private findPlayerIdByConn(conn: DataConnection): string | null {
    for (const [id, c] of this.guestConns.entries()) {
      if (c === conn) return id;
    }
    return null;
  }

  private handleHostIncoming(conn: DataConnection, raw: ClientMessage & { _peerPlayerId?: string }) {
    const senderId = raw._peerPlayerId || this.findPlayerIdByConn(conn) || makeId('guest');

    if (raw.type === 'join_room' && this.room) {
      if (this.players.size >= this.room.maxPlayers) {
        conn.send({ type: 'room_error', message: 'La sala está llena.' } as ServerMessage);
        return;
      }
      this.guestConns.set(senderId, conn);
      const p = this.makeInitialPlayer(senderId, raw.playerName, raw.vehicle, this.players.size);
      p.conn = conn;
      this.players.set(senderId, p);
      this.room.playerCount = this.players.size;

      conn.send({ type: 'welcome', playerId: senderId, rooms: [this.room] } as ServerMessage);
      conn.send({
        type: 'joined_room',
        room: this.room,
        players: this.serializePlayers(),
        pickups: [],
        drones: [],
        projectiles: [],
        killFeed: this.killFeed,
      } as ServerMessage);

      this.broadcastSnapshot();
      return;
    }

    this.handleHostMessage(senderId, raw);
  }

  private handleHostMessage(senderId: string, msg: ClientMessage) {
    const p = this.players.get(senderId);
    if (!p) return;

    if (msg.type === 'player_state') {
      p.x = msg.x;
      p.y = msg.y;
      p.z = msg.z;
      p.yaw = msg.yaw;
      p.pitch = msg.pitch;
      p.roll = msg.roll;
      p.vx = msg.vx;
      p.vy = msg.vy;
      p.vz = msg.vz;
      p.steer = msg.steer;
      p.speed = msg.speed;
      p.nitro = msg.nitro;
      p.boostActive = msg.boostActive;
      p.onFoot = msg.onFoot;
      p.stance = msg.stance;
      if (msg.animState) p.animState = msg.animState;
      if (msg.weaponId) p.weaponId = msg.weaponId;
      if (typeof msg.isGrounded === 'boolean') p.isGrounded = msg.isGrounded;
      if (typeof msg.isAiming === 'boolean') p.isAiming = msg.isAiming;
      if (typeof msg.isReloading === 'boolean') p.isReloading = msg.isReloading;
      if (typeof msg.isGrappling === 'boolean') p.isGrappling = msg.isGrappling;
      if (typeof msg.firePulse === 'number' && Number.isFinite(msg.firePulse)) p.firePulse = msg.firePulse;
    } else if (msg.type === 'update_profile') {
      p.name = (msg.playerName || p.name).slice(0, 16);
      p.vehicle = { ...msg.vehicle };
    } else if (msg.type === 'request_respawn') {
      p.alive = true;
      p.hp = p.maxHp;
      p.respawnTimer = 0;
    } else if (msg.type === 'fire' && p.alive) {
      // Hit-check rápido P2P contra otros jugadores en la sala
      const len = Math.hypot(msg.dx, msg.dy, msg.dz) || 1;
      const dx = msg.dx / len;
      const dy = msg.dy / len;
      const dz = msg.dz / len;
      for (const target of this.players.values()) {
        if (target.id === senderId || !target.alive) continue;
        const bx = target.x - msg.x;
        const bz = target.z - msg.z;
        const proj = bx * dx + bz * dz;
        if (proj < 0.5 || proj > 85) continue;
        const hx = msg.x + dx * proj;
        const hy = msg.y + dy * proj;
        const hz = msg.z + dz * proj;
        const dXZ = Math.hypot(hx - target.x, hz - target.z);
        if (dXZ < 1.15 && hy >= target.y - 0.2 && hy <= target.y + 2.25) {
          const dmg = msg.weapon === 'autocannon' ? 18 : 26;
          target.hp = Math.max(0, target.hp - dmg);
          const killed = target.hp <= 0;
          if (killed) {
            target.alive = false;
            target.deaths += 1;
            target.respawnTimer = 2.0;
            p.kills += 1;
            p.score += 100;
            const entry: KillFeedEntry = {
              id: makeId('kf'),
              killerName: p.name,
              victimName: target.name,
              cause: 'KO',
              ts: Date.now(),
            };
            this.killFeed = [entry, ...this.killFeed].slice(0, 6);
            this.emitAll({ type: 'kill_feed', entry });
            this.emitAll({
              type: 'explosion',
              x: target.x,
              y: target.y + 1,
              z: target.z,
              radius: 5.5,
              cause: 'KO',
              ownerId: p.id,
            });
            window.setTimeout(() => {
              if (this.players.has(target.id)) {
                target.alive = true;
                target.hp = target.maxHp;
                target.respawnTimer = 0;
                this.broadcastSnapshot();
              }
            }, 2000);
          }
          this.emitAll({
            type: 'damage_event',
            targetId: target.id,
            attackerId: p.id,
            amount: dmg,
            isDrone: false,
            killed,
            ix: dx * 8,
            iy: 2,
            iz: dz * 8,
          });
          break;
        }
      }
    }
  }

  private emitAll(msg: ServerMessage) {
    this.onMessage(msg);
    this.broadcast(msg);
  }

  private broadcast(msg: ServerMessage) {
    for (const conn of this.guestConns.values()) {
      if (conn.open) conn.send(msg);
    }
  }

  private broadcastSnapshot() {
    if (this.role !== 'host' || !this.room) return;
    const snap: ServerMessage = {
      type: 'state_snapshot',
      players: this.serializePlayers(),
      projectiles: [],
      pickups: [],
      drones: [],
      serverTime: Date.now(),
    };
    this.emitAll(snap);
  }

  leave() {
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer);
      this.snapshotTimer = 0;
    }
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = 0;
    }
    for (const c of this.guestConns.values()) c.close();
    this.guestConns.clear();
    if (this.hostConn) {
      this.hostConn.close();
      this.hostConn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this.players.clear();
    this.room = null;
    this.role = 'none';
    this.onStatus('idle');
  }

  dispose() {
    this.leave();
  }
}
