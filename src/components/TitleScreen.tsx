import React from 'react';
import {
  Play,
  Radio,
  Palette,
  SlidersHorizontal,
  Settings,
  Volume2,
  VolumeX,
  Map as MapIcon,
} from 'lucide-react';
import type { AnimRigColors } from '../game/core/animRig';
import { PLAYER_WEAPONS, type PlayerWeaponId } from '../game/core/weaponSystem';
import { MAP_CATALOG, MAP_ORDER, type MapId } from '../game/world/mapDefs';

interface TitleScreenProps {
  playerName: string;
  onNameChange: (name: string) => void;
  ninjaColors: AnimRigColors;
  weaponId: PlayerWeaponId;
  botCount: number;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  p2pStatus: 'idle' | 'hosting' | 'connected' | 'connecting' | 'error';
  roomCode: string | null;
  roomCount: number;
  muted: boolean;
  onToggleMute: () => void;
  onQuickPlay: () => void;
  onOpenLan: () => void;
  onOpenCharacter: () => void;
  onOpenHudEditor: () => void;
  onOpenSettings: () => void;
  onOrbit: (dx: number) => void;
  mapId: MapId;
  onSelectMap: (id: MapId) => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  playerName,
  onNameChange,
  ninjaColors,
  weaponId,
  botCount,
  connStatus,
  p2pStatus,
  roomCode,
  roomCount,
  muted,
  onToggleMute,
  onQuickPlay,
  onOpenLan,
  onOpenCharacter,
  onOpenHudEditor,
  onOpenSettings,
  onOrbit,
  mapId,
  onSelectMap,
}) => {
  const dragRef = React.useRef<{ active: boolean; lastX: number; pointerId: number }>({
    active: false,
    lastX: 0,
    pointerId: -1,
  });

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

  const statusText =
    connStatus === 'connected'
      ? 'LAN conectado'
      : p2pStatus === 'hosting' || p2pStatus === 'connected'
        ? 'Sala P2P activa'
        : p2pStatus === 'connecting' || connStatus === 'connecting'
          ? 'Conectando red...'
          : 'Modo local · P2P listo';

  const statusDotColor =
    connStatus === 'connected'
      ? 'bg-emerald-400'
      : p2pStatus === 'hosting' || p2pStatus === 'connected'
        ? 'bg-sky-400'
        : 'bg-amber-400';

  const statusMeta = roomCode
    ? `Sala ${roomCode}`
    : connStatus === 'connected'
      ? `${roomCount} salas LAN`
      : `${botCount} bots listos`;

  const weaponSpec = PLAYER_WEAPONS[weaponId];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-6 md:p-8">
      {/* Gradiente lateral para lectura nítida sin tapar al personaje 3D */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(102deg, rgba(8,14,26,0.88) 0%, rgba(8,14,26,0.52) 40%, rgba(8,14,26,0.08) 72%, rgba(8,14,26,0.32) 100%)',
        }}
      />

      {/* Zona táctil derecha para girar alrededor del personaje en el lobby */}
      <div
        className="pointer-events-auto fixed bottom-0 right-0 top-14 w-[48%] touch-none"
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        aria-label="Arrastrar para rotar personaje"
      />

      {/* Barra superior: estado de red / sala y silencio */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onOpenLan}
          className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/88 px-3 py-1.5 text-[11px] font-medium text-slate-200 transition active:scale-95"
        >
          <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
          <span className="font-mono-tabular uppercase tracking-wide">{statusText}</span>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <span className="font-mono-tabular text-sky-300">{statusMeta}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Activar sonido' : 'Silenciar'}
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/88 text-slate-100 transition active:scale-95"
        >
          {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4 text-emerald-300" />}
        </button>
      </div>

      {/* Columna principal anclada a la izquierda */}
      <div className="pointer-events-auto relative z-10 my-auto max-w-sm space-y-3 sm:space-y-4">
        <div>
          <svg
            viewBox="0 0 380 86"
            className="h-auto w-56 sm:w-68 md:w-80"
            role="img"
            aria-label="Torque Bay"
          >
            <defs>
              <linearGradient id="tbOrange" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ff6a1a" />
                <stop offset="100%" stopColor="#ffb347" />
              </linearGradient>
            </defs>
            <polygon points="0,12 22,12 10,74 0,74" fill="url(#tbOrange)" />
            <polygon points="28,12 38,12 26,74 16,74" fill="#f8fafc" />
            <text
              x="48"
              y="54"
              fill="#f8fafc"
              fontFamily="Chakra Petch, system-ui, sans-serif"
              fontWeight="700"
              fontSize="50"
              letterSpacing="1.5"
            >
              TORQUE
            </text>
            <text
              x="50"
              y="78"
              fill="url(#tbOrange)"
              fontFamily="Chakra Petch, system-ui, sans-serif"
              fontWeight="700"
              fontSize="24"
              letterSpacing="8"
            >
              BAY
            </text>
          </svg>
          <p className="mt-1 text-xs leading-relaxed text-slate-200/90 sm:text-sm">
            Combate táctico PvP en tercera persona con salas LAN/P2P y controles táctiles personalizables.
          </p>
        </div>

        {/* Nombre de jugador */}
        <div>
          <label htmlFor="tb-name" className="sr-only">
            Nombre de jugador
          </label>
          <input
            id="tb-name"
            type="text"
            maxLength={16}
            value={playerName}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Tu nombre"
            className="w-full rounded-lg border border-white/20 bg-[#0c1524]/92 px-3.5 py-2 text-sm font-medium text-white placeholder-slate-400 outline-none transition focus:border-[#ff6a1a]"
          />
        </div>

        {/* Selector rápido de mapa (vista previa 3D en vivo) */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
            <MapIcon className="h-3 w-3 text-cyan-300" />
            <span>Mapa</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MAP_ORDER.map((id) => {
              const info = MAP_CATALOG[id];
              const active = mapId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectMap(id)}
                  className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left transition active:scale-95 ${
                    active
                      ? 'border-cyan-300/80 bg-cyan-500/25 text-white'
                      : 'border-white/15 bg-[#0c1524]/88 text-slate-300 hover:bg-[#13223b]'
                  }`}
                >
                  <span className="text-[11px] font-bold leading-tight">{info.shortLabel}</span>
                  <span className="text-[9px] uppercase tracking-wide text-slate-300/80">{info.styleTag}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Acciones principales */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onQuickPlay}
            className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-[#ff6a1a] px-5 py-3 font-display text-sm font-bold tracking-wide text-white shadow-lg transition hover:bg-[#ff7d38] active:scale-[0.98]"
          >
            <Play className="h-4 w-4 fill-current" />
            {roomCode ? `Entrar a Sala ${roomCode}` : 'Jugar · Partida Rápida'}
          </button>

          <button
            type="button"
            onClick={onOpenLan}
            className="flex items-center justify-center gap-2 rounded-lg border border-sky-400/35 bg-[#0c1524]/92 px-3 py-2.5 text-xs font-bold text-sky-100 transition hover:bg-[#13223b] active:scale-[0.98]"
          >
            <Radio className="h-4 w-4 text-sky-400" />
            Multijugador LAN
          </button>

          <button
            type="button"
            onClick={onOpenCharacter}
            className="flex items-center justify-center gap-2 rounded-lg border border-amber-400/30 bg-[#0c1524]/92 px-3 py-2.5 text-xs font-bold text-amber-100 transition hover:bg-[#1a2234] active:scale-[0.98]"
          >
            <Palette className="h-4 w-4 text-amber-400" />
            Personaje y Armas
          </button>

          <button
            type="button"
            onClick={onOpenHudEditor}
            className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/90 px-3 py-2.5 text-xs font-semibold text-slate-100 transition hover:bg-[#16233a] active:scale-[0.98]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#ff8b4d]" />
            Editor de HUD
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/90 px-3 py-2.5 text-xs font-semibold text-slate-100 transition hover:bg-[#16233a] active:scale-[0.98]"
          >
            <Settings className="h-3.5 w-3.5 text-slate-300" />
            Configuración
          </button>
        </div>

        {/* Resumen discreto del equipamiento activo */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm border border-white/40"
            style={{ backgroundColor: ninjaColors.suit }}
          />
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm border border-white/40"
            style={{ backgroundColor: ninjaColors.belt }}
          />
          <span className="font-semibold text-white">{weaponSpec.label}</span>
          <span aria-hidden="true">·</span>
          <span className="text-cyan-200">{MAP_CATALOG[mapId].shortLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{botCount} bots</span>
        </div>
      </div>

      {/* Pie mínimo táctil sin atajos de teclado */}
      <div className="relative z-10 text-[11px] font-medium text-slate-300/80">
        Arrastra a la derecha para ver tu personaje
      </div>
    </div>
  );
};
