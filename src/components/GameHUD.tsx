import React, { useState } from 'react';
import { Car, Radio, Volume2, VolumeX, Trophy, RotateCcw, Pause, LogOut } from 'lucide-react';
import type { HudSnapshot, DebugSettings } from '../game/engine/GameEngine';
import type { KillFeedEntry, PlayerNetState, RoomSummary, VehicleConfig } from '../shared/protocol';
import { WEAPON_CATALOG } from '../shared/protocol';
import { DebugPanel } from './DebugPanel';

interface GameHUDProps {
  hud: HudSnapshot;
  room: RoomSummary | null;
  players: PlayerNetState[];
  localPlayerId: string;
  pingMs: number;
  killFeed: KillFeedEntry[];
  vehicle: VehicleConfig;
  muted: boolean;
  debugSettings: DebugSettings;
  onDebugChange: (partial: Partial<DebugSettings>) => void;
  onToggleMute: () => void;
  onOpenGarage: () => void;
  onOpenRooms: () => void;
  onLeaveRoom: () => void;
  onRespawn: () => void;
  onOpenPause: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  room,
  players,
  localPlayerId,
  pingMs,
  killFeed,
  vehicle,
  muted,
  debugSettings,
  onDebugChange,
  onToggleMute,
  onOpenGarage,
  onOpenRooms,
  onLeaveRoom,
  onRespawn,
  onOpenPause,
}) => {
  const [showBoard, setShowBoard] = useState(false);
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const weapon = WEAPON_CATALOG[vehicle.weapon];
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score || b.kills - a.kills);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-4">
      {/* Subtle center reticle & hitmarker */}
      {hud.alive && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="relative h-6 w-6">
            <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-white/40" />
            {hud.hitmarker > 0 && (
              <svg viewBox="0 0 24 24" className="h-6 w-6 text-[#ff7b1c]">
                <path
                  d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
        </div>
      )}

      {/* Knocked-out respawn overlay */}
      {!hud.alive && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center bg-black/25">
          <div className="pointer-events-auto rounded-xl border border-red-400/40 bg-[#0d1626]/92 px-8 py-5 text-center shadow-2xl">
            <div className="font-display text-2xl font-bold tracking-wide text-red-400">ELIMINADO</div>
            <div className="font-mono-tabular mt-1 text-sm text-slate-200">
              Reapareciendo en {hud.respawnTimer.toFixed(1)}s
            </div>
          </div>
        </div>
      )}

      {/* Top Row: Room badge + actions (left) | Killfeed + Debug Panel (right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/88 px-3 py-1.5 text-xs text-slate-200">
            <span className="font-display font-bold tracking-wide text-white">
              {room ? room.code : 'LAN'}
            </span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>{room ? room.name : 'Arena'}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono-tabular text-sky-300">{players.length}P</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono-tabular text-slate-300">{pingMs}ms</span>
          </div>

          <button
            type="button"
            onClick={onOpenGarage}
            title="Garaje"
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/88 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-[#17263f]"
          >
            <Car className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">Garaje</span>
          </button>

          <button
            type="button"
            onClick={onOpenRooms}
            title="Salas LAN"
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/88 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-[#17263f]"
          >
            <Radio className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">Salas</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBoard((v) => !v)}
            title="Marcador"
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/88 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-[#17263f]"
          >
            <Trophy className="h-3.5 w-3.5 text-yellow-400" />
            <span className="font-mono-tabular">{hud.score}</span>
          </button>

          <button
            type="button"
            onClick={onRespawn}
            title="Reaparecer (R)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/88 text-slate-200 transition hover:bg-[#17263f]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? 'Activar audio' : 'Silenciar'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/88 text-slate-200 transition hover:bg-[#17263f]"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onOpenPause}
            title="Pausa (Esc)"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/88 text-slate-200 transition hover:bg-[#17263f]"
          >
            <Pause className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onLeaveRoom}
            title="Salir al menú"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/88 text-slate-300 transition hover:bg-red-600/80 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Top-Right: Debug panel + compact killfeed */}
        <div className="flex flex-col items-end gap-2">
          <DebugPanel
            fps={hud.fps}
            drawCalls={hud.drawCalls}
            triangles={hud.triangles}
            settings={debugSettings}
            onChange={onDebugChange}
          />
          {killFeed.length > 0 && (
            <div className="flex flex-col items-end gap-1">
              {killFeed.slice(0, 4).map((kf) => (
                <div
                  key={kf.id}
                  className="rounded-md bg-[#0c1524]/82 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                >
                  <span className="font-semibold text-[#ff9352]">{kf.killerName}</span>
                  <span className="mx-1.5 text-slate-400">{kf.cause}</span>
                  <span className="font-semibold text-white">{kf.victimName}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Optional compact scoreboard modal */}
      {showBoard && (
        <div className="pointer-events-auto fixed left-1/2 top-20 z-30 w-full max-w-md -translate-x-1/2 rounded-xl border border-white/15 bg-[#0c1524]/95 p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold tracking-wide text-white">
              Tabla de Sala · {room?.code}
            </h3>
            <button
              type="button"
              onClick={() => setShowBoard(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Cerrar
            </button>
          </div>
          <div className="space-y-1 text-xs">
            <div className="grid grid-cols-[1fr_48px_48px_64px] px-2 pb-1 text-[11px] text-slate-400">
              <span>Piloto</span>
              <span className="text-right">K</span>
              <span className="text-right">D</span>
              <span className="text-right">Pts</span>
            </div>
            {sortedPlayers.map((p) => (
              <div
                key={p.id}
                className={`grid grid-cols-[1fr_48px_48px_64px] rounded-md px-2 py-1.5 ${
                  p.id === localPlayerId ? 'bg-[#ff6a1a]/20 text-white' : 'text-slate-200'
                }`}
              >
                <span className="truncate font-medium">{p.name}</span>
                <span className="font-mono-tabular text-right">{p.kills}</span>
                <span className="font-mono-tabular text-right text-slate-400">{p.deaths}</span>
                <span className="font-mono-tabular text-right font-bold text-[#ff9352]">{p.score}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Row: Mini-Radar (left) | Speed/HP/Nitro/Weapons cluster (right) */}
      <div className="flex items-end justify-between gap-4">
        {/* Mini Radar */}
        <div className="relative h-24 w-24 overflow-hidden rounded-full border border-white/20 bg-[#0c1524]/82 sm:h-28 sm:w-28">
          <svg viewBox="-1 -1 2 2" className="h-full w-full">
            <circle cx="0" cy="0" r="0.65" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="0.02" />
            <line x1="-1" y1="0" x2="1" y2="0" stroke="rgba(255,255,255,0.08)" strokeWidth="0.02" />
            <line x1="0" y1="-1" x2="0" y2="1" stroke="rgba(255,255,255,0.08)" strokeWidth="0.02" />
            {hud.radar.map((b, i) => (
              <circle
                key={i}
                cx={b.dx * 0.9}
                cy={b.dz * 0.9}
                r={b.kind === 'enemy' ? 0.095 : b.kind === 'drone' ? 0.08 : 0.06}
                fill={
                  b.kind === 'enemy'
                    ? '#ef4444'
                    : b.kind === 'drone'
                      ? '#38bdf8'
                      : b.kind === 'repair'
                        ? '#22c55e'
                        : b.kind === 'nitro'
                          ? '#0ea5e9'
                          : '#f59e0b'
                }
              />
            ))}
            <circle cx="0" cy="0" r="0.085" fill="#ffffff" />
          </svg>
        </div>

        {/* Speedometer, HP, Nitro & Weapon Readout */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-end gap-4 rounded-xl border border-white/15 bg-[#0c1524]/88 px-4 py-3">
            {/* Bars column */}
            <div className="w-36 space-y-2 sm:w-44">
              <div>
                <div className="mb-0.5 flex justify-between text-[11px] font-semibold">
                  <span className="text-slate-300">Blindaje</span>
                  <span className="font-mono-tabular text-white">
                    {hud.hp}/{hud.maxHp}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full transition-all duration-100"
                    style={{
                      width: `${hpPct}%`,
                      backgroundColor: hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#f59e0b' : '#ef4444',
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-0.5 flex justify-between text-[11px] font-semibold">
                  <span className="text-slate-300">Nitro</span>
                  <span className="font-mono-tabular text-sky-300">{hud.nitro}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full bg-sky-400 transition-all duration-75"
                    style={{ width: `${hud.nitro}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5 text-[10px] font-medium text-slate-300">
                <span className={hud.weaponCdRatio <= 0.05 ? 'text-[#ff9352]' : 'text-slate-500'}>
                  F · {weapon.name}
                </span>
                <span className={hud.mineCdRatio <= 0.05 ? 'text-red-400' : 'text-slate-500'}>
                  E · Mina
                </span>
              </div>
            </div>

            {/* Digital Speedometer */}
            <div className="border-l border-white/10 pl-4 text-right">
              <div
                className={`font-display font-mono-tabular text-4xl font-bold leading-none ${
                  hud.boostActive ? 'text-sky-300' : 'text-white'
                }`}
              >
                {hud.speedKmh}
              </div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                KM/H
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
