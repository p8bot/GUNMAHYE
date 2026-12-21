/**
 * settingsStore.ts
 * Persistencia en localStorage del HUD táctil 100% móvil.
 * Guarda la posición (x, y) en PORCENTAJE de la pantalla (0..100), escala (0.5..1.8),
 * opacidad (0.2..1.0) y visibilidad para cada control independiente.
 */

import type { CharacterId } from '../../shared/protocol';
import type { MapId } from '../world/mapDefs';
import type { AnimRigColors } from './animRig';
import { VALID_CHARACTER_IDS } from './characterCatalog';
import type { PlayerWeaponId } from './weaponSystem';

export type HudControlId =
  | 'joystick'
  | 'fire'
  | 'ads'
  | 'slide'
  | 'jump'
  | 'reload'
  | 'grapple'
  | 'weapons'
  | 'pause'
  | 'kills'
  | 'fps'
  | 'minimap'
  | 'state_badge';

export interface HudControlConfig {
  x: number;       // centro X en % del ancho de pantalla (0..100)
  y: number;       // centro Y en % del alto de pantalla (0..100)
  scale: number;   // 0.35 .. 2.2
  opacity: number; // 0.2 .. 1.0
  visible: boolean;
}

export type HudLayout = Record<HudControlId, HudControlConfig>;

export interface HudControlMeta {
  id: HudControlId;
  label: string;
  description?: string;
  baseWidth: number;  // px base a escala 1.0 (solo para limitar bordes seguros)
  baseHeight: number; // px base a escala 1.0
  optional: boolean;  // si false (Pausa), siempre permanece visible para no bloquear el menú
}

export const HUD_MIN_SCALE = 0.35;
export const HUD_MAX_SCALE = 2.2;

export const HUD_CONTROL_META: Record<HudControlId, HudControlMeta> = {
  joystick: { id: 'joystick', label: 'Joystick', baseWidth: 128, baseHeight: 128, optional: true },
  fire: { id: 'fire', label: 'Disparar', baseWidth: 84, baseHeight: 84, optional: true },
  ads: { id: 'ads', label: 'Apuntar (ADS)', baseWidth: 58, baseHeight: 58, optional: true },
  slide: { id: 'slide', label: 'Slide / Agachar', baseWidth: 58, baseHeight: 58, optional: true },
  jump: { id: 'jump', label: 'Saltar', baseWidth: 58, baseHeight: 58, optional: true },
  reload: { id: 'reload', label: 'Recargar', baseWidth: 48, baseHeight: 48, optional: true },
  grapple: { id: 'grapple', label: 'Gancho', baseWidth: 58, baseHeight: 58, optional: true },
  weapons: { id: 'weapons', label: 'Selector de armas', baseWidth: 260, baseHeight: 40, optional: true },
  pause: { id: 'pause', label: 'Pausa', baseWidth: 74, baseHeight: 36, optional: false },
  kills: { id: 'kills', label: 'Contador de Kills', baseWidth: 120, baseHeight: 30, optional: true },
  fps: { id: 'fps', label: 'Indicador FPS', baseWidth: 92, baseHeight: 28, optional: true },
  minimap: { id: 'minimap', label: 'Minimapa Radar', baseWidth: 112, baseHeight: 112, optional: true },
  state_badge: {
    id: 'state_badge',
    label: 'Estado / Velocidad',
    description: 'Muestra tu estado físico (IDLE, WALK, SPRINT, SLIDE, JUMP) y velocidad actual en m/s.',
    baseWidth: 122,
    baseHeight: 28,
    optional: true,
  },
};

export const HUD_CONTROL_ORDER: HudControlId[] = [
  'joystick',
  'fire',
  'ads',
  'slide',
  'jump',
  'reload',
  'grapple',
  'weapons',
  'pause',
  'kills',
  'fps',
  'minimap',
  'state_badge',
];

const STORAGE_KEY = 'torque_bay_hud_layout_v1';
const HUD_PROFILES_KEY = 'torque_bay_hud_profiles_v1';

export interface HudProfile {
  id: string;
  name: string;
  layout: HudLayout;
  updatedAt: number;
}

