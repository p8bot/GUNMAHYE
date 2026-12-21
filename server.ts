import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientMessage,
  DroneNetState,
  GameModeId,
  KillFeedEntry,
  NetworkInterfaceInfo,
  PickupNetState,
  PlayerNetState,
  ProjectileNetState,
  RoomSummary,
  ServerMessage,
  ServerNetInfo,
  VehicleConfig,
  WeaponId,
} from './src/shared/protocol.ts';
import { CHASSIS_CATALOG, DEFAULT_VEHICLE_CONFIG, WEAPON_CATALOG } from './src/shared/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 3000;
const TICK_RATE = 20;
const DT = 1 / TICK_RATE;
const ARENA_LIMIT = 128;

const DISCONNECT_GRACE_MS = 5000;
const SPAWN_PROTECT_MS = 1800;

interface ServerPlayer extends PlayerNetState {
  socket: WebSocket;
  lastFireAt: number;
  lastMineAt: number;
  overchargeUntil: number;
  spawnProtectedUntil: number;
  disconnectTimer: NodeJS.Timeout | null;
}

interface ServerProjectile extends ProjectileNetState {
  damage: number;
  radius: number;
}

interface ServerDrone extends DroneNetState {
  homeX: number;
  homeZ: number;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  respawnAt: number;
}

interface ServerRoom {
  code: string;
  name: string;
  mode: GameModeId;
  mapId: string;
  customMapId?: string;
  customMapName?: string;
  hostId?: string;
  hostName: string;
  hostIp: string;
  maxPlayers: number;
  createdAt: number;
  players: Map<string, ServerPlayer>;
  projectiles: Map<string, ServerProjectile>;
  pickups: Map<string, PickupNetState>;
  drones: Map<string, ServerDrone>;
  killFeed: KillFeedEntry[];
  persistent: boolean;
}

const VALID_MAPS = new Set(['patio', 'rooftops', 'warehouse', 'skyline', 'dojo', 'citadel']);

function classifyInterface(name: string, address: string): NetworkInterfaceInfo['kind'] {
  const n = name.toLowerCase();
  if (
    n.startsWith('zt') ||
    n.includes('zerotier') ||
    /^192\.168\.19[1-6]\./.test(address) ||
    /^10\.147\./.test(address) ||
    /^10\.242\./.test(address)
  ) {
    return 'zerotier';
  }
  if (
    n.startsWith('tun') ||
    n.startsWith('tap') ||
    n.startsWith('wg') ||
    n.includes('tailscale') ||
    n.includes('vpn') ||
    n.includes('ham') ||
    n.includes('radmin') ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)
  ) {
    return 'vpn';
  }
  if (
    address.startsWith('192.168.') ||
    address.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(address)
  ) {
    return 'lan';
  }
  return 'other';
}

function detectNetworkInterfaces(): NetworkInterfaceInfo[] {
  const out: NetworkInterfaceInfo[] = [];
  const nets = os.networkInterfaces();
  for (const [name, list] of Object.entries(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        out.push({
          name,
          address: info.address,
          kind: classifyInterface(name, info.address),
        });
      }
    }
  }
  const rank: Record<NetworkInterfaceInfo['kind'], number> = {
    zerotier: 0,
    vpn: 1,
    lan: 2,
    other: 3,
  };
  out.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return out;
}

function getServerNetInfo(): ServerNetInfo {
  const interfaces = detectNetworkInterfaces();
  const zt = interfaces.find((i) => i.kind === 'zerotier');
  const vpn = interfaces.find((i) => i.kind === 'vpn');
  const lan = interfaces.find((i) => i.kind === 'lan');
  const primaryIp = zt?.address || vpn?.address || lan?.address || interfaces[0]?.address || '127.0.0.1';
  return {
    host: HOST,
    port: PORT,
    primaryIp,
    zeroTierIp: zt?.address || vpn?.address,
    lanIps: interfaces.map((i) => i.address),
    interfaces,
  };
}

const PRIMARY_LAN_IP = getServerNetInfo().primaryIp;

const SPAWN_POINTS = [
  { x: 0, z: 36, yaw: Math.PI },
  { x: 36, z: 0, yaw: -Math.PI / 2 },
  { x: 0, z: -36, yaw: 0 },
  { x: -36, z: 0, yaw: Math.PI / 2 },
  { x: 64, z: 64, yaw: -Math.PI * 0.75 },
  { x: -64, z: 64, yaw: Math.PI * 0.75 },
  { x: 64, z: -64, yaw: -Math.PI * 0.25 },
  { x: -64, z: -64, yaw: Math.PI * 0.25 },
];

const PICKUP_LAYOUT: Array<{ id: string; type: 'repair' | 'nitro' | 'overcharge'; x: number; z: number }> = [
  { id: 'pk-1', type: 'repair', x: 0, z: 0 },
  { id: 'pk-2', type: 'nitro', x: 24, z: 0 },
  { id: 'pk-3', type: 'nitro', x: -24, z: 0 },
  { id: 'pk-4', type: 'overcharge', x: 0, z: 24 },
  { id: 'pk-5', type: 'overcharge', x: 0, z: -24 },
  { id: 'pk-6', type: 'repair', x: 58, z: 0 },
  { id: 'pk-7', type: 'repair', x: -58, z: 0 },
  { id: 'pk-8', type: 'nitro', x: 0, z: 58 },
  { id: 'pk-9', type: 'nitro', x: 0, z: -58 },
  { id: 'pk-10', type: 'repair', x: 58, z: 58 },
  { id: 'pk-11', type: 'repair', x: -58, z: -58 },
  { id: 'pk-12', type: 'overcharge', x: 58, z: -58 },
  { id: 'pk-13', type: 'overcharge', x: -58, z: 58 },
];

