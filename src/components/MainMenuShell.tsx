import React, { useRef, useState } from 'react';
import {
  Play,
  Radio,
  Palette,
  Settings,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  RefreshCw,
  Plus,
  Users,
  Copy,
  Check,
  ClipboardPaste,
  Star,
  Trash2,
  Lock,
  Upload,
  RotateCcw,
  Crosshair,
  Minus,
  ChevronDown,
  ChevronUp,
  Wifi,
  Sparkles,
} from 'lucide-react';
import {
  NINJA_BELT_SWATCHES,
  NINJA_BLADE_SWATCHES,
  NINJA_EYE_SWATCHES,
  NINJA_HAIR_SWATCHES,
  NINJA_MASK_SWATCHES,
  NINJA_SKIN_SWATCHES,
  NINJA_SUIT_SWATCHES,
  type CharacterId,
  type GameModeId,
  type RoomSummary,
} from '../shared/protocol';
import type { AnimRigColors } from '../game/core/animRig';
import { CHARACTER_CATALOG, CHARACTER_ORDER } from '../game/core/characterCatalog';
import { DEFAULT_CHIBI_COLORS } from '../game/core/chibiNinjaShader';
import { MAX_PRACTICE_BOTS, type BotBehavior } from '../game/core/botSystem';
import {
  type AdsMode,
  type AppSettings,
  type FavoriteServer,
  type GraphicsSettings,
} from '../game/core/settingsStore';
import { PLAYER_WEAPONS, WEAPON_ORDER, type PlayerWeaponId } from '../game/core/weaponSystem';
import { MAP_CATALOG, MAP_ORDER, type MapId } from '../game/world/mapDefs';
import { isZeroTierOrVpnIp, validateIpAndPort, type NetworkDiagnostic } from '../game/network/NetworkClient';
import { GraphicsSettingsPanel } from './GraphicsSettingsPanel';

export type MenuSectionId = 'play' | 'multiplayer' | 'customize' | 'settings';

interface MainMenuShellProps {
  activeSection: MenuSectionId;
  onSectionChange: (section: MenuSectionId) => void;
  appSettings: AppSettings;
  weaponId: PlayerWeaponId;
  botCount: number;
  botBehavior: BotBehavior;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  netDiag: NetworkDiagnostic;
  pingMs: number;
  p2pStatus: 'idle' | 'hosting' | 'connected' | 'connecting' | 'error';
  mapSyncing?: boolean;
  rooms: RoomSummary[];
  currentRoomCode: string | null;
  isRoomHost: boolean;
  roomLockedMapId: MapId | null;
  roomLockedCustomMapName: string | null;
  customMapName: string | null;
  serverUrl: string;
  favoriteServers: FavoriteServer[];
  lanError: string | null;
  customModelName: string | null;
  modelError: string | null;
  loadingModel: boolean;
  onUiSound: (kind?: 'hover' | 'tap' | 'toggle' | 'confirm' | 'tab') => void;
  onNameChange: (name: string) => void;
  onSelectMap: (id: MapId) => void;
  onQuickPlay: () => void;
  onOpenHudEditor: () => void;
  onToggleMute: () => void;
  onOrbit: (dx: number) => void;
  // Multiplayer
  onRefreshRooms: () => void;
  onConnectIpPort: (ip: string, port: string, label?: string) => void;
  onRetryConnect: () => void;
  onDisconnectLan: () => void;
  onRemoveFavorite: (id: string) => void;
  onCreateRoom: (name: string, mode: GameModeId, maxPlayers: number) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  // Customization
  onColorsChange: (next: Partial<AnimRigColors>) => void;
  onAuraChange: (patch: { color?: string; intensity?: number; thickness?: number; onSlide?: boolean; onJump?: boolean }) => void;
  onGrappleColorChange: (hex: string) => void;
  onSelectWeapon: (id: PlayerWeaponId) => void;
  onSelectCharacter: (id: CharacterId) => void;
  onImportModel: (file: File) => void;
  onResetModel: () => void;
  // Settings
  onGraphicsChange: (next: GraphicsSettings) => void;
  onSensitivityChange: (sens: number) => void;
  onAdsModeChange: (mode: AdsMode) => void;
  onToggleGrapple: (enabled: boolean) => void;
  onGrappleCooldownChange: (cd: number) => void;
  onAddBot: () => void;
  onRemoveBot: () => void;
  onSetBehavior: (b: BotBehavior) => void;
}

