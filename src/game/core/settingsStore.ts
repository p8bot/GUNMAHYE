/**
 * settingsStore.ts
 * Persistencia en localStorage del HUD táctil 100% móvil.
 * Guarda la posición (x, y) en PORCENTAJE de la pantalla (0..100), escala (0.5..1.8),
 * opacidad (0.2..1.0) y visibilidad para cada control independiente.
 */

import type { MapId } from '../world/mapDefs';
import type { AnimRigColors } from './animRig';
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
  | 'minimap';

export interface HudControlConfig {
  x: number;       // centro X en % del ancho de pantalla (0..100)
  y: number;       // centro Y en % del alto de pantalla (0..100)
  scale: number;   // 0.5 .. 1.8
  opacity: number; // 0.2 .. 1.0
  visible: boolean;
}

export type HudLayout = Record<HudControlId, HudControlConfig>;

export interface HudControlMeta {
  id: HudControlId;
  label: string;
  baseWidth: number;  // px base a escala 1.0 (solo para limitar bordes seguros)
  baseHeight: number; // px base a escala 1.0
  optional: boolean;  // si false (Pausa), siempre permanece visible para no bloquear el menú
}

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
];

const STORAGE_KEY = 'torque_bay_hud_layout_v1';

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
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function cloneHudLayout(layout: HudLayout): HudLayout {
  const out = {} as HudLayout;
  for (const id of HUD_CONTROL_ORDER) {
    out[id] = { ...layout[id] };
  }
  return out;
}

/**
 * Limita la posición en % para que el control escalado nunca se salga de los bordes visibles.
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
  const safePadPx = 6;
  const halfWPct = ((meta.baseWidth * scale) * 0.5 + safePadPx) / vw * 100;
  const halfHPct = ((meta.baseHeight * scale) * 0.5 + safePadPx) / vh * 100;

  const minX = Math.min(50, halfWPct);
  const maxX = Math.max(50, 100 - halfWPct);
  const minY = Math.min(50, halfHPct);
  const maxY = Math.max(50, 100 - halfHPct);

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

  const scale = typeof obj.scale === 'number' && Number.isFinite(obj.scale) ? clamp(obj.scale, 0.5, 1.8) : fallback.scale;
  const opacity =
    typeof obj.opacity === 'number' && Number.isFinite(obj.opacity) ? clamp(obj.opacity, 0.2, 1.0) : fallback.opacity;
  const x = typeof obj.x === 'number' && Number.isFinite(obj.x) ? clamp(obj.x, 2, 98) : fallback.x;
  const y = typeof obj.y === 'number' && Number.isFinite(obj.y) ? clamp(obj.y, 2, 98) : fallback.y;
  const visible = meta.optional ? (typeof obj.visible === 'boolean' ? obj.visible : fallback.visible) : true;

  return { x, y, scale, opacity, visible };
}

export function loadHudLayout(): HudLayout {
  if (typeof window === 'undefined') return cloneHudLayout(DEFAULT_HUD_LAYOUT);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneHudLayout(DEFAULT_HUD_LAYOUT);
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const layout = {} as HudLayout;
    for (const id of HUD_CONTROL_ORDER) {
      layout[id] = sanitizeControl(id, parsed[id]);
    }
    return layout;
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

// ---- Configuración general de la app (nombre, sensibilidad, sonido, arma inicial, colores ninja) ----

export type AdsMode = 'toggle' | 'hold';

export interface AppSettings {
  playerName: string;
  lookSensitivity: number; // 0.4 .. 2.0
  muted: boolean;
  defaultWeapon: PlayerWeaponId;
  ninjaColors: AnimRigColors;
  auraColor: string;
  grappleColor: string;
  adsMode: AdsMode;
  mapId: MapId;
  grappleEnabled: boolean;
  grappleCooldown: number; // 0.5 .. 10 segundos
}

const APP_SETTINGS_KEY = 'torque_bay_app_settings_v1';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  playerName: 'Ninja',
  lookSensitivity: 1.0,
  muted: false,
  defaultWeapon: 'rifle',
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
  grappleColor: '#38bdf8',
  adsMode: 'toggle',
  mapId: 'rooftops',
  grappleEnabled: true,
  grappleCooldown: 0.5,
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
  if (typeof window === 'undefined') return { ...DEFAULT_APP_SETTINGS, ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors } };
  try {
    const raw = window.localStorage.getItem(APP_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS, ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors } };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validWeapon = parsed.defaultWeapon === 'shotgun' || parsed.defaultWeapon === 'smg' || parsed.defaultWeapon === 'rifle'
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
    return {
      playerName: typeof parsed.playerName === 'string' && parsed.playerName.trim() ? parsed.playerName.slice(0, 16) : DEFAULT_APP_SETTINGS.playerName,
      lookSensitivity:
        typeof parsed.lookSensitivity === 'number' && Number.isFinite(parsed.lookSensitivity)
          ? clamp(parsed.lookSensitivity, 0.4, 2.0)
          : DEFAULT_APP_SETTINGS.lookSensitivity,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_APP_SETTINGS.muted,
      defaultWeapon: validWeapon,
      ninjaColors: {
        suit: typeof parsed.ninjaColors?.suit === 'string' ? parsed.ninjaColors.suit : DEFAULT_APP_SETTINGS.ninjaColors.suit,
        belt: typeof parsed.ninjaColors?.belt === 'string' ? parsed.ninjaColors.belt : DEFAULT_APP_SETTINGS.ninjaColors.belt,
        skin: typeof parsed.ninjaColors?.skin === 'string' ? parsed.ninjaColors.skin : DEFAULT_APP_SETTINGS.ninjaColors.skin,
        blade: typeof parsed.ninjaColors?.blade === 'string' ? parsed.ninjaColors.blade : DEFAULT_APP_SETTINGS.ninjaColors.blade,
        hair: typeof parsed.ninjaColors?.hair === 'string' ? parsed.ninjaColors.hair : DEFAULT_APP_SETTINGS.ninjaColors.hair,
        mask: typeof parsed.ninjaColors?.mask === 'string' ? parsed.ninjaColors.mask : DEFAULT_APP_SETTINGS.ninjaColors.mask,
        eye: typeof parsed.ninjaColors?.eye === 'string' ? parsed.ninjaColors.eye : DEFAULT_APP_SETTINGS.ninjaColors.eye,
      },
      auraColor: typeof parsed.auraColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.auraColor)
        ? parsed.auraColor
        : DEFAULT_APP_SETTINGS.auraColor,
      grappleColor: typeof parsed.grappleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.grappleColor)
        ? parsed.grappleColor
        : DEFAULT_APP_SETTINGS.grappleColor,
      adsMode: validAdsMode,
      mapId: validMap,
      grappleEnabled: typeof parsed.grappleEnabled === 'boolean' ? parsed.grappleEnabled : DEFAULT_APP_SETTINGS.grappleEnabled,
      grappleCooldown:
        typeof parsed.grappleCooldown === 'number' && Number.isFinite(parsed.grappleCooldown)
          ? clamp(parsed.grappleCooldown, 0.5, 10.0)
          : DEFAULT_APP_SETTINGS.grappleCooldown,
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS, ninjaColors: { ...DEFAULT_APP_SETTINGS.ninjaColors } };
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