const DRONE_LAYOUT = [
  { id: 'drone-1', label: 'Target 01', x: 18, z: -18, r: 16, speed: 0.48 },
  { id: 'drone-2', label: 'Target 02', x: -20, z: 18, r: 18, speed: -0.42 },
  { id: 'drone-3', label: 'Target 03', x: 48, z: 48, r: 22, speed: 0.36 },
  { id: 'drone-4', label: 'Target 04', x: -48, z: -48, r: 22, speed: -0.38 },
];

let idSeq = 1;
const nextId = (prefix: string) => `${prefix}-${idSeq++}-${Math.random().toString(36).slice(2, 6)}`;

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const rooms = new Map<string, ServerRoom>();
const clientRoom = new Map<string, string>();
const allSockets = new Map<string, WebSocket>();

function createPickupsMap(): Map<string, PickupNetState> {
  const map = new Map<string, PickupNetState>();
  for (const p of PICKUP_LAYOUT) {
    map.set(p.id, {
      id: p.id,
      type: p.type,
      x: p.x,
      y: 1.0,
      z: p.z,
      active: true,
      respawnAt: 0,
    });
  }
  return map;
}

function createDronesMap(): Map<string, ServerDrone> {
  const map = new Map<string, ServerDrone>();
  for (const d of DRONE_LAYOUT) {
    map.set(d.id, {
      id: d.id,
      label: d.label,
      x: d.x + d.r,
      y: 1.15,
      z: d.z,
      yaw: 0,
      hp: 80,
      maxHp: 80,
      alive: true,
      hitFlash: 0,
      homeX: d.x,
      homeZ: d.z,
      orbitRadius: d.r,
      orbitAngle: Math.random() * Math.PI * 2,
      orbitSpeed: d.speed,
      respawnAt: 0,
    });
  }
  return map;
}

function createRoom(
  name: string,
  mode: GameModeId,
  maxPlayers: number,
  forcedCode?: string,
  persistent = false,
  mapId = 'rooftops',
  hostName = 'Servidor LAN',
  hostId?: string,
  customMapId?: string,
  customMapName?: string
): ServerRoom {
  let code = forcedCode || makeRoomCode();
  while (rooms.has(code)) {
    code = makeRoomCode();
  }
  const safeMap = VALID_MAPS.has(mapId) ? mapId : 'rooftops';
  const room: ServerRoom = {
    code,
    name: name.trim().slice(0, 28) || 'Torque Bay Arena',
    mode,
    mapId: safeMap,
    customMapId: customMapId ? String(customMapId).slice(0, 64) : undefined,
    customMapName: customMapName ? String(customMapName).slice(0, 48) : undefined,
    hostId,
    hostName: sanitizeName(hostName),
    hostIp: `${PRIMARY_LAN_IP}:${PORT}`,
    maxPlayers: Math.max(2, Math.min(16, maxPlayers || 8)),
    createdAt: Date.now(),
    players: new Map(),
    projectiles: new Map(),
    pickups: createPickupsMap(),
    drones: createDronesMap(),
    killFeed: [],
    persistent,
  };
  rooms.set(code, room);
  return room;
}

// Always keep two welcoming public LAN rooms ready
createRoom('Azoteas PvP', 'deathmatch', 10, 'SOL01', true, 'rooftops', 'Servidor LAN');
createRoom('Dojo Vertical', 'deathmatch', 12, 'BAY02', true, 'dojo', 'Servidor LAN');

