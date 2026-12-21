export type VehicleChassisId = 'strider' | 'bison' | 'viper' | 'titan';
export type SpoilerId = 'none' | 'lip' | 'gt' | 'twin';
export type WeaponId = 'autocannon' | 'rockets' | 'mortar';
export type WheelStyleId = 'alloy' | 'offroad' | 'deepdish';
export type PaintFinishId = 'gloss' | 'metallic' | 'matte';
export type GameModeId = 'freeroam' | 'deathmatch' | 'derby';
export type CharacterId = 'ninja' | 'ghost' | 'roze';

export interface VehicleConfig {
  chassis: VehicleChassisId;
  paintColor: string;
  accentColor: string;
  finish: PaintFinishId;
  spoiler: SpoilerId;
  weapon: WeaponId;
  wheels: WheelStyleId;
  underglowColor: string; // '' for off
  // [Ninja] Colores personalizables del personaje (opcionales para compatibilidad)
  characterId?: CharacterId;
  ninjaSuitColor?: string;
  ninjaBeltColor?: string;
  ninjaSkinColor?: string;
  ninjaBladeColor?: string;
  ninjaHairColor?: string;
  ninjaMaskColor?: string;
  ninjaEyeColor?: string;
  auraColor?: string;
  auraIntensity?: number;
  auraThickness?: number;
  auraOnSlide?: boolean;
  auraOnJump?: boolean;
  grappleColor?: string;
}

export interface ChassisStats {
  id: VehicleChassisId;
  name: string;
  role: string;
  maxSpeed: number;
  accel: number;
  turnSpeed: number;
  maxHp: number;
  mass: number;
  radius: number;
  length: number;
  width: number;
}

export const CHASSIS_CATALOG: Record<VehicleChassisId, ChassisStats> = {
  strider: {
    id: 'strider',
    name: 'Strider GT',
    role: 'Street Coupe',
    maxSpeed: 39,
    accel: 32,
    turnSpeed: 2.55,
    maxHp: 120,
    mass: 1.0,
    radius: 2.1,
    length: 4.35,
    width: 2.02,
  },
  viper: {
    id: 'viper',
    name: 'Viper XR',
    role: 'Interceptor',
    maxSpeed: 45,
    accel: 38,
    turnSpeed: 2.75,
    maxHp: 95,
    mass: 0.88,
    radius: 2.05,
    length: 4.5,
    width: 2.08,
  },
  bison: {
    id: 'bison',
    name: 'Bison 4x4',
    role: 'All-Terrain',
    maxSpeed: 35,
    accel: 29,
    turnSpeed: 2.25,
    maxHp: 165,
    mass: 1.45,
    radius: 2.35,
    length: 4.65,
    width: 2.22,
  },
  titan: {
    id: 'titan',
    name: 'Titan Rig',
    role: 'Heavy Brawler',
    maxSpeed: 31,
    accel: 24,
    turnSpeed: 1.95,
    maxHp: 210,
    mass: 2.0,
    radius: 2.55,
    length: 5.1,
    width: 2.36,
  },
};

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  cooldown: number;
  damage: number;
  speed: number;
  radius: number;
  life: number;
  ammoNote: string;
}

export const WEAPON_CATALOG: Record<WeaponId, WeaponSpec> = {
  autocannon: {
    id: 'autocannon',
    name: 'Twin Autocannon',
    cooldown: 0.14,
    damage: 11,
    speed: 96,
    radius: 1.2,
    life: 1.35,
    ammoNote: 'Rapid kinetic',
  },
  rockets: {
    id: 'rockets',
    name: 'Rocket Pod',
    cooldown: 0.82,
    damage: 38,
    speed: 62,
    radius: 6.0,
    life: 2.2,
    ammoNote: 'Splash blast',
  },
  mortar: {
    id: 'mortar',
    name: 'Arc Mortar',
    cooldown: 1.15,
    damage: 52,
    speed: 44,
    radius: 8.5,
    life: 2.5,
    ammoNote: 'Heavy lob',
  },
};