const AURA_SWATCHES = [
  { name: 'Cian', hex: '#22d3ee' },
  { name: 'Fuego', hex: '#ff6a1a' },
  { name: 'Oro', hex: '#facc15' },
  { name: 'Esmeralda', hex: '#10b981' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Carmesí', hex: '#f43f5e' },
  { name: 'Blanco', hex: '#f8fafc' },
];

const GRAPPLE_SWATCHES = [
  { name: 'Cielo', hex: '#38bdf8' },
  { name: 'Cian', hex: '#22d3ee' },
  { name: 'Fuego', hex: '#ff6a1a' },
  { name: 'Oro', hex: '#facc15' },
  { name: 'Verde', hex: '#22c55e' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Carmesí', hex: '#f43f5e' },
  { name: 'Blanco', hex: '#f8fafc' },
];

const MODE_LABELS: Record<GameModeId, string> = {
  deathmatch: 'PvP FFA',
  freeroam: 'Libre',
  derby: 'Arena',
};

const BEHAVIOR_LABELS: Array<{ id: BotBehavior; label: string }> = [
  { id: 'static', label: 'Estático' },
  { id: 'strafe', label: 'Strafe' },
  { id: 'combat', label: 'Combate' },
];

export const MainMenuShell: React.FC<MainMenuShellProps> = ({
  activeSection,
  onSectionChange,
  appSettings,
  weaponId,
  botCount,
  botBehavior,
  connStatus,
  netDiag,
  pingMs,
  p2pStatus,
  mapSyncing,
  rooms,
  currentRoomCode,
  isRoomHost,
  roomLockedMapId,
  roomLockedCustomMapName,
  customMapName,
  serverUrl,
  favoriteServers,
  lanError,
  customModelName,
  modelError,
  loadingModel,
  onUiSound,
  onNameChange,
  onSelectMap,
  onQuickPlay,
  onOpenHudEditor,
  onToggleMute,
  onOrbit,
  onRefreshRooms,
  onConnectIpPort,
  onRetryConnect,
  onDisconnectLan,
  onRemoveFavorite,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onColorsChange,
  onAuraChange,
  onGrappleColorChange,
  onSelectWeapon,
  onSelectCharacter,
  onImportModel,
  onResetModel,
  onGraphicsChange,
  onSensitivityChange,
  onAdsModeChange,
  onToggleGrapple,
  onGrappleCooldownChange,
  onAddBot,
  onRemoveBot,
  onSetBehavior,
}) => {
  const dragRef = useRef<{ active: boolean; lastX: number; pointerId: number }>({
    active: false,
    lastX: 0,
    pointerId: -1,
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Multiplayer local state
  const [ipDraft, setIpDraft] = useState(() => {
    const clean = serverUrl.replace(/^wss?:\/\//i, '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    return clean.split(':')[0] || '';
  });
  const [portDraft, setPortDraft] = useState(() => {
    const clean = serverUrl.replace(/^wss?:\/\//i, '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    return clean.split(':')[1] || '3000';
  });
  const [ipError, setIpError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [roomName, setRoomName] = useState('Sala PvP');
  const [roomMode, setRoomMode] = useState<GameModeId>('deathmatch');
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [showCodeFallback, setShowCodeFallback] = useState(false);
  const [joinCode, setJoinCode] = useState('');

  // Customization sub-tab
  const [custTab, setCustTab] = useState<'ninja' | 'aura' | 'weapons'>('ninja');
  // Settings sub-tab
  const [setTab, setSetTab] = useState<'graphics' | 'controls' | 'network'>('graphics');

  const isGuestLockedMap = Boolean(currentRoomCode && !isRoomHost);
  const activeMapId: MapId = roomLockedMapId ?? appSettings.mapId;
  const activeMapLabel = roomLockedCustomMapName ?? customMapName ?? MAP_CATALOG[activeMapId].shortLabel;

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, pointerId: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.lastX;
    dragRef.current.lastX = e.clientX;
    onOrbit(dx);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
    }
  };

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateIpAndPort(ipDraft, portDraft);
    if (!res.ok) {
      setIpError(res.error);
      onUiSound('tap');
      return;
    }
    setIpError(null);
    onUiSound('confirm');
    onConnectIpPort(res.ip, res.port);
  };

  const handlePasteIpPort = async () => {
    try {
      const txt = (await navigator.clipboard.readText()).trim();
      const cleaned = txt.replace(/^wss?:\/\//i, '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      const [ipPart, portPart] = cleaned.split(':');
      if (ipPart) setIpDraft(ipPart);
      if (portPart) setPortDraft(portPart.replace(/\D/g, '') || '3000');
      setIpError(null);
      onUiSound('tap');
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyAddress = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedAddr(true);
      onUiSound('confirm');
      setTimeout(() => setCopiedAddr(false), 1600);
    } catch {
      // ignore
    }
  };

  const netStatusLabel = mapSyncing
    ? 'Mapa sincronizando'
    : connStatus === 'connected'
      ? `Directo ${pingMs > 0 ? `${pingMs}ms` : 'OK'}`
      : netDiag.phase === 'timeout'
        ? 'Timeout'
        : netDiag.phase === 'refused'
          ? 'Rechazada'
          : netDiag.phase === 'mixed_content'
            ? 'Bloqueo HTTPS'
            : p2pStatus === 'hosting' || p2pStatus === 'connected'
              ? 'P2P activo'
              : connStatus === 'connecting' || p2pStatus === 'connecting'
                ? 'Conectando...'
                : 'Local';

  const diagColorCls = mapSyncing
    ? 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200'
    : netDiag.phase === 'connected'
      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
      : netDiag.phase === 'connecting'
        ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
        : netDiag.phase === 'timeout'
          ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
          : netDiag.phase === 'refused' || netDiag.phase === 'mixed_content' || netDiag.phase === 'error'
            ? 'border-rose-400/35 bg-rose-500/12 text-rose-200'
            : 'border-white/10 bg-white/[0.03] text-slate-300';

  const hostInfo = netDiag.serverInfo;
  const hostBestAddress = hostInfo ? `${hostInfo.zeroTierIp || hostInfo.primaryIp}:${hostInfo.port}` : null;
  const hostHasZeroTier = Boolean(hostInfo?.zeroTierIp);

  const weaponSpec = PLAYER_WEAPONS[weaponId];

  const navItems: Array<{ id: MenuSectionId | 'hud'; label: string; icon: React.ReactNode }> = [
    { id: 'play', label: 'Jugar', icon: <Play className="h-4 w-4" /> },
    { id: 'multiplayer', label: 'Multi', icon: <Radio className="h-4 w-4" /> },
    { id: 'customize', label: 'Estilo', icon: <Palette className="h-4 w-4" /> },
    { id: 'settings', label: 'Ajustes', icon: <Settings className="h-4 w-4" /> },
    { id: 'hud', label: 'HUD', icon: <SlidersHorizontal className="h-4 w-4" /> },
  ];

  const panelWidthCls =
    activeSection === 'play'
      ? 'max-w-sm'
      : activeSection === 'multiplayer'
        ? 'max-w-md'
        : activeSection === 'customize'
          ? 'max-w-md'
          : 'max-w-md';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col sm:flex-row">
      {/* Gradiente lateral limpio sin backdrop-blur (óptimo para WebGL móvil) */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(104deg, rgba(7,12,22,0.92) 0%, rgba(7,12,22,0.68) 42%, rgba(7,12,22,0.06) 76%, rgba(7,12,22,0.28) 100%)',
        }}
      />

      {/* Zona derecha libre para rotar el personaje 3D en vivo */}
      <div
        className="pointer-events-auto fixed bottom-0 right-0 top-12 left-[48%] touch-none"
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        aria-label="Arrastrar para rotar personaje"
      />

      {/* Rail lateral en landscape/desktop; barra compacta inferior en portrait */}
      <nav
        aria-label="Navegación principal"
        className="pointer-events-auto fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-white/10 bg-[#09111f]/96 px-2 py-1.5 sm:static sm:w-[74px] sm:flex-col sm:justify-between sm:border-r sm:border-t-0 sm:px-2 sm:py-4"
      >
        <div className="hidden text-center sm:block">
          <div className="font-display text-sm font-bold tracking-wider text-white">TB</div>
        </div>

        <div className="flex w-full items-center justify-around gap-1 sm:w-auto sm:flex-col sm:gap-2">
          {navItems.map((item) => {
            const active = item.id !== 'hud' && activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'hud') {
                    onUiSound('confirm');
                    onOpenHudEditor();
                  } else {
                    onUiSound('tab');
                    onSectionChange(item.id);
                  }
                }}
                className={`flex min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-2 text-[10px] font-semibold transition duration-150 active:scale-95 ${
                  active
                    ? 'bg-[#ff6a1a] text-white shadow-md'
                    : item.id === 'hud'
                      ? 'text-sky-300 hover:bg-white/[0.06]'
                      : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'
                }`}
              >
                {item.icon}
                <span className="leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            onUiSound('toggle');
            onToggleMute();
          }}
          aria-label={appSettings.muted ? 'Activar sonido' : 'Silenciar'}
          className="hidden h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-200 transition duration-150 hover:bg-white/[0.08] active:scale-95 sm:flex"
        >
          {appSettings.muted ? (
            <VolumeX className="h-4 w-4 text-rose-300" />
          ) : (
            <Volume2 className="h-4 w-4 text-emerald-300" />
          )}
        </button>
      </nav>

      {/* Panel de contenido limpio sobre el lado izquierdo */}
      <div className="pointer-events-none flex flex-1 flex-col justify-between p-4 pb-20 sm:p-6 sm:pb-6">
        {/* Barra superior mínima */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-display text-sm font-bold tracking-wider text-white whitespace-nowrap">
              TORQUE BAY
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono-tabular text-[11px] text-slate-300 whitespace-nowrap">
              {netStatusLabel}
            </span>
            {currentRoomCode && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-mono-tabular text-[11px] text-sky-300 whitespace-nowrap">
                  Sala {currentRoomCode}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onUiSound('toggle');
              onToggleMute();
            }}
            aria-label={appSettings.muted ? 'Activar sonido' : 'Silenciar'}
            className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-[#0b1424]/90 text-slate-100 active:scale-95 sm:hidden"
          >
            {appSettings.muted ? (
              <VolumeX className="h-4 w-4 text-rose-300" />
            ) : (
              <Volume2 className="h-4 w-4 text-emerald-300" />
            )}
          </button>
        </div>

        {/* Contenido dinámico del apartado activo */}
        <div
          className={`pointer-events-auto my-auto w-full ${panelWidthCls} transition-all duration-200`}
        >
          {activeSection === 'play' && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-4xl font-bold leading-none tracking-wide text-white sm:text-5xl">
                  TORQUE <span className="text-[#ff6a1a]">BAY</span>
                </h1>
                <p className="mt-1.5 text-xs text-slate-300/90 sm:text-sm">
                  PvP táctico en tercera persona · {weaponSpec.label} · {activeMapLabel}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tb-player-name" className="text-[11px] font-semibold text-slate-300">
                  Nombre de jugador
                </label>
                <input
                  id="tb-player-name"
                  type="text"
                  maxLength={16}
                  value={appSettings.playerName}
                  onChange={(e) => onNameChange(e.target.value)}
                  placeholder="Tu nombre"
                  className="w-full rounded-xl border border-white/15 bg-[#0b1424]/94 px-3.5 py-2.5 text-sm font-medium text-white placeholder-slate-500 outline-none transition focus:border-[#ff6a1a]"
                />
              </div>

              {/* Selector de mapa (bloqueado si eres invitado en sala ajena) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-300">
                    {isGuestLockedMap ? 'Mapa del anfitrión (sincronizado)' : 'Mapa'}
                  </span>
                  {isGuestLockedMap && <Lock className="h-3.5 w-3.5 text-amber-300" />}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MAP_ORDER.map((id) => {
                    const info = MAP_CATALOG[id];
                    const active = activeMapId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={isGuestLockedMap}
                        onClick={() => {
                          onUiSound('toggle');
                          onSelectMap(id);
                        }}
                        className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-55 ${
                          active
                            ? 'border-sky-300/80 bg-sky-500/20 text-white'
                            : 'border-white/10 bg-[#0b1424]/90 text-slate-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="text-[11px] font-bold leading-tight whitespace-nowrap">
                          {info.shortLabel}
                        </span>
                        <span className="text-[9px] text-slate-400 whitespace-nowrap">{info.styleTag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onUiSound('confirm');
                  onQuickPlay();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#ff6a1a] px-6 py-3.5 font-display text-base font-bold tracking-wide text-white shadow-lg transition duration-150 hover:bg-[#ff7d38] active:scale-[0.98]"
              >
                <Play className="h-4 w-4 fill-current" />
                {currentRoomCode ? `Entrar a Sala ${currentRoomCode}` : 'Jugar'}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="font-mono-tabular">{botCount} bots</span>
                <span aria-hidden="true">·</span>
                <span>{rooms.length} salas LAN</span>
                <span aria-hidden="true">·</span>
                <span>Arrastra a la derecha para rotar</span>
              </div>
            </div>
          )}

          {activeSection === 'multiplayer' && (
            <div className="tb-scroll max-h-[76vh] space-y-3 overflow-y-auto rounded-2xl border border-white/12 bg-[#0a1322]/95 p-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Multijugador LAN / ZeroTier</h2>
                  <p className="text-[11px] text-slate-400">
                    El mapa del anfitrión se sincroniza automáticamente
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUiSound('tap');
                    onRefreshRooms();
                  }}
                  aria-label="Actualizar salas"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-slate-200 transition active:scale-90"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>

              {(lanError || ipError) && (
                <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-[11px] font-medium text-rose-200">
                  {ipError || lanError}
                </div>
              )}

              {/* Estado si ya estás dentro de una sala */}
              {currentRoomCode && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/35 bg-sky-500/12 px-3 py-2.5">
                  <div className="min-w-0 text-xs">
                    <div className="font-bold text-white">En sala · {activeMapLabel}</div>
                    <div className="font-mono-tabular text-[11px] text-sky-300">
                      {isRoomHost ? 'Anfitrión' : 'Invitado'} · ID {currentRoomCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('confirm');
                        onQuickPlay();
                      }}
                      className="rounded-lg bg-[#ff6a1a] px-3 py-1.5 text-[11px] font-bold text-white active:scale-95"
                    >
                      Ir
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('tap');
                        onLeaveRoom();
                      }}
                      className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 active:scale-95"
                    >
                      Salir
                    </button>
                  </div>
                </div>
              )}

              {/* Conexión directa por IP:Puerto (ZeroTier / VPN LAN) */}
              <form onSubmit={handleConnectSubmit} className="space-y-2 border-b border-white/10 pb-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <Wifi className="h-3.5 w-3.5 text-sky-300" />
                    Conexión directa IP : Puerto
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handlePasteIpPort}
                      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/10 active:scale-95"
                    >
                      <ClipboardPaste className="h-3 w-3" />
                      Pegar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyAddress(`${ipDraft}:${portDraft}`)}
                      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-300 hover:bg-white/10 active:scale-95"
                    >
                      {copiedAddr ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                      {copiedAddr ? 'OK' : 'Copiar'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-[1fr_76px_auto] gap-1.5">
                  <input
                    type="text"
                    value={ipDraft}
                    onChange={(e) => {
                      setIpDraft(e.target.value);
                      if (ipError) setIpError(null);
                    }}
                    placeholder="10.147.20.14 / 192.168.192.x"
                    className="font-mono-tabular rounded-xl border border-white/15 bg-[#070d18] px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={portDraft}
                    onChange={(e) => setPortDraft(e.target.value.replace(/\D/g, '').slice(0, 5))}
                    placeholder="3000"
                    className="font-mono-tabular rounded-xl border border-white/15 bg-[#070d18] px-2.5 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 active:scale-95 whitespace-nowrap"
                  >
                    Conectar
                  </button>
                </div>

                {/* Diagnóstico real de conexión directa IP:Puerto */}
                <div className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[10px] ${diagColorCls}`}>
                  <div className="min-w-0 truncate font-medium">
                    {mapSyncing ? 'Mapa sincronizando...' : netDiag.message}
                    {ipDraft && isZeroTierOrVpnIp(ipDraft) && (
                      <span className="ml-1.5 font-mono-tabular text-cyan-300">[VPN/ZT]</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {(netDiag.phase === 'timeout' || netDiag.phase === 'refused' || netDiag.phase === 'error' || netDiag.phase === 'disconnected') && (
                      <button
                        type="button"
                        onClick={() => {
                          onUiSound('tap');
                          onRetryConnect();
                        }}
                        className="rounded-md bg-white/12 px-2 py-0.5 font-bold text-white hover:bg-white/20 active:scale-95"
                      >
                        Reintentar
                      </button>
                    )}
                    {netDiag.phase === 'connected' && (
                      <button
                        type="button"
                        onClick={() => {
                          onUiSound('tap');
                          onDisconnectLan();
                        }}
                        className="rounded-md bg-white/10 px-2 py-0.5 font-semibold text-slate-200 hover:bg-white/20 active:scale-95"
                      >
                        Cortar
                      </button>
                    )}
                  </div>
                </div>

                {/* Info detectada del host (ZeroTier / VPN / LAN + puerto activo) */}
                {hostInfo && hostBestAddress && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.07] px-2.5 py-1.5 text-[10px]">
                    <div className="min-w-0">
                      <div className="font-semibold text-cyan-200">
                        {hostHasZeroTier ? 'IP ZeroTier / VPN detectada' : 'IP Host LAN (bind 0.0.0.0)'}
                      </div>
                      <div className="font-mono-tabular truncate text-white">
                        {hostBestAddress}
                        {hostInfo.interfaces.length > 1 && (
                          <span className="ml-1.5 text-slate-400">
                            (+{hostInfo.interfaces.length - 1} red)
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyAddress(hostBestAddress)}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-cyan-400/20 px-2 py-1 font-bold text-cyan-100 hover:bg-cyan-400/30 active:scale-95"
                    >
                      {copiedAddr ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                      {copiedAddr ? 'OK' : 'Copiar'}
                    </button>
                  </div>
                )}

                {/* Favoritos recientes */}
                {favoriteServers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {favoriteServers.map((fav) => (
                      <div
                        key={fav.id}
                        className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] pl-2 pr-1 py-1 text-[10px]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setIpDraft(fav.ip);
                            setPortDraft(fav.port);
                            onUiSound('confirm');
                            onConnectIpPort(fav.ip, fav.port, fav.label);
                          }}
                          className="flex items-center gap-1 font-mono-tabular text-slate-200 hover:text-white"
                        >
                          <Star className="h-2.5 w-2.5 text-amber-300" />
                          <span>
                            {fav.ip}:{fav.port}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUiSound('tap');
                            onRemoveFavorite(fav.id);
                          }}
                          aria-label="Eliminar favorito"
                          className="rounded p-0.5 text-slate-500 hover:text-rose-300"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </form>

              {/* Navegador de salas LAN */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200">Salas disponibles ({rooms.length})</span>
                  <span className="font-mono-tabular text-[10px] text-slate-400">{netStatusLabel}</span>
                </div>
                {rooms.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#070d18] px-3 py-4 text-center text-[11px] text-slate-400">
                    {connStatus === 'connected'
                      ? 'Sin salas activas. Crea una abajo.'
                      : 'Conecta una IP LAN/ZeroTier o crea una sala aquí.'}
                  </div>
                ) : (
                  <div className="divide-y divide-white/8 overflow-hidden rounded-xl border border-white/10 bg-[#070d18]">
                    {rooms.map((room) => {
                      const isCur = room.code === currentRoomCode;
                      const full = room.playerCount >= room.maxPlayers;
                      const mapName =
                        room.customMapName ||
                        (room.mapId && room.mapId in MAP_CATALOG
                          ? MAP_CATALOG[room.mapId as MapId].shortLabel
                          : 'Azoteas');
                      return (
                        <div
                          key={room.code}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 transition hover:bg-white/[0.03]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-white">{room.name}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                              <span>{room.hostName || 'Host'}</span>
                              <span>·</span>
                              <span className="text-sky-300">{mapName}</span>
                              <span>·</span>
                              <span className="font-mono-tabular inline-flex items-center gap-0.5">
                                <Users className="h-2.5 w-2.5" />
                                {room.playerCount}/{room.maxPlayers}
                              </span>
                              {(room.zeroTierIp || room.hostIp) && (
                                <>
                                  <span>·</span>
                                  <span className={`font-mono-tabular ${room.zeroTierIp ? 'text-cyan-300' : 'text-slate-500'}`}>
                                    {room.zeroTierIp ? `${room.zeroTierIp} [ZT]` : room.hostIp}
                                  </span>
                                </>
                              )}
                              {pingMs > 0 && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono-tabular text-emerald-300">{pingMs}ms</span>
                                </>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={full || isCur}
                            onClick={() => {
                              onUiSound('confirm');
                              onJoinRoom(room.code);
                            }}
                            className="shrink-0 rounded-lg bg-[#ff6a1a] px-3 py-1.5 text-[11px] font-bold text-white transition active:scale-95 disabled:bg-slate-700 disabled:text-slate-400"
                          >
                            {isCur ? 'Dentro' : full ? 'Llena' : 'Entrar'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Crear sala rápida */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUiSound('confirm');
                  onCreateRoom(roomName.trim() || 'Sala PvP', roomMode, maxPlayers);
                }}
                className="space-y-2 border-t border-white/10 pt-3"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-200">Crear sala nueva</span>
                  <span className="text-[10px] text-sky-300">Mapa: {MAP_CATALOG[appSettings.mapId].shortLabel}</span>
                </div>
                <div className="grid grid-cols-[1fr_82px] gap-1.5">
                  <input
                    type="text"
                    maxLength={24}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Nombre de sala"
                    className="rounded-xl border border-white/15 bg-[#070d18] px-3 py-2 text-xs text-white outline-none focus:border-[#ff6a1a]"
                  />
                  <select
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
                    className="rounded-xl border border-white/15 bg-[#070d18] px-2 py-2 text-xs text-white outline-none"
                  >
                    {[2, 4, 6, 8, 12].map((n) => (
                      <option key={n} value={n}>
                        {n} jug.
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {(['deathmatch', 'freeroam'] as GameModeId[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          onUiSound('toggle');
                          setRoomMode(m);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                          roomMode === m ? 'bg-white/18 text-white' : 'bg-white/[0.04] text-slate-400'
                        }`}
                      >
                        {MODE_LABELS[m]}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-xl bg-white px-3.5 py-2 text-[11px] font-bold text-slate-950 transition active:scale-95"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Crear
                  </button>
                </div>
              </form>

              {/* Código opcional como respaldo secundario */}
              <div className="border-t border-white/10 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCodeFallback((v) => !v)}
                  className="flex w-full items-center justify-between text-[10px] font-semibold text-slate-400 hover:text-slate-200"
                >
                  <span>Unirse por código P2P (respaldo opcional)</span>
                  {showCodeFallback ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showCodeFallback && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!joinCode.trim()) return;
                      onUiSound('confirm');
                      onJoinRoom(joinCode.trim().toUpperCase());
                    }}
                    className="mt-2 flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      maxLength={6}
                      placeholder="Ej. K7M2P"
                      className="font-mono-tabular flex-1 rounded-lg border border-white/15 bg-[#070d18] px-3 py-1.5 text-xs uppercase text-white outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-white/15 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Entrar
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {activeSection === 'customize' && (
            <div className="tb-scroll max-h-[76vh] space-y-3 overflow-y-auto rounded-2xl border border-white/12 bg-[#0a1322]/95 p-4 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('tab');
                      setCustTab('ninja');
                    }}
                    className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                      custTab === 'ninja' ? 'bg-white/16 text-white' : 'text-slate-400'
                    }`}
                  >
                    Personaje
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('tab');
                      setCustTab('aura');
                    }}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                      custTab === 'aura' ? 'bg-white/16 text-white' : 'text-slate-400'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    Aura
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('tab');
                      setCustTab('weapons');
                    }}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                      custTab === 'weapons' ? 'bg-white/16 text-white' : 'text-slate-400'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    Armas
                  </button>
                </div>

                {custTab === 'ninja' && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('tap');
                        onColorsChange({ ...DEFAULT_CHIBI_COLORS });
                      }}
                      title="Restablecer colores"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-200 active:scale-95"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".glb,.gltf,.gml"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onImportModel(file);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={loadingModel}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-8 items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 text-[10px] font-bold text-sky-200 active:scale-95 disabled:opacity-50"
                    >
                      <Upload className="h-3 w-3" />
                      {loadingModel ? '...' : 'GLB/GML'}
                    </button>
                  </div>
                )}
              </div>

              {custTab === 'ninja' && (
                <div className="space-y-2.5">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Personaje</span>
                      <span className="text-sky-300">{CHARACTER_CATALOG[appSettings.characterId]?.name ?? 'Ninja Chibi'}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CHARACTER_ORDER.map((cid) => {
                        const def = CHARACTER_CATALOG[cid];
                        const active = !customModelName && appSettings.characterId === cid;
                        return (
                          <button
                            key={cid}
                            type="button"
                            disabled={loadingModel}
                            onClick={() => {
                              onUiSound('confirm');
                              onSelectCharacter(cid);
                            }}
                            className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition active:scale-95 disabled:opacity-50 ${
                              active
                                ? 'border-sky-400/70 bg-sky-500/20 text-white shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                                : 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-1">
                              <span className="truncate text-[11px] font-extrabold">{def.name}</span>
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: def.accentHex }}
                              />
                            </div>
                            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                              {def.tag}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {(customModelName || modelError) && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[10px]">
                      <span className={modelError ? 'text-rose-300' : 'truncate text-sky-200'}>
                        {modelError || `Skin activa: ${customModelName}`}
                      </span>
                      {customModelName && (
                        <button
                          type="button"
                          onClick={onResetModel}
                          className="shrink-0 rounded bg-white/12 px-2 py-0.5 font-bold text-white"
                        >
                          Base
                        </button>
                      )}
                    </div>
                  )}
                  {!customModelName && appSettings.characterId !== 'ninja' && (
                    <div className="rounded-xl border border-sky-400/20 bg-sky-500/10 px-3 py-1.5 text-[10px] text-sky-200/90">
                      Conserva sus texturas originales y usa las animaciones del juego. Los colores aplican al Ninja Chibi.
                    </div>
                  )}
                  <SwatchRow
                    label="Banda y Faja"
                    value={appSettings.ninjaColors.belt}
                    swatches={NINJA_BELT_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ belt: hex });
                    }}
                  />
                  <SwatchRow
                    label="Traje / Túnica"
                    value={appSettings.ninjaColors.suit}
                    swatches={NINJA_SUIT_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ suit: hex });
                    }}
                  />
                  <SwatchRow
                    label="Cabello"
                    value={appSettings.ninjaColors.hair || DEFAULT_CHIBI_COLORS.hair}
                    swatches={NINJA_HAIR_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ hair: hex });
                    }}
                  />
                  <SwatchRow
                    label="Antifaz"
                    value={appSettings.ninjaColors.mask || DEFAULT_CHIBI_COLORS.mask}
                    swatches={NINJA_MASK_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ mask: hex });
                    }}
                  />
                  <SwatchRow
                    label="Ojos"
                    value={appSettings.ninjaColors.eye || DEFAULT_CHIBI_COLORS.eye}
                    swatches={NINJA_EYE_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ eye: hex });
                    }}
                  />
                  <SwatchRow
                    label="Piel"
                    value={appSettings.ninjaColors.skin}
                    swatches={NINJA_SKIN_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ skin: hex });
                    }}
                  />
                  <SwatchRow
                    label="Detalles / Filo"
                    value={appSettings.ninjaColors.blade}
                    swatches={NINJA_BLADE_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onColorsChange({ blade: hex });
                    }}
                  />
                </div>
              )}

              {custTab === 'aura' && (
                <div className="space-y-3">
                  <SwatchRow
                    label="Color de Aura / Estela"
                    value={appSettings.auraColor}
                    swatches={AURA_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onAuraChange({ color: hex });
                    }}
                  />
                  <SwatchRow
                    label="Color de Gancho"
                    value={appSettings.grappleColor}
                    swatches={GRAPPLE_SWATCHES}
                    onChange={(hex) => {
                      onUiSound('tap');
                      onGrappleColorChange(hex);
                    }}
                  />

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">Intensidad del brillo</span>
                      <span className="font-mono-tabular font-bold text-white">
                        {Math.round(appSettings.auraIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={200}
                      step={5}
                      value={Math.round(appSettings.auraIntensity * 100)}
                      onChange={(e) => onAuraChange({ intensity: Number(e.target.value) / 100 })}
                      className="tb-slider w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-semibold text-slate-300">Grosor de estela</span>
                      <span className="font-mono-tabular font-bold text-white">
                        {Math.round(appSettings.auraThickness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={200}
                      step={5}
                      value={Math.round(appSettings.auraThickness * 100)}
                      onChange={(e) => onAuraChange({ thickness: Number(e.target.value) / 100 })}
                      className="tb-slider w-full"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('toggle');
                        onAuraChange({ onSlide: !appSettings.auraOnSlide });
                      }}
                      className={`rounded-xl border py-2 text-[11px] font-bold transition active:scale-95 ${
                        appSettings.auraOnSlide
                          ? 'border-cyan-300/70 bg-cyan-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-400'
                      }`}
                    >
                      En Slide: {appSettings.auraOnSlide ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('toggle');
                        onAuraChange({ onJump: !appSettings.auraOnJump });
                      }}
                      className={`rounded-xl border py-2 text-[11px] font-bold transition active:scale-95 ${
                        appSettings.auraOnJump
                          ? 'border-cyan-300/70 bg-cyan-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-400'
                      }`}
                    >
                      En Salto: {appSettings.auraOnJump ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              )}

              {custTab === 'weapons' && (
                <div className="space-y-2">
                  {WEAPON_ORDER.map((id) => {
                    const w = PLAYER_WEAPONS[id];
                    const active = weaponId === id;
                    const dmgLabel = w.pellets > 1 ? `${w.pellets}×${w.damageNear}` : `${w.damageNear}`;
                    const label =
                      id === 'shotgun'
                        ? 'Glorious Blaze KRM'
                        : id === 'rifle'
                          ? 'DL Q33 - Zealot'
                          : w.label;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          onUiSound('confirm');
                          onSelectWeapon(id);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] ${
                          active
                            ? 'border-[#ff6a1a] bg-[#ff6a1a]/16 text-white'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold">{label}</div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            Daño {dmgLabel} · Cargador {w.magSize}
                          </div>
                        </div>
                        <span className="text-[10px] font-bold text-[#ff8b4d]">
                          {active ? 'Activa' : 'Elegir'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeSection === 'settings' && (
            <div className="tb-scroll max-h-[76vh] space-y-3 overflow-y-auto rounded-2xl border border-white/12 bg-[#0a1322]/95 p-4 shadow-2xl">
              <div className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    onUiSound('tab');
                    setSetTab('graphics');
                  }}
                  className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                    setTab === 'graphics' ? 'bg-white/16 text-white' : 'text-slate-400'
                  }`}
                >
                  Gráficos
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiSound('tab');
                    setSetTab('controls');
                  }}
                  className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                    setTab === 'controls' ? 'bg-white/16 text-white' : 'text-slate-400'
                  }`}
                >
                  Controles y Audio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiSound('tab');
                    setSetTab('network');
                  }}
                  className={`flex-1 rounded-lg py-1.5 font-semibold transition ${
                    setTab === 'network' ? 'bg-white/16 text-white' : 'text-slate-400'
                  }`}
                >
                  Bots y Red
                </button>
              </div>

              {setTab === 'graphics' && (
                <GraphicsSettingsPanel
                  graphics={appSettings.graphics}
                  onChange={onGraphicsChange}
                  onUiSound={onUiSound}
                />
              )}

              {setTab === 'controls' && (
                <div className="space-y-3 text-xs">
                  <div className="space-y-1 rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-200">Sensibilidad de cámara</span>
                      <span className="font-mono-tabular font-bold text-amber-300">
                        {appSettings.lookSensitivity.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={2.0}
                      step={0.05}
                      value={appSettings.lookSensitivity}
                      onChange={(e) => onSensitivityChange(Number(e.target.value))}
                      className="tb-slider w-full"
                    />
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-200">Modo de apuntado (ADS)</span>
                      <span className="text-[10px] font-bold text-sky-300">
                        {appSettings.adsMode === 'toggle' ? 'Tocar' : 'Mantener'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['toggle', 'hold'] as AdsMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            onUiSound('toggle');
                            onAdsModeChange(m);
                          }}
                          className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                            appSettings.adsMode === m
                              ? 'border-sky-300/80 bg-sky-500/20 text-white'
                              : 'border-white/10 bg-white/[0.03] text-slate-300'
                          }`}
                        >
                          {m === 'toggle' ? 'Tocar' : 'Mantener'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <span className="font-semibold text-slate-200">Pistola de Gancho</span>
                    <button
                      type="button"
                      onClick={() => {
                        onUiSound('toggle');
                        onToggleGrapple(!appSettings.grappleEnabled);
                      }}
                      className={`rounded-lg border px-3 py-1 text-[11px] font-bold ${
                        appSettings.grappleEnabled
                          ? 'border-cyan-300/60 bg-cyan-500/22 text-white'
                          : 'border-white/10 bg-white/5 text-slate-400'
                      }`}
                    >
                      {appSettings.grappleEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="space-y-1 rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-200">Recarga del gancho</span>
                      <span className="font-mono-tabular font-bold text-cyan-300">
                        {appSettings.grappleCooldown.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={4.0}
                      step={0.1}
                      value={appSettings.grappleCooldown}
                      onChange={(e) => onGrappleCooldownChange(Number(e.target.value))}
                      className="tb-slider w-full"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('toggle');
                      onToggleMute();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] py-2.5 text-xs font-bold text-white active:scale-[0.98]"
                  >
                    {appSettings.muted ? (
                      <VolumeX className="h-4 w-4 text-rose-300" />
                    ) : (
                      <Volume2 className="h-4 w-4 text-emerald-300" />
                    )}
                    {appSettings.muted ? 'Audio silenciado' : 'Audio activado'}
                  </button>
                </div>
              )}

              {setTab === 'network' && (
                <div className="space-y-3 text-xs">
                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.025] p-3">
                    <div className="flex justify-between">
                      <span className="font-semibold text-slate-200">Bots de práctica</span>
                      <span className="font-mono-tabular font-bold text-amber-300">
                        {botCount} / {MAX_PRACTICE_BOTS}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onUiSound('tap');
                          onRemoveBot();
                        }}
                        disabled={botCount <= 0}
                        className="flex items-center justify-center gap-1 rounded-lg border border-white/12 bg-white/5 py-2 text-[11px] font-bold disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" />
                        Quitar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUiSound('tap');
                          onAddBot();
                        }}
                        disabled={botCount >= MAX_PRACTICE_BOTS}
                        className="flex items-center justify-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/18 py-2 text-[11px] font-bold text-emerald-100 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Añadir
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {BEHAVIOR_LABELS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            onUiSound('toggle');
                            onSetBehavior(opt.id);
                          }}
                          className={`rounded-lg border py-1.5 text-[10px] font-bold ${
                            botBehavior === opt.id
                              ? 'border-[#ff6a1a] bg-[#ff6a1a]/20 text-white'
                              : 'border-white/10 bg-white/[0.03] text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3 text-[11px] text-slate-300">
                    <div className="font-semibold text-white">Estado LAN / ZeroTier</div>
                    <div className="mt-1 font-mono-tabular text-sky-300">
                      {netDiag.message}
                    </div>
                    {hostBestAddress && (
                      <div className="mt-1 font-mono-tabular text-[10px] text-cyan-200">
                        Host: {hostBestAddress} {hostHasZeroTier ? '(ZeroTier/VPN)' : '(LAN 0.0.0.0)'}
                      </div>
                    )}
                    <div className="mt-1 text-[10px] text-slate-400">
                      Usa el apartado Multi para ingresar la IP y puerto de ZeroTier o navegar salas locales.
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="hidden sm:block" />
      </div>
    </div>
  );
};

interface SwatchRowProps {
  label: string;
  value: string;
  swatches: Array<{ name: string; hex: string }>;
  onChange: (hex: string) => void;
}

const SwatchRow: React.FC<SwatchRowProps> = ({ label, value, swatches, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="font-semibold text-slate-300">{label}</span>
      <label className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-400">
        <span className="font-mono-tabular uppercase">{value}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-4 w-5 cursor-pointer rounded border border-white/20 bg-transparent p-0"
        />
      </label>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {swatches.map((s) => {
        const selected = value.toLowerCase() === s.hex.toLowerCase();
        return (
          <button
            key={s.hex}
            type="button"
            title={s.name}
            onClick={() => onChange(s.hex)}
            className={`h-6 w-6 rounded-lg border-2 transition duration-150 active:scale-90 ${
              selected ? 'border-white ring-2 ring-[#ff6a1a]/75' : 'border-white/20'
            }`}
            style={{ backgroundColor: s.hex }}
          />
        );
      })}
    </div>
  </div>
);