function sanitizeVehicle(raw?: Partial<VehicleConfig>): VehicleConfig {
  const validChassis = ['strider', 'bison', 'viper', 'titan'];
  const validSpoilers = ['none', 'lip', 'gt', 'twin'];
  const validWeapons = ['autocannon', 'rockets', 'mortar'];
  const validWheels = ['alloy', 'offroad', 'deepdish'];
  const validFinishes = ['gloss', 'metallic', 'matte'];

  const colorOk = (val: unknown, fallback: string) =>
    typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;

  return {
    chassis: raw?.chassis && validChassis.includes(raw.chassis) ? raw.chassis : DEFAULT_VEHICLE_CONFIG.chassis,
    paintColor: colorOk(raw?.paintColor, DEFAULT_VEHICLE_CONFIG.paintColor),
    accentColor: colorOk(raw?.accentColor, DEFAULT_VEHICLE_CONFIG.accentColor),
    finish: raw?.finish && validFinishes.includes(raw.finish) ? raw.finish : DEFAULT_VEHICLE_CONFIG.finish,
    spoiler: raw?.spoiler && validSpoilers.includes(raw.spoiler) ? raw.spoiler : DEFAULT_VEHICLE_CONFIG.spoiler,
    weapon: raw?.weapon && validWeapons.includes(raw.weapon) ? raw.weapon : DEFAULT_VEHICLE_CONFIG.weapon,
    wheels: raw?.wheels && validWheels.includes(raw.wheels) ? raw.wheels : DEFAULT_VEHICLE_CONFIG.wheels,
    underglowColor:
      typeof raw?.underglowColor === 'string' && (raw.underglowColor === '' || /^#[0-9a-fA-F]{6}$/.test(raw.underglowColor))
        ? raw.underglowColor
        : DEFAULT_VEHICLE_CONFIG.underglowColor,
    ninjaSuitColor: colorOk(raw?.ninjaSuitColor, DEFAULT_VEHICLE_CONFIG.ninjaSuitColor || '#46392e'),
    ninjaBeltColor: colorOk(raw?.ninjaBeltColor, DEFAULT_VEHICLE_CONFIG.ninjaBeltColor || '#f07c24'),
    ninjaSkinColor: colorOk(raw?.ninjaSkinColor, DEFAULT_VEHICLE_CONFIG.ninjaSkinColor || '#cf956f'),
    ninjaBladeColor: colorOk(raw?.ninjaBladeColor, DEFAULT_VEHICLE_CONFIG.ninjaBladeColor || '#cbd5e1'),
    ninjaHairColor: colorOk(raw?.ninjaHairColor, DEFAULT_VEHICLE_CONFIG.ninjaHairColor || '#c8c5bf'),
    ninjaMaskColor: colorOk(raw?.ninjaMaskColor, DEFAULT_VEHICLE_CONFIG.ninjaMaskColor || '#2e3338'),
    ninjaEyeColor: colorOk(raw?.ninjaEyeColor, DEFAULT_VEHICLE_CONFIG.ninjaEyeColor || '#2d96d6'),
    auraColor: colorOk(raw?.auraColor, DEFAULT_VEHICLE_CONFIG.auraColor || '#22d3ee'),
    auraIntensity:
      typeof raw?.auraIntensity === 'number' && Number.isFinite(raw.auraIntensity)
        ? Math.max(0.2, Math.min(2.0, raw.auraIntensity))
        : 1.15,
    auraThickness:
      typeof raw?.auraThickness === 'number' && Number.isFinite(raw.auraThickness)
        ? Math.max(0.5, Math.min(2.0, raw.auraThickness))
        : 1.05,
    auraOnSlide: typeof raw?.auraOnSlide === 'boolean' ? raw.auraOnSlide : true,
    auraOnJump: typeof raw?.auraOnJump === 'boolean' ? raw.auraOnJump : true,
    grappleColor: colorOk(raw?.grappleColor, DEFAULT_VEHICLE_CONFIG.grappleColor || '#38bdf8'),
  };
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.trim().replace(/[^\w\s-]/g, '').slice(0, 16);
  return cleaned || 'Driver';
}

function serializePlayer(p: ServerPlayer): PlayerNetState {
  return {
    id: p.id,
    name: p.name,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    pitch: p.pitch,
    roll: p.roll,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
    steer: p.steer,
    speed: p.speed,
    hp: Math.round(p.hp),
    maxHp: p.maxHp,
    nitro: Math.round(p.nitro),
    alive: p.alive,
    respawnTimer: p.respawnTimer,
    kills: p.kills,
    deaths: p.deaths,
    score: p.score,
    boostActive: p.boostActive,
    onFoot: p.onFoot ?? false,
    stance: p.stance ?? 'stand',
    animState: p.animState,
    weaponId: p.weaponId,
    isGrounded: p.isGrounded,
    isAiming: p.isAiming,
    isReloading: p.isReloading,
    isGrappling: p.isGrappling,
    grappleAx: p.grappleAx,
    grappleAy: p.grappleAy,
    grappleAz: p.grappleAz,
    firePulse: p.firePulse,
    spawnProtected: Date.now() < p.spawnProtectedUntil,
    skinId: p.skinId,
    skinName: p.skinName,
    disconnecting: p.disconnecting,
    vehicle: p.vehicle,
  };
}

function serializeRoom(room: ServerRoom): RoomSummary {
  const netInfo = getServerNetInfo();
  return {
    code: room.code,
    name: room.name,
    mode: room.mode,
    mapId: room.mapId,
    customMapId: room.customMapId,
    customMapName: room.customMapName,
    hostName: room.hostName,
    hostIp: `${netInfo.primaryIp}:${PORT}`,
    zeroTierIp: netInfo.zeroTierIp ? `${netInfo.zeroTierIp}:${PORT}` : undefined,
    playerCount: room.players.size,
    maxPlayers: room.maxPlayers,
    createdAt: room.createdAt,
  };
}

function listRooms(): RoomSummary[] {
  return Array.from(rooms.values()).map(serializeRoom);
}

function sendJson(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: ServerRoom, msg: ServerMessage, excludeId?: string) {
  const payload = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (player.id === excludeId) continue;
    if (player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(payload);
    }
  }
}