export const PAINT_SWATCHES = [
  { name: 'Vermilion', hex: '#e6392e' },
  { name: 'Solar Amber', hex: '#f5821f' },
  { name: 'Cobalt', hex: '#2563eb' },
  { name: 'Arctic White', hex: '#f1f5f9' },
  { name: 'Graphite', hex: '#334155' },
  { name: 'Volt Lime', hex: '#84cc16' },
  { name: 'Lagoon', hex: '#0d9488' },
  { name: 'Burgundy', hex: '#9f1239' },
];

export const ACCENT_SWATCHES = [
  { name: 'Clean White', hex: '#f8fafc' },
  { name: 'Carbon', hex: '#1e293b' },
  { name: 'Racing Gold', hex: '#eab308' },
  { name: 'Signal Orange', hex: '#ff6a1a' },
  { name: 'Ice Blue', hex: '#38bdf8' },
  { name: 'Crimson', hex: '#dc2626' },
];

export const UNDERGLOW_SWATCHES = [
  { name: 'Off', hex: '' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Cyan', hex: '#06b6d4' },
  { name: 'Orange', hex: '#ff5500' },
  { name: 'Lime', hex: '#84cc16' },
  { name: 'White', hex: '#e2e8f0' },
];

export const NINJA_SUIT_SWATCHES = [
  { name: 'Negro Sombra', hex: '#191d24' },
  { name: 'Carmesí', hex: '#b91c1c' },
  { name: 'Azul Noche', hex: '#1d4ed8' },
  { name: 'Blanco Nieve', hex: '#e2e8f0' },
  { name: 'Verde Jade', hex: '#047857' },
  { name: 'Violeta', hex: '#6d28d9' },
  { name: 'Grafito', hex: '#475569' },
  { name: 'Ámbar', hex: '#d97706' },
];

export const NINJA_BELT_SWATCHES = [
  { name: 'Rojo Dojo', hex: '#dc2626' },
  { name: 'Oro', hex: '#eab308' },
  { name: 'Cian', hex: '#06b6d4' },
  { name: 'Naranja', hex: '#ff6a1a' },
  { name: 'Blanco', hex: '#f8fafc' },
  { name: 'Lima', hex: '#84cc16' },
  { name: 'Rosa', hex: '#ec4899' },
  { name: 'Negro', hex: '#1e293b' },
];

export const NINJA_SKIN_SWATCHES = [
  { name: 'Claro', hex: '#ffe2cc' },
  { name: 'Durazno', hex: '#ffd1b3' },
  { name: 'Trigueño', hex: '#e0a97d' },
  { name: 'Bronce', hex: '#b87a52' },
  { name: 'Oscuro', hex: '#7a4b32' },
];

export const NINJA_BLADE_SWATCHES = [
  { name: 'Acero', hex: '#cbd5e1' },
  { name: 'Oro', hex: '#fbbf24' },
  { name: 'Hielo', hex: '#38bdf8' },
  { name: 'Obsidiana', hex: '#334155' },
  { name: 'Esmeralda', hex: '#34d399' },
];

export const NINJA_HAIR_SWATCHES = [
  { name: 'Plata Espiga', hex: '#c8c5bf' },
  { name: 'Negro Azabache', hex: '#1e222a' },
  { name: 'Naranja Fuego', hex: '#ea580c' },
  { name: 'Blanco Nieve', hex: '#f1f5f9' },
  { name: 'Rubio Dorado', hex: '#eab308' },
  { name: 'Azul Hielo', hex: '#38bdf8' },
  { name: 'Carmesí', hex: '#dc2626' },
  { name: 'Violeta', hex: '#9333ea' },
];

export const NINJA_MASK_SWATCHES = [
  { name: 'Carbón', hex: '#2e3338' },
  { name: 'Azul Pizarra', hex: '#334155' },
  { name: 'Negro Puro', hex: '#111827' },
  { name: 'Vino', hex: '#7f1d1d' },
  { name: 'Verde Bosque', hex: '#14532d' },
  { name: 'Gris Claro', hex: '#94a3b8' },
];

export const NINJA_EYE_SWATCHES = [
  { name: 'Azul Chibi', hex: '#2d96d6' },
  { name: 'Esmeralda', hex: '#10b981' },
  { name: 'Ámbar', hex: '#f59e0b' },
  { name: 'Carmesí', hex: '#ef4444' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Gris Tormenta', hex: '#64748b' },
];

export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
  chassis: 'strider',
  paintColor: '#e6392e',
  accentColor: '#f8fafc',
  finish: 'metallic',
  spoiler: 'gt',
  weapon: 'rockets',
  wheels: 'alloy',
  underglowColor: '#ff5500',
  ninjaSuitColor: '#46392e',
  ninjaBeltColor: '#f07c24',
  ninjaSkinColor: '#cf956f',
  ninjaBladeColor: '#cbd5e1',
  ninjaHairColor: '#c8c5bf',
  ninjaMaskColor: '#2e3338',
  ninjaEyeColor: '#2d96d6',
  auraColor: '#22d3ee',
  auraIntensity: 1.15,
  auraThickness: 1.05,
  auraOnSlide: true,
  auraOnJump: true,
  grappleColor: '#38bdf8',
};

export interface PlayerNetState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  vx: number;
  vy: number;
  vz: number;
  steer: number;
  speed: number;
  hp: number;
  maxHp: number;
  nitro: number;
  alive: boolean;
  respawnTimer: number;
  kills: number;
  deaths: number;
  score: number;
  boostActive: boolean;
  onFoot?: boolean;
  stance?: 'stand' | 'crouch' | 'slide';
  animState?: 'idle' | 'walk' | 'sprint' | 'slide' | 'jump_anticipation' | 'jump' | 'fall' | 'land' | 'mantle';
  weaponId?: 'rifle' | 'shotgun' | 'smg';
  isGrounded?: boolean;
  isAiming?: boolean;
  isReloading?: boolean;
  isGrappling?: boolean;
  grappleAx?: number;
  grappleAy?: number;
  grappleAz?: number;
  firePulse?: number;
  spawnProtected?: boolean;
  skinId?: string;
  skinName?: string;
  disconnecting?: boolean;
  vehicle: VehicleConfig;
}