export const DEFAULT_HUD_LAYOUT: HudLayout = {
  joystick: { x: 14, y: 74, scale: 1.0, opacity: 0.9, visible: true },
  fire: { x: 89, y: 78, scale: 1.04, opacity: 0.95, visible: true },
  jump: { x: 90, y: 53, scale: 1.0, opacity: 0.92, visible: true },
  ads: { x: 76, y: 58, scale: 1.0, opacity: 0.92, visible: true },
  slide: { x: 76, y: 81, scale: 1.0, opacity: 0.92, visible: true },
  reload: { x: 82, y: 38, scale: 0.96, opacity: 0.9, visible: true },
  grapple: { x: 65, y: 71, scale: 1.0, opacity: 0.95, visible: true },
  weapons: { x: 50, y: 7.5, scale: 1.0, opacity: 0.95, visible: true },
  pause: { x: 7, y: 7.5, scale: 1.0, opacity: 0.95, visible: true },
  kills: { x: 10, y: 17.5, scale: 1.0, opacity: 0.92, visible: true },
  fps: { x: 84, y: 7.5, scale: 1.0, opacity: 0.9, visible: true },
  minimap: { x: 11, y: 36, scale: 0.95, opacity: 0.92, visible: true },
  state_badge: { x: 82, y: 16, scale: 0.95, opacity: 0.88, visible: true },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function cloneHudLayout(layout: HudLayout): HudLayout {
  const out = {} as HudLayout;
  for (const id of HUD_CONTROL_ORDER) {
    out[id] = { ...(layout[id] ?? DEFAULT_HUD_LAYOUT[id]) };
  }
  return out;
}

/**
 * Limita la posición en % para que el control escalado (hasta 220%) nunca se recorte fuera de la pantalla.
 */
export function clampHudPosition(
  id: HudControlId,
  xPct: number,
  yPct: number,
  scale: number,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  const meta = HUD_CONTROL_META[id];
  const vw = Math.max(320, viewportW);
  const vh = Math.max(240, viewportH);
  const safePadPx = 4;
  const halfWPct = ((meta.baseWidth * scale) * 0.5 + safePadPx) / vw * 100;
  const halfHPct = ((meta.baseHeight * scale) * 0.5 + safePadPx) / vh * 100;

  const minX = Math.min(50, Math.max(1.5, halfWPct));
  const maxX = Math.max(50, Math.min(98.5, 100 - halfWPct));
  const minY = Math.min(50, Math.max(1.5, halfHPct));
  const maxY = Math.max(50, Math.min(98.5, 100 - halfHPct));

  return {
    x: Number(clamp(xPct, minX, maxX).toFixed(2)),
    y: Number(clamp(yPct, minY, maxY).toFixed(2)),
  };
}

function sanitizeControl(id: HudControlId, raw: unknown): HudControlConfig {
  const fallback = DEFAULT_HUD_LAYOUT[id];
  const meta = HUD_CONTROL_META[id];
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Partial<HudControlConfig>;

  const scale =
    typeof obj.scale === 'number' && Number.isFinite(obj.scale)
      ? clamp(obj.scale, HUD_MIN_SCALE, HUD_MAX_SCALE)
      : fallback.scale;
  const opacity =
    typeof obj.opacity === 'number' && Number.isFinite(obj.opacity) ? clamp(obj.opacity, 0.2, 1.0) : fallback.opacity;
  const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? clamp(obj.x, 1, 99) : fallback.x;
  const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? clamp(obj.y, 1, 99) : fallback.y;
  const visible = meta.optional ? (typeof obj.visible === 'boolean' ? obj.visible : fallback.visible) : true;

  return { x, y, scale, opacity, visible };
}

function sanitizeLayout(raw: unknown): HudLayout {
  if (!raw || typeof raw !== 'object') return cloneHudLayout(DEFAULT_HUD_LAYOUT);
  const parsed = raw as Record<string, unknown>;
  const layout = {} as HudLayout;
  for (const id of HUD_CONTROL_ORDER) {
    layout[id] = sanitizeControl(id, parsed[id]);
  }
  return layout;
}

export function loadHudLayout(): HudLayout {
  if (typeof window === 'undefined') return cloneHudLayout(DEFAULT_HUD_LAYOUT);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneHudLayout(DEFAULT_HUD_LAYOUT);
    return sanitizeLayout(JSON.parse(raw));
  } catch {
    return cloneHudLayout(DEFAULT_HUD_LAYOUT);
  }
}