function broadcastRoomList() {
  const payload = JSON.stringify({ type: 'room_list', rooms: listRooms() } satisfies ServerMessage);
  for (const ws of allSockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function pushKillFeed(room: ServerRoom, killerName: string, victimName: string, cause: string) {
  const entry: KillFeedEntry = {
    id: nextId('kf'),
    killerName,
    victimName,
    cause,
    ts: Date.now(),
  };
  room.killFeed.unshift(entry);
  if (room.killFeed.length > 6) room.killFeed.pop();
  broadcastRoom(room, { type: 'kill_feed', entry });
}

function pickSpawn(indexHint = 0) {
  const idx = (indexHint + Math.floor(Math.random() * SPAWN_POINTS.length)) % SPAWN_POINTS.length;
  return SPAWN_POINTS[idx];
}

function leaveCurrentRoom(playerId: string, reason: 'leave' | 'timeout' = 'leave') {
  const code = clientRoom.get(playerId);
  if (!code) return;
  clientRoom.delete(playerId);
  const room = rooms.get(code);
  if (!room) return;
  const existing = room.players.get(playerId);
  if (existing?.disconnectTimer) {
    clearTimeout(existing.disconnectTimer);
    existing.disconnectTimer = null;
  }
  room.players.delete(playerId);
  broadcastRoom(room, { type: 'player_left', playerId, reason });
  if (room.players.size === 0 && !room.persistent) {
    rooms.delete(code);
  }
  broadcastRoomList();
}

function scheduleDisconnectCleanup(playerId: string) {
  const code = clientRoom.get(playerId);
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;
  const player = room.players.get(playerId);
  if (!player) return;
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  player.disconnecting = true;
  broadcastRoom(room, { type: 'player_disconnecting', playerId, graceSeconds: 5 }, playerId);
  player.disconnectTimer = setTimeout(() => {
    leaveCurrentRoom(playerId, 'timeout');
  }, DISCONNECT_GRACE_MS);
}

function applyDamageToPlayer(
  room: ServerRoom,
  target: ServerPlayer,
  attackerId: string,
  amount: number,
  cause: string,
  ix: number,
  iy: number,
  iz: number,
  headshot = false,
  fromX?: number,
  fromY?: number,
  fromZ?: number
) {
  if (!target.alive) return;
  if (attackerId !== target.id && Date.now() < target.spawnProtectedUntil) return;
  const dmg = Math.max(0, Math.min(180, amount));
  target.hp = Math.max(0, target.hp - dmg);
  const killed = target.hp <= 0;

  broadcastRoom(room, {
    type: 'damage_event',
    targetId: target.id,
    attackerId,
    amount: Math.round(dmg),
    isDrone: false,
    killed,
    headshot,
    ix,
    iy,
    iz,
    fromX,
    fromY,
    fromZ,
  });

  if (killed) {
    target.alive = false;
    target.respawnTimer = 2.5;
    target.deaths += 1;
    const attacker = room.players.get(attackerId);
    if (attacker && attacker.id !== target.id) {
      attacker.kills += 1;
      attacker.score += 100;
    }
    pushKillFeed(room, attacker ? attacker.name : 'Arena', target.name, cause);
    broadcastRoom(room, {
      type: 'explosion',
      x: target.x,
      y: target.y + 1,
      z: target.z,
      radius: 9,
      cause: 'KO',
      ownerId: attackerId,
    });
  }
}

function applyDamageToDrone(
  room: ServerRoom,
  drone: ServerDrone,
  attackerId: string,
  amount: number,
  cause: string,
  ix: number,
  iy: number,
  iz: number
) {
  if (!drone.alive) return;
  drone.hp = Math.max(0, drone.hp - amount);
  drone.hitFlash = 0.2;
  const killed = drone.hp <= 0;

  broadcastRoom(room, {
    type: 'damage_event',
    targetId: drone.id,
    attackerId,
    amount: Math.round(amount),
    isDrone: true,
    killed,
    ix,
    iy,
    iz,
  });

  if (killed) {
    drone.alive = false;
    drone.respawnAt = Date.now() + 7000;
    const attacker = room.players.get(attackerId);
    if (attacker) {
      attacker.score += 40;
      pushKillFeed(room, attacker.name, drone.label, cause);
    }
    broadcastRoom(room, {
      type: 'explosion',
      x: drone.x,
      y: drone.y + 0.8,
      z: drone.z,
      radius: 6.5,
      cause: 'DRONE',
      ownerId: attackerId,
    });
  }
}

function joinRoom(ws: WebSocket, playerId: string, room: ServerRoom, playerName: string, rawVehicle?: VehicleConfig) {
  if (room.players.size >= room.maxPlayers) {
    sendJson(ws, { type: 'room_error', message: 'La sala está llena.' });
    return;
  }

  leaveCurrentRoom(playerId);

  const vehicle = sanitizeVehicle(rawVehicle);
  const stats = CHASSIS_CATALOG[vehicle.chassis];
  const spawn = pickSpawn(room.players.size);

  const player: ServerPlayer = {
    id: playerId,
    name: sanitizeName(playerName),
    x: spawn.x,
    y: 0,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    roll: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    steer: 0,
    speed: 0,
    hp: stats.maxHp,
    maxHp: stats.maxHp,
    nitro: 100,
    alive: true,
    respawnTimer: 0,
    kills: 0,
    deaths: 0,
    score: 0,
    boostActive: false,
    vehicle,
    socket: ws,
    lastFireAt: 0,
    lastMineAt: 0,
    overchargeUntil: 0,
    spawnProtectedUntil: Date.now() + SPAWN_PROTECT_MS,
    disconnectTimer: null,
  };

  room.players.set(playerId, player);
  clientRoom.set(playerId, room.code);

  sendJson(ws, {
    type: 'joined_room',
    room: serializeRoom(room),
    players: Array.from(room.players.values()).map(serializePlayer),
    pickups: Array.from(room.pickups.values()),
    drones: Array.from(room.drones.values()),
    projectiles: Array.from(room.projectiles.values()),
    killFeed: room.killFeed,
  });

  broadcastRoom(room, { type: 'player_joined', player: serializePlayer(player) }, playerId);
  broadcastRoomList();
}

function explodeProjectile(room: ServerRoom, proj: ServerProjectile) {
  broadcastRoom(room, {
    type: 'explosion',
    x: proj.x,
    y: proj.y,
    z: proj.z,
    radius: proj.radius,
    cause: proj.weapon,
    ownerId: proj.ownerId,
  });

  const causeLabel = proj.weapon === 'mine' ? 'Mine' : proj.weapon === 'mortar' ? 'Mortar' : 'Rocket';

  for (const player of room.players.values()) {
    if (!player.alive) continue;
    // Slight self-damage reduction so combat feels fun
    const dx = player.x - proj.x;
    const dy = player.y + 0.9 - proj.y;
    const dz = player.z - proj.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < proj.radius + 1.8) {
      const falloff = Math.max(0.25, 1 - dist / (proj.radius + 2.5));
      const selfMult = player.id === proj.ownerId ? 0.3 : 1;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      applyDamageToPlayer(
        room,
        player,
        proj.ownerId,
        proj.damage * falloff * selfMult,
        causeLabel,
        (dx / len) * 20 * falloff,
        10 * falloff,
        (dz / len) * 20 * falloff
      );
    }
  }

  for (const drone of room.drones.values()) {
    if (!drone.alive) continue;
    const dist = Math.hypot(drone.x - proj.x, drone.y - proj.y, drone.z - proj.z);
    if (dist < proj.radius + 1.8) {
      const falloff = Math.max(0.3, 1 - dist / (proj.radius + 2.2));
      applyDamageToDrone(room, drone, proj.ownerId, proj.damage * falloff, causeLabel, 0, 0, 0);
    }
  }
}

function tickRooms() {
  const now = Date.now();

  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;

    // Respawn timers
    for (const p of room.players.values()) {
      if (!p.alive) {
        p.respawnTimer = Math.max(0, p.respawnTimer - DT);
        if (p.respawnTimer <= 0) {
          const spawn = pickSpawn(Math.floor(Math.random() * SPAWN_POINTS.length));
          p.alive = true;
          p.hp = p.maxHp;
          p.nitro = 100;
          p.x = spawn.x;
          p.y = 0;
          p.z = spawn.z;
          p.yaw = spawn.yaw;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.speed = 0;
          p.spawnProtectedUntil = now + SPAWN_PROTECT_MS;
        }
      }
    }

    // Update target drones
    for (const d of room.drones.values()) {
      if (d.hitFlash > 0) d.hitFlash = Math.max(0, d.hitFlash - DT);
      if (!d.alive) {
        if (now >= d.respawnAt) {
          d.alive = true;
          d.hp = d.maxHp;
        }
        continue;
      }
      d.orbitAngle += d.orbitSpeed * DT;
      const nx = d.homeX + Math.cos(d.orbitAngle) * d.orbitRadius;
      const nz = d.homeZ + Math.sin(d.orbitAngle) * d.orbitRadius;
      d.yaw = Math.atan2(nx - d.x, nz - d.z);
      d.x = nx;
      d.z = nz;
      d.y = 1.15 + Math.sin(now * 0.003 + d.orbitAngle * 2) * 0.12;
    }

    // Update pickups
    for (const pk of room.pickups.values()) {
      if (!pk.active && now >= pk.respawnAt) {
        pk.active = true;
      }
    }

    // Update projectiles
    for (const [pid, proj] of room.projectiles.entries()) {
      proj.life -= DT;

      if (proj.weapon === 'mortar') {
        proj.vy -= 26 * DT;
      } else if (proj.weapon === 'rockets') {
        proj.vy -= 0.8 * DT;
      }

      if (proj.weapon !== 'mine') {
        proj.x += proj.vx * DT;
        proj.y += proj.vy * DT;
        proj.z += proj.vz * DT;
      }

      let remove = proj.life <= 0 || Math.abs(proj.x) > ARENA_LIMIT + 15 || Math.abs(proj.z) > ARENA_LIMIT + 15;
      let hit = false;

      if (proj.y <= 0.2 && proj.weapon !== 'mine') {
        proj.y = 0.2;
        if (proj.weapon === 'mortar' || proj.weapon === 'rockets') {
          explodeProjectile(room, proj);
          remove = true;
        } else {
          remove = true;
        }
      }

      // Check player collisions
      if (!remove) {
        for (const p of room.players.values()) {
          if (!p.alive) continue;
          if (p.id === proj.ownerId && (proj.weapon === 'mine' ? proj.life > 12.6 : true)) continue;
          const dist = Math.hypot(p.x - proj.x, p.y + 1.0 - proj.y, p.z - proj.z);
          const hitRad = proj.weapon === 'mine' ? 2.8 : 2.35;
          if (dist < hitRad) {
            if (proj.weapon === 'autocannon') {
              const spd = Math.max(1, Math.hypot(proj.vx, proj.vz));
              applyDamageToPlayer(
                room,
                p,
                proj.ownerId,
                proj.damage,
                'Autocannon',
                (proj.vx / spd) * 4,
                1.2,
                (proj.vz / spd) * 4
              );
              remove = true;
              hit = true;
            } else {
              explodeProjectile(room, proj);
              remove = true;
              hit = true;
            }
            break;
          }
        }
      }

      // Check drone collisions
      if (!remove && !hit) {
        for (const d of room.drones.values()) {
          if (!d.alive) continue;
          const dist = Math.hypot(d.x - proj.x, d.y - proj.y, d.z - proj.z);
          if (dist < 2.2) {
            if (proj.weapon === 'autocannon') {
              applyDamageToDrone(room, d, proj.ownerId, proj.damage, 'Autocannon', 0, 0, 0);
              remove = true;
            } else {
              explodeProjectile(room, proj);
              remove = true;
            }
            break;
          }
        }
      }

      if (remove) {
        room.projectiles.delete(pid);
      }
    }

    // Broadcast authoritative room snapshot
    broadcastRoom(room, {
      type: 'state_snapshot',
      players: Array.from(room.players.values()).map(serializePlayer),
      projectiles: Array.from(room.projectiles.values()).map((pr) => ({
        id: pr.id,
        ownerId: pr.ownerId,
        weapon: pr.weapon,
        x: pr.x,
        y: pr.y,
        z: pr.z,
        vx: pr.vx,
        vy: pr.vy,
        vz: pr.vz,
        life: pr.life,
      })),
      pickups: Array.from(room.pickups.values()),
      drones: Array.from(room.drones.values()).map((d) => ({
        id: d.id,
        label: d.label,
        x: d.x,
        y: d.y,
        z: d.z,
        yaw: d.yaw,
        hp: Math.round(d.hp),
        maxHp: d.maxHp,
        alive: d.alive,
        hitFlash: d.hitFlash,
      })),
      serverTime: now,
    });
  }
}

