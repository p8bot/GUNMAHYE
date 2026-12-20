import React from 'react';
import { Car, Radio, Play, Volume2, VolumeX } from 'lucide-react';
import { CHASSIS_CATALOG, type VehicleConfig } from '../shared/protocol';

interface TitleScreenProps {
  playerName: string;
  onNameChange: (name: string) => void;
  vehicle: VehicleConfig;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  roomCount: number;
  muted: boolean;
  onToggleMute: () => void;
  onQuickPlay: () => void;
  onOpenRooms: () => void;
  onOpenGarage: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  playerName,
  onNameChange,
  vehicle,
  connStatus,
  roomCount,
  muted,
  onToggleMute,
  onQuickPlay,
  onOpenRooms,
  onOpenGarage,
}) => {
  const chassis = CHASSIS_CATALOG[vehicle.chassis];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10">
      {/* Subtle scrim on left & bottom for legible title lockup without hiding sunlit 3D world */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(10,17,30,0.82) 0%, rgba(10,17,30,0.42) 38%, rgba(10,17,30,0.08) 70%, rgba(10,17,30,0.35) 100%)',
        }}
      />

      {/* Top minimal row */}
      <div className="flex items-center justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-3 text-xs font-medium text-slate-200">
          <span className="font-mono-tabular uppercase tracking-wider text-slate-300">
            {connStatus === 'connected'
              ? 'LAN Ready'
              : connStatus === 'connecting'
                ? 'Conectando...'
                : 'Modo Local · 1v1 Bot'}
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="font-mono-tabular text-slate-300">
            {connStatus === 'connected' ? `${roomCount} Salas Activas` : 'Listo para jugar'}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Activar sonido' : 'Silenciar'}
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-[#0d1626]/85 text-slate-100 transition hover:bg-[#16233a]"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>

      {/* Left-anchored bespoke SVG lockup & compact play panel */}
      <div className="pointer-events-auto my-auto max-w-md space-y-6">
        <div>
          {/* Bespoke inline SVG wordmark */}
          <svg
            viewBox="0 0 380 86"
            className="h-auto w-72 md:w-88"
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
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-200">
            Sandbox PvP vehicular en tiempo real con salas LAN y garaje modular.
          </p>
        </div>

        {/* Driver name & selected vehicle summary */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label htmlFor="tb-name" className="sr-only">
              Nombre de piloto
            </label>
            <input
              id="tb-name"
              type="text"
              maxLength={16}
              value={playerName}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="Tu nombre"
              className="w-full rounded-lg border border-white/20 bg-[#0d1626]/90 px-3.5 py-2.5 text-sm font-medium text-white placeholder-slate-400 outline-none transition focus:border-[#ff6a1a]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onQuickPlay}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#ff6a1a] px-6 py-3 font-display text-sm font-bold tracking-wide text-white shadow-lg transition hover:bg-[#ff7d38] active:scale-95"
            >
              <Play className="h-4 w-4 fill-current" />
              Jugar Ahora
            </button>

            <button
              type="button"
              onClick={onOpenRooms}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/20 bg-[#0d1626]/90 px-4 py-3 text-sm font-semibold text-slate-100 transition hover:bg-[#17243d]"
            >
              <Radio className="h-4 w-4 text-sky-400" />
              Salas LAN
            </button>

            <button
              type="button"
              onClick={onOpenGarage}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/20 bg-[#0d1626]/90 px-4 py-3 text-sm font-semibold text-slate-100 transition hover:bg-[#17243d]"
            >
              <Car className="h-4 w-4 text-amber-400" />
              Garaje
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm border border-white/40"
              style={{ backgroundColor: vehicle.paintColor }}
            />
            <span>{chassis.name}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{vehicle.weapon}</span>
            <span aria-hidden="true">·</span>
            <span>{chassis.maxHp} HP</span>
          </div>
        </div>
      </div>

      {/* Single flat control hint line (desktop only) */}
      <div className="hidden text-xs font-medium tracking-wide text-slate-200/90 md:block">
        WASD Mover · Q ADS · C Slide · Space Salto · R Recargar · G Auto/A Pie
      </div>
    </div>
  );
};