export function saveHudLayout(layout: HudLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota/privacy errors gracefully
  }
}

export function resetHudLayout(): HudLayout {
  const fresh = cloneHudLayout(DEFAULT_HUD_LAYOUT);
  saveHudLayout(fresh);
  return fresh;
}

export function loadHudProfiles(): HudProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HUD_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is HudProfile => Boolean(item && typeof item === 'object' && typeof (item as HudProfile).id === 'string'))
      .map((item) => ({
        id: item.id,
        name: String(item.name || 'Perfil').slice(0, 20),
        layout: sanitizeLayout(item.layout),
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      }))
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function saveHudProfiles(profiles: HudProfile[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HUD_PROFILES_KEY, JSON.stringify(profiles.slice(0, 8)));
  } catch {
    // ignore
  }
}

// ---- Configuración gráfica y presets reales para móviles gama media ----

export type GraphicsPresetId = 'low' | 'medium' | 'high' | 'custom';
export type TextureQualityId = 'low' | 'medium' | 'high';
export type FpsCapOption = 30 | 60 | 90 | 120;

export interface GraphicsSettings {
  preset: GraphicsPresetId;
  resolutionScale: number; // 0.5 .. 1.35
  fpsCap: FpsCapOption;
  shadows: boolean;
  textureQuality: TextureQualityId;
  drawDistance: number;    // 95 .. 320
  particles: boolean;
  postProcessing: boolean;
}

export const GRAPHICS_PRESETS: Record<'low' | 'medium' | 'high', GraphicsSettings> = {
  low: {
    preset: 'low',
    resolutionScale: 0.7,
    fpsCap: 60,
    shadows: false,
    textureQuality: 'low',
    drawDistance: 120,
    particles: false,
    postProcessing: false,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.95,
    fpsCap: 60,
    shadows: true,
    textureQuality: 'medium',
    drawDistance: 210,
    particles: true,
    postProcessing: true,
  },
  high: {
    preset: 'high',
    resolutionScale: 1.15,
    fpsCap: 120,
    shadows: true,
    textureQuality: 'high',
    drawDistance: 300,
    particles: true,
    postProcessing: true,
  },
};

// ---- Servidores favoritos / recientes (ZeroTier / LAN IP:Puerto) ----

export interface FavoriteServer {
  id: string;
  label: string;
  ip: string;
  port: string;
  lastUsed: number;
}

const FAVORITE_SERVERS_KEY = 'torque_bay_favorite_servers_v1';

export function loadFavoriteServers(): FavoriteServer[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITE_SERVERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is FavoriteServer => Boolean(s && typeof s === 'object' && typeof (s as FavoriteServer).ip === 'string'))
      .map((s) => ({
        id: String(s.id || `${s.ip}:${s.port}`),
        label: String(s.label || s.ip).slice(0, 24),
        ip: String(s.ip).trim().slice(0, 80),
        port: String(s.port || '3000').replace(/\D/g, '').slice(0, 5) || '3000',
        lastUsed: typeof s.lastUsed === 'number' ? s.lastUsed : Date.now(),
      }))
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function saveFavoriteServers(list: FavoriteServer[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FAVORITE_SERVERS_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // ignore
  }
}

// ---- Configuración general de la app ----

export type AdsMode = 'toggle' | 'hold';

export interface AppSettings {
  playerName: string;
  lookSensitivity: number; // 0.4 .. 2.0
  muted: boolean;
  defaultWeapon: PlayerWeaponId;
  characterId: CharacterId;
  ninjaColors: AnimRigColors;
  auraColor: string;
  auraIntensity: number; // 0.2 .. 2.0
  auraThickness: number; // 0.5 .. 2.0
  auraOnSlide: boolean;
  auraOnJump: boolean;
  grappleColor: string;
  adsMode: AdsMode;
  mapId: MapId;
  grappleEnabled: boolean;
  grappleCooldown: number; // 0.5 .. 10 segundos
  graphics: GraphicsSettings;
}