setInterval(tickRooms, 1000 / TICK_RATE);

async function startServer() {
  const app = express();
  app.use(express.json());

  // Allow direct LAN / ZeroTier / Android WebView probes to unauthenticated discovery endpoints
  const allowDiscoveryCors = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };

  app.options('/api/health', allowDiscoveryCors);
  app.get('/api/health', allowDiscoveryCors, (_req, res) => {
    const netInfo = getServerNetInfo();
    res.json({ ok: true, rooms: rooms.size, clients: allSockets.size, ...netInfo });
  });

  app.options('/api/rooms', allowDiscoveryCors);
  app.get('/api/rooms', allowDiscoveryCors, (_req, res) => {
    const netInfo = getServerNetInfo();
    res.json({ rooms: listRooms(), ...netInfo });
  });

  const server = http.createServer(app);

  // WebSocket server bound with the HTTP server on 0.0.0.0:<PORT> at /ws
  // No origin restrictions so ZeroTier/VPN IPs and Capacitor WebViews connect directly.
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
    perMessageDeflate: false,
  });

  const aliveSockets = new WeakMap<WebSocket, boolean>();
  const wsHeartbeat = setInterval(() => {
    for (const ws of allSockets.values()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (aliveSockets.get(ws) === false) {
        ws.terminate();
        continue;
      }
      aliveSockets.set(ws, false);
      try {
        ws.ping();
      } catch {
        // ignore closed sockets
      }
    }
  }, 15000);
  wss.on('close', () => clearInterval(wsHeartbeat));

  wss.on('connection', (ws: WebSocket) => {
    const playerId = nextId('pl');
    allSockets.set(playerId, ws);
    aliveSockets.set(ws, true);
    ws.on('pong', () => {
      aliveSockets.set(ws, true);
    });

    sendJson(ws, { type: 'welcome', playerId, rooms: listRooms(), serverInfo: getServerNetInfo() });

    ws.on('message', (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(data)) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', t: msg.t });
        return;
      }

      if (msg.type === 'list_rooms') {
        sendJson(ws, { type: 'room_list', rooms: listRooms() });
        return;
      }

      if (msg.type === 'create_room') {
        const mode: GameModeId =
          msg.mode === 'freeroam' || msg.mode === 'deathmatch' || msg.mode === 'derby' ? msg.mode : 'deathmatch';
        const room = createRoom(
          msg.name || 'LAN Room',
          mode,
          msg.maxPlayers || 8,
          undefined,
          false,
          msg.mapId || 'rooftops',
          msg.playerName || 'Host',
          playerId,
          msg.customMapId,
          msg.customMapName
        );
        joinRoom(ws, playerId, room, msg.playerName, msg.vehicle);
        return;
      }

      if (msg.type === 'join_room') {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'room_error', message: `Sala "${code}" no encontrada.` });
          return;
        }
        joinRoom(ws, playerId, room, msg.playerName, msg.vehicle);
        return;
      }

      if (msg.type === 'leave_room') {
        leaveCurrentRoom(playerId);
        return;
      }

      const code = clientRoom.get(playerId);
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      const player = room.players.get(playerId);
      if (!player) return;

      if (msg.type === 'room_set_map') {
        if (room.hostId && room.hostId !== playerId) return;
        const safeMap = VALID_MAPS.has(msg.mapId) ? msg.mapId : room.mapId;
        room.mapId = safeMap;
        room.customMapId = msg.customMapId ? String(msg.customMapId).slice(0, 64) : undefined;
        room.customMapName = msg.customMapName ? String(msg.customMapName).slice(0, 48) : undefined;
        broadcastRoom(room, {
          type: 'room_map_change',
          mapId: room.mapId,
          customMapId: room.customMapId,
          customMapName: room.customMapName,
        });
        broadcastRoomList();
        return;
      }

      if (msg.type === 'update_profile') {
        player.name = sanitizeName(msg.playerName);
        const nextVehicle = sanitizeVehicle(msg.vehicle);
        const prevMax = player.maxHp;
        const nextMax = CHASSIS_CATALOG[nextVehicle.chassis].maxHp;
        player.vehicle = nextVehicle;
        player.maxHp = nextMax;
        player.hp = Math.min(nextMax, Math.round((player.hp / Math.max(1, prevMax)) * nextMax));
        return;
      }

      if (msg.type === 'player_state') {
        if (!player.alive) return;
        const clamp = (v: number, lim: number) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
        player.x = clamp(msg.x, ARENA_LIMIT + 4);
        player.y = clamp(msg.y, 45);
        player.z = clamp(msg.z, ARENA_LIMIT + 4);
        player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
        player.pitch = clamp(msg.pitch, 1.2);
        player.roll = clamp(msg.roll, 1.2);
        player.vx = clamp(msg.vx, 90);
        player.vy = clamp(msg.vy, 60);
        player.vz = clamp(msg.vz, 90);
        player.steer = clamp(msg.steer, 1);
        player.speed = clamp(msg.speed, 90);
        player.nitro = Math.max(0, Math.min(100, Number.isFinite(msg.nitro) ? msg.nitro : player.nitro));
        player.boostActive = Boolean(msg.boostActive);
        player.onFoot = Boolean(msg.onFoot);
        player.stance = msg.stance === 'crouch' || msg.stance === 'slide' ? msg.stance : 'stand';
        if (
          msg.animState === 'idle' ||
          msg.animState === 'walk' ||
          msg.animState === 'sprint' ||
          msg.animState === 'slide' ||
          msg.animState === 'jump_anticipation' ||
          msg.animState === 'jump' ||
          msg.animState === 'fall' ||
          msg.animState === 'land' ||
          msg.animState === 'mantle'
        ) {
          player.animState = msg.animState;
        }
        if (msg.weaponId === 'rifle' || msg.weaponId === 'shotgun' || msg.weaponId === 'smg') {
          player.weaponId = msg.weaponId;
        }
        if (typeof msg.isGrounded === 'boolean') player.isGrounded = msg.isGrounded;
        if (typeof msg.isAiming === 'boolean') player.isAiming = msg.isAiming;
        if (typeof msg.isReloading === 'boolean') player.isReloading = msg.isReloading;
        if (typeof msg.isGrappling === 'boolean') player.isGrappling = msg.isGrappling;
        if (typeof msg.grappleAx === 'number' && Number.isFinite(msg.grappleAx)) player.grappleAx = clamp(msg.grappleAx, ARENA_LIMIT + 40);
        if (typeof msg.grappleAy === 'number' && Number.isFinite(msg.grappleAy)) player.grappleAy = clamp(msg.grappleAy, 80);
        if (typeof msg.grappleAz === 'number' && Number.isFinite(msg.grappleAz)) player.grappleAz = clamp(msg.grappleAz, ARENA_LIMIT + 40);
        if (typeof msg.firePulse === 'number' && Number.isFinite(msg.firePulse)) {
          player.firePulse = Math.max(0, Math.floor(msg.firePulse));
        }
        return;
      }

      if (msg.type === 'fire') {
        if (!player.alive) return;
        const now = Date.now();
        const overcharged = now < player.overchargeUntil;

        if (msg.weapon === 'mine') {
          if (now - player.lastMineAt < 1800) return;
          player.lastMineAt = now;
          const id = nextId('mn');
          room.projectiles.set(id, {
            id,
            ownerId: player.id,
            weapon: 'mine',
            x: player.x,
            y: Math.max(0.35, player.y + 0.35),
            z: player.z,
            vx: 0,
            vy: 0,
            vz: 0,
            life: 14,
            damage: overcharged ? 75 : 58,
            radius: 7.5,
          });
          return;
        }

        const weaponId: WeaponId =
          msg.weapon === 'autocannon' || msg.weapon === 'rockets' || msg.weapon === 'mortar'
            ? msg.weapon
            : player.vehicle.weapon;
        const spec = WEAPON_CATALOG[weaponId];
        const minCd = spec.cooldown * (overcharged ? 0.65 : 0.9) * 1000;
        if (now - player.lastFireAt < minCd) return;
        player.lastFireAt = now;

        const len = Math.max(0.001, Math.hypot(msg.dx, msg.dy, msg.dz));
        const dx = msg.dx / len;
        const dy = msg.dy / len;
        const dz = msg.dz / len;
        const id = nextId('pr');
        room.projectiles.set(id, {
          id,
          ownerId: player.id,
          weapon: weaponId,
          x: Number.isFinite(msg.x) ? msg.x : player.x,
          y: Number.isFinite(msg.y) ? msg.y : player.y + 1.8,
          z: Number.isFinite(msg.z) ? msg.z : player.z,
          vx: dx * spec.speed,
          vy: weaponId === 'mortar' ? dy * spec.speed + 12 : dy * spec.speed,
          vz: dz * spec.speed,
          life: spec.life,
          damage: spec.damage * (overcharged ? 1.35 : 1),
          radius: spec.radius,
        });
        return;
      }

      if (msg.type === 'pvp_hit') {
        if (!player.alive) return;
        const target = room.players.get(msg.targetId);
        if (!target || !target.alive || target.id === player.id) return;
        // Validación básica de rango/cadencia y daño máximo permitido por arma FFA
        const maxDmg = msg.weaponId === 'shotgun' ? 165 : msg.weaponId === 'rifle' ? 185 : 30;
        const dmg = Math.max(1, Math.min(maxDmg, Number(msg.damage) || 0));
        const cause = msg.weaponId === 'shotgun' ? 'ESCOPETA' : msg.weaponId === 'smg' ? 'SMG' : 'SNIPER';
        applyDamageToPlayer(
          room,
          target,
          player.id,
          dmg,
          cause,
          Number(msg.ix) || 0,
          Number(msg.iy) || 0,
          Number(msg.iz) || 0,
          Boolean(msg.headshot),
          Number(msg.fromX) || player.x,
          Number(msg.fromY) || player.y + 1.3,
          Number(msg.fromZ) || player.z
        );
        return;
      }

      if (msg.type === 'asset_announce') {
        const assetId = String(msg.assetId || '').slice(0, 64);
        const name = String(msg.name || 'asset.glb').slice(0, 64);
        if (!assetId) return;
        if (msg.assetKind === 'skin') {
          player.skinId = assetId;
          player.skinName = name;
        }
        broadcastRoom(
          room,
          {
            type: 'asset_announce',
            assetKind: msg.assetKind === 'map' ? 'map' : 'skin',
            assetId,
            ownerId: player.id,
            ownerName: player.name,
            name,
            totalBytes: Math.max(0, Math.min(20_000_000, Number(msg.totalBytes) || 0)),
            totalChunks: Math.max(1, Math.min(2000, Number(msg.totalChunks) || 1)),
          },
          player.id
        );
        return;
      }

      if (msg.type === 'asset_request') {
        const target = msg.ownerId ? room.players.get(msg.ownerId) : undefined;
        const payload: ServerMessage = {
          type: 'asset_request',
          assetKind: msg.assetKind === 'map' ? 'map' : 'skin',
          assetId: String(msg.assetId || '').slice(0, 64),
          requesterId: player.id,
          missingChunks: Array.isArray(msg.missingChunks) ? msg.missingChunks.slice(0, 64) : undefined,
        };
        if (target && target.socket.readyState === WebSocket.OPEN) {
          sendJson(target.socket, payload);
        } else {
          broadcastRoom(room, payload, player.id);
        }
        return;
      }

      if (msg.type === 'asset_chunk') {
        if (typeof msg.data !== 'string' || msg.data.length > 120_000) return;
        const payload: ServerMessage = {
          type: 'asset_chunk',
          assetKind: msg.assetKind === 'map' ? 'map' : 'skin',
          assetId: String(msg.assetId || '').slice(0, 64),
          ownerId: player.id,
          chunkIndex: Math.max(0, Number(msg.chunkIndex) || 0),
          totalChunks: Math.max(1, Math.min(2000, Number(msg.totalChunks) || 1)),
          data: msg.data,
        };
        if (msg.targetId) {
          const target = room.players.get(msg.targetId);
          if (target && target.socket.readyState === WebSocket.OPEN) {
            sendJson(target.socket, payload);
          }
        } else {
          broadcastRoom(room, payload, player.id);
        }
        return;
      }

      if (msg.type === 'ram_hit') {
        if (!player.alive) return;
        const dmg = Math.max(0, Math.min(65, Number(msg.damage) || 0));
        if (msg.isDrone) {
          const drone = room.drones.get(msg.targetId);
          if (drone && drone.alive) {
            applyDamageToDrone(room, drone, player.id, dmg, 'Ram', msg.ix || 0, msg.iy || 0, msg.iz || 0);
          }
        } else {
          const target = room.players.get(msg.targetId);
          if (target && target.alive && target.id !== player.id) {
            applyDamageToPlayer(room, target, player.id, dmg, 'Ram', msg.ix || 0, msg.iy || 0, msg.iz || 0);
          }
        }
        return;
      }

      if (msg.type === 'pickup_claim') {
        if (!player.alive) return;
        const pk = room.pickups.get(msg.pickupId);
        if (!pk || !pk.active) return;
        if (Math.hypot(player.x - pk.x, player.z - pk.z) > 6.5) return;
        pk.active = false;
        pk.respawnAt = Date.now() + 12000;
        if (pk.type === 'repair') {
          player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.45));
        } else if (pk.type === 'nitro') {
          player.nitro = 100;
        } else {
          player.overchargeUntil = Date.now() + 10000;
          player.score += 15;
        }
        broadcastRoom(room, {
          type: 'pickup_event',
          pickupId: pk.id,
          playerId: player.id,
          pickupType: pk.type,
        });
        return;
      }

      if (msg.type === 'request_respawn') {
        const spawn = pickSpawn(Math.floor(Math.random() * SPAWN_POINTS.length));
        player.alive = true;
        player.hp = player.maxHp;
        player.nitro = 100;
        player.x = spawn.x;
        player.y = 0;
        player.z = spawn.z;
        player.yaw = spawn.yaw;
        player.vx = 0;
        player.vy = 0;
        player.vz = 0;
        player.speed = 0;
        player.respawnTimer = 0;
        player.spawnProtectedUntil = Date.now() + SPAWN_PROTECT_MS;
      }
    });

    ws.on('close', () => {
      scheduleDisconnectCleanup(playerId);
      allSockets.delete(playerId);
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, HOST, () => {
    const info = getServerNetInfo();
    console.log(`Torque Bay server listening on http://${HOST}:${PORT}`);
    if (info.interfaces.length > 0) {
      for (const iface of info.interfaces) {
        const tag = iface.kind === 'zerotier' ? 'ZeroTier' : iface.kind === 'vpn' ? 'VPN' : iface.kind.toUpperCase();
        console.log(`  [${tag}] ${iface.name}: ws://${iface.address}:${PORT}/ws`);
      }
    } else {
      console.log(`  [LOCAL] ws://${PRIMARY_LAN_IP}:${PORT}/ws`);
    }
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