export interface ProjectileNetState {
  id: string;
  ownerId: string;
  weapon: WeaponId | 'mine';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export interface PickupNetState {
  id: string;
  type: 'repair' | 'nitro' | 'overcharge';
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnAt: number;
}

export interface DroneNetState {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlash: number;
}

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
  kind: 'zerotier' | 'vpn' | 'lan' | 'other';
}

export interface ServerNetInfo {
  host: string;
  port: number;
  primaryIp: string;
  zeroTierIp?: string;
  lanIps: string[];
  interfaces: NetworkInterfaceInfo[];
}

export interface RoomSummary {
  code: string;
  name: string;
  mode: GameModeId;
  mapId?: string;
  customMapId?: string;
  customMapName?: string;
  hostName?: string;
  hostIp?: string;
  zeroTierIp?: string;
  playerCount: number;
  maxPlayers: number;
  createdAt: number;
}

export interface KillFeedEntry {
  id: string;
  killerName: string;
  victimName: string;
  cause: string;
  ts: number;
}

export type ClientMessage =
  | { type: 'list_rooms' }
  | { type: 'create_room'; name: string; mode: GameModeId; mapId?: string; customMapId?: string; customMapName?: string; maxPlayers: number; playerName: string; vehicle: VehicleConfig }
  | { type: 'room_set_map'; mapId: string; customMapId?: string; customMapName?: string }
  | { type: 'join_room'; code: string; playerName: string; vehicle: VehicleConfig }
  | { type: 'leave_room' }
  | { type: 'update_profile'; playerName: string; vehicle: VehicleConfig }
  | {
      type: 'player_state';
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      roll: number;
      vx: number;
      vy: number;
      vz: number;
      steer: number;
      speed: number;
      nitro: number;
      boostActive: boolean;
      onFoot?: boolean;
      stance?: 'stand' | 'crouch' | 'slide';
      animState?: 'idle' | 'walk' | 'sprint' | 'slide' | 'jump_anticipation' | 'jump' | 'fall' | 'land' | 'mantle';
      weaponId?: 'rifle' | 'shotgun' | 'smg';
      isGrounded?: boolean;
      isAiming?: boolean;
      isReloading?: boolean;
      isGrappling?: boolean;
      grappleAx?: number;
      grappleAy?: number;
      grappleAz?: number;
      firePulse?: number;
    }
  | { type: 'fire'; weapon: WeaponId | 'mine'; x: number; y: number; z: number; dx: number; dy: number; dz: number }
  | {
      type: 'pvp_hit';
      targetId: string;
      weaponId: 'rifle' | 'shotgun' | 'smg';
      damage: number;
      headshot: boolean;
      ix: number;
      iy: number;
      iz: number;
      fromX: number;
      fromY: number;
      fromZ: number;
    }
  | { type: 'ram_hit'; targetId: string; isDrone: boolean; damage: number; ix: number; iy: number; iz: number }
  | { type: 'pickup_claim'; pickupId: string }
  | { type: 'request_respawn' }
  | {
      type: 'asset_announce';
      assetKind: 'skin' | 'map';
      assetId: string;
      name: string;
      totalBytes: number;
      totalChunks: number;
    }
  | {
      type: 'asset_request';
      assetKind: 'skin' | 'map';
      assetId: string;
      ownerId?: string;
      missingChunks?: number[];
    }
  | {
      type: 'asset_chunk';
      assetKind: 'skin' | 'map';
      assetId: string;
      chunkIndex: number;
      totalChunks: number;
      data: string; // base64 slice
      targetId?: string;
    }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; rooms: RoomSummary[]; serverInfo?: ServerNetInfo }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'joined_room'; room: RoomSummary; players: PlayerNetState[]; pickups: PickupNetState[]; drones: DroneNetState[]; projectiles: ProjectileNetState[]; killFeed: KillFeedEntry[] }
  | { type: 'room_error'; message: string }
  | { type: 'state_snapshot'; players: PlayerNetState[]; projectiles: ProjectileNetState[]; pickups: PickupNetState[]; drones: DroneNetState[]; serverTime: number }
  | { type: 'explosion'; x: number; y: number; z: number; radius: number; cause: string; ownerId: string }
  | { type: 'damage_event'; targetId: string; attackerId: string; amount: number; isDrone: boolean; killed: boolean; headshot?: boolean; ix: number; iy: number; iz: number; fromX?: number; fromY?: number; fromZ?: number }
  | { type: 'pickup_event'; pickupId: string; playerId: string; pickupType: 'repair' | 'nitro' | 'overcharge' }
  | { type: 'kill_feed'; entry: KillFeedEntry }
  | { type: 'player_joined'; player: PlayerNetState }
  | { type: 'player_left'; playerId: string; reason?: 'leave' | 'timeout' }
  | { type: 'player_disconnecting'; playerId: string; graceSeconds: number }
  | { type: 'room_map_change'; mapId: string; customMapId?: string; customMapName?: string }
  | {
      type: 'asset_announce';
      assetKind: 'skin' | 'map';
      assetId: string;
      ownerId: string;
      ownerName: string;
      name: string;
      totalBytes: number;
      totalChunks: number;
    }
  | {
      type: 'asset_request';
      assetKind: 'skin' | 'map';
      assetId: string;
      requesterId: string;
      missingChunks?: number[];
    }
  | {
      type: 'asset_chunk';
      assetKind: 'skin' | 'map';
      assetId: string;
      ownerId: string;
      chunkIndex: number;
      totalChunks: number;
      data: string;
    }
  | { type: 'pong'; t: number };

export const ARENA_HALF_SIZE = 132;