const APP_SETTINGS_KEY = 'torque_bay_app_settings_v1';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  playerName: 'Ninja',
  lookSensitivity: 1.0,
  muted: false,
  defaultWeapon: 'rifle',
  characterId: 'ninja',
  ninjaColors: {
    suit: '#46392e',
    belt: '#f07c24',
    skin: '#cf956f',
    blade: '#cbd5e1',
    hair: '#c8c5bf',
    mask: '#2e3338',
    eye: '#2d96d6',
  },
  auraColor: '#22d3ee',
  auraIntensity: 1.15,
  auraThickness: 1.05,
  auraOnSlide: true,
  auraOnJump: true,
  grappleColor: '#38bdf8',
  adsMode: 'toggle',
  mapId: 'rooftops',
  grappleEnabled: true,
  grappleCooldown: 0.5,
  graphics: { ...GRAPHICS_PRESETS.medium },
};

const VALID_MAP_IDS: ReadonlySet<string> = new Set([
  'patio',
  'rooftops',
  'warehouse',
  'skyline',
  'dojo',
  'citadel',
]);

export function loadAppSettings(): AppSettings {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_APP_SETTINGS,
      ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors },
      graphics: { ...DEFAULT_APP_SETTINGS.graphics },
    };
  }
  try {
    const raw = window.localStorage.getItem(APP_SETTINGS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_APP_SETTINGS,
        ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors },
        graphics: { ...DEFAULT_APP_SETTINGS.graphics },
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validWeapon =
      parsed.defaultWeapon === 'shotgun' || parsed.defaultWeapon === 'smg' || parsed.defaultWeapon === 'rifle'
        ? parsed.defaultWeapon
        : DEFAULT_APP_SETTINGS.defaultWeapon;
    const validMap: MapId =
      typeof parsed.mapId === 'string' && VALID_MAP_IDS.has(parsed.mapId)
        ? (parsed.mapId as MapId)
        : DEFAULT_APP_SETTINGS.mapId;
    const validAdsMode: AdsMode =
      parsed.adsMode === 'hold' || parsed.adsMode === 'toggle'
        ? parsed.adsMode
        : DEFAULT_APP_SETTINGS.adsMode;
    const rawG = parsed.graphics;
    const validPreset: GraphicsPresetId =
      rawG?.preset === 'low' || rawG?.preset === 'medium' || rawG?.preset === 'high' || rawG?.preset === 'custom'
        ? rawG.preset
        : DEFAULT_APP_SETTINGS.graphics.preset;
    const validTex: TextureQualityId =
      rawG?.textureQuality === 'low' || rawG?.textureQuality === 'medium' || rawG?.textureQuality === 'high'
        ? rawG.textureQuality
        : DEFAULT_APP_SETTINGS.graphics.textureQuality;
    const validFps: FpsCapOption =
      rawG?.fpsCap === 30 || rawG?.fpsCap === 60 || rawG?.fpsCap === 90 || rawG?.fpsCap === 120
        ? rawG.fpsCap
        : DEFAULT_APP_SETTINGS.graphics.fpsCap;

    return {
      playerName:
        typeof parsed.playerName === 'string' && parsed.playerName.trim()
          ? parsed.playerName.slice(0, 16)
          : DEFAULT_APP_SETTINGS.playerName,
      lookSensitivity:
        typeof parsed.lookSensitivity === 'number' && Number.isFinite(parsed.lookSensitivity)
          ? clamp(parsed.lookSensitivity, 0.4, 2.0)
          : DEFAULT_APP_SETTINGS.lookSensitivity,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_APP_SETTINGS.muted,
      defaultWeapon: validWeapon,
      characterId:
        typeof parsed.characterId === 'string' && VALID_CHARACTER_IDS.has(parsed.characterId)
          ? (parsed.characterId as CharacterId)
          : DEFAULT_APP_SETTINGS.characterId,
      ninjaColors: {
        suit: typeof parsed.ninjaColors?.suit === 'string' ? parsed.ninjaColors.suit : DEFAULT_APP_SETTINGS.ninjaColors.suit,
        belt: typeof parsed.ninjaColors?.belt === 'string' ? parsed.ninjaColors.belt : DEFAULT_APP_SETTINGS.ninjaColors.belt,
        skin: typeof parsed.ninjaColors?.skin === 'string' ? parsed.ninjaColors.skin : DEFAULT_APP_SETTINGS.ninjaColors.skin,
        blade: typeof parsed.ninjaColors?.blade === 'string' ? parsed.ninjaColors.blade : DEFAULT_APP_SETTINGS.ninjaColors.blade,
        hair: typeof parsed.ninjaColors?.hair === 'string' ? parsed.ninjaColors.hair : DEFAULT_APP_SETTINGS.ninjaColors.hair,
        mask: typeof parsed.ninjaColors?.mask === 'string' ? parsed.ninjaColors.mask : DEFAULT_APP_SETTINGS.ninjaColors.mask,
        eye: typeof parsed.ninjaColors?.eye === 'string' ? parsed.ninjaColors.eye : DEFAULT_APP_SETTINGS.ninjaColors.eye,
      },
      auraColor:
        typeof parsed.auraColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.auraColor)
          ? parsed.auraColor
          : DEFAULT_APP_SETTINGS.auraColor,
      auraIntensity:
        typeof parsed.auraIntensity === 'number' && Number.isFinite(parsed.auraIntensity)
          ? clamp(parsed.auraIntensity, 0.2, 2.0)
          : DEFAULT_APP_SETTINGS.auraIntensity,
      auraThickness:
        typeof parsed.auraThickness === 'number' && Number.isFinite(parsed.auraThickness)
          ? clamp(parsed.auraThickness, 0.5, 2.0)
          : DEFAULT_APP_SETTINGS.auraThickness,
      auraOnSlide: typeof parsed.auraOnSlide === 'boolean' ? parsed.auraOnSlide : DEFAULT_APP_SETTINGS.auraOnSlide,
      auraOnJump: typeof parsed.auraOnJump === 'boolean' ? parsed.auraOnJump : DEFAULT_APP_SETTINGS.auraOnJump,
      grappleColor:
        typeof parsed.grappleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.grappleColor)
          ? parsed.grappleColor
          : DEFAULT_APP_SETTINGS.grappleColor,
      adsMode: validAdsMode,
      mapId: validMap,
      grappleEnabled:
        typeof parsed.grappleEnabled === 'boolean' ? parsed.grappleEnabled : DEFAULT_APP_SETTINGS.grappleEnabled,
      grappleCooldown:
        typeof parsed.grappleCooldown === 'number' && Number.isFinite(parsed.grappleCooldown)
          ? clamp(parsed.grappleCooldown, 0.5, 10.0)
          : DEFAULT_APP_SETTINGS.grappleCooldown,
      graphics: {
        preset: validPreset,
        resolutionScale:
          typeof rawG?.resolutionScale === 'number' && Number.isFinite(rawG.resolutionScale)
            ? clamp(rawG.resolutionScale, 0.5, 1.35)
            : DEFAULT_APP_SETTINGS.graphics.resolutionScale,
        fpsCap: validFps,
        shadows: typeof rawG?.shadows === 'boolean' ? rawG.shadows : DEFAULT_APP_SETTINGS.graphics.shadows,
        textureQuality: validTex,
        drawDistance:
          typeof rawG?.drawDistance === 'number' && Number.isFinite(rawG.drawDistance)
            ? clamp(rawG.drawDistance, 95, 320)
            : DEFAULT_APP_SETTINGS.graphics.drawDistance,
        particles: typeof rawG?.particles === 'boolean' ? rawG.particles : DEFAULT_APP_SETTINGS.graphics.particles,
        postProcessing:
          typeof rawG?.postProcessing === 'boolean' ? rawG.postProcessing : DEFAULT_APP_SETTINGS.graphics.postProcessing,
      },
    };
  } catch {
    return {
      ...DEFAULT_APP_SETTINGS,
      ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors },
      graphics: { ...DEFAULT_APP_SETTINGS.graphics },
    };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota/privacy errors
  }
}
