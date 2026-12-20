import React, { useState } from 'react';
import { Car, User, Radio, Volume2, VolumeX, Trophy, RotateCcw, Pause, LogOut } from 'lucide-react';
import type { HudSnapshot, DebugSettings } from '../game/engine/GameEngine';
import type { KillFeedEntry, PlayerNetState, RoomSummary } from '../shared/protocol';
import { DebugPanel } from './DebugPanel';

// [PvP Móvil] HUD limpio sin tarjeta gigante ni velocímetro a pie:
// - Barra de vida delgada y discreta arriba + contador de munición compacto
// - Mira siempre centrada que se cierra en ADS + hitmarker inmediato
// - Atajos de teclado ocultos cuando se juega en pantalla táctil
interface GameHUDProps {
  hud: HudSnapshot;
  isTouchMode: boolean;
  room: RoomSummary | null;
  players: PlayerNetState[];
  localPlayerId: string;
  pingMs: number;
  killFeed: KillFeedEntry[];
  muted: boolean;
  debugSettings: DebugSettings;
  onDebugChange: (partial: Partial<DebugSettings>) => void;
  onToggleMute: () => void;
  onOpenRooms: () => void;
  onLeaveRoom: () => void;
  onRespawn: () => void;
  onOpenPause: () => void;
  onToggleOnFoot: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  isTouchMode,
  room,
  players,
  localPlayerId,
  pingMs,
  killFeed,
  muted,
  debugSettings,
  onDebugChange,
  onToggleMute,
  onOpenRooms,
  onLeaveRoom,
  onRespawn,
  onOpenPause,
  onToggleOnFoot,
}) => {
  const [showBoard, setShowBoard] = useState(false);
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const sortedPlayers = [...players].sort((a, b) => b.score - a.score || b.kills - a.kills);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3">
      {/* Mira siempre centrada + hitmarker inmediato */}
      {hud.alive && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div
            className="relative flex items-center justify-center transition-transform duration-75"
            style={{
              width: hud.adsActive ? 20 : 32,
              height: hud.adsActive ? 20 : 32,
            }}
          >
            <span
              className={`absolute left-1/2 top-0 h-1.5 w-[2px] -translate-x-1/2 rounded-full ${
                hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
              }`}
            />
            <span
              className={`absolute bottom-0 left-1/2 h-1.5 w-[2px] -translate-x-1/2 rounded-full ${
                hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
              }`}
            />
            <span
              className={`absolute left-0 top-1/2 h-[2px] w-1.5 -translate-y-1/2 rounded-full ${
                hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
              }`}
            />
            <span
              className={`absolute right-0 top-1/2 h-[2px] w-1.5 -translate-y-1/2 rounded-full ${
                hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
              }`}
            />
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hud.adsActive ? 'bg-sky-300' : 'bg-white/90'
              }`}
            />
            {hud.hitmarker > 0 && (
              <svg viewBox="0 0 24 24" className="absolute h-7 w-7 text-[#ff6a1a]">
                <path
                  d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>
        </div>
      )}

      {/* Aviso de reaparición */}
      {!hud.alive && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center bg-black/25">
          <div className="pointer-events-auto rounded-xl border border-red-400/40 bg-[#0d1626]/92 px-7 py-4 text-center shadow-2xl">
            <div className="font-display text-xl font-bold tracking-wide text-red-400">ELIMINADO</div>
            <div className="font-mono-tabular mt-1 text-xs text-slate-200">
              Reapareciendo en {hud.respawnTimer.toFixed(1)}s
            </div>
          </div>
        </div>
      )}

      {/* Barra superior compacta + Barra de vida delgada */}
      <div className="flex items-start justify-between gap-2">
        {/* Izquierda: info de sala + minimapa compacto debajo (libera abajo para el joystick) */}
        <div className="flex flex-col items-start gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/82 px-2.5 py-1 text-[11px] text-slate-200">
              <span className="font-display font-bold tracking-wide text-white">
                {room ? room.code : '1V1'}
              </span>
              <span className="font-mono-tabular text-sky-300">{players.length || 1}P</span>
              <span className="font-mono-tabular text-slate-400">{pingMs}ms</span>
            </div>

            <button
              type="button"
              onClick={onOpenRooms}
              title="Salas LAN"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-sky-300 transition hover:bg-[#17263f]"
            >
              <Radio className="h-3.5 w-3.5" />
            </button>

            {/* Vehículo solo como extra opcional */}
            <button
              type="button"
              onClick={onToggleOnFoot}
              title="Alternar Auto / A Pie"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-slate-200 transition hover:bg-[#17263f]"
            >
              {hud.onFoot ? <Car className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5 text-emerald-300" />}
            </button>

            <button
              type="button"
              onClick={() => setShowBoard((v) => !v)}
              title="Marcador"
              className="flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-[#0c1524]/82 px-2 text-[11px] font-semibold text-slate-100 transition hover:bg-[#17263f]"
            >
              <Trophy className="h-3 w-3 text-yellow-400" />
              <span className="font-mono-tabular">{hud.kills}</span>
            </button>

            <button
              type="button"
              onClick={onRespawn}
              title="Reaparecer"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-slate-200 transition hover:bg-[#17263f]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'Activar audio' : 'Silenciar'}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-slate-200 transition hover:bg-[#17263f]"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={onOpenPause}
              title="Pausa"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-slate-200 transition hover:bg-[#17263f]"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onLeaveRoom}
              title="Salir"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/82 text-slate-300 transition hover:bg-red-600/80 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Minimapa compacto ubicado arriba para no estorbar al joystick */}
          <div className="relative h-16 w-16 overflow-hidden rounded-full border border-white/20 bg-[#0c1524]/70 sm:h-20 sm:w-20">
            <svg viewBox="-1 -1 2 2" className="h-full w-full">
              <circle cx="0" cy="0" r="0.65" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="0.02" />
              {hud.radar.map((b, i) => (
                <circle
                  key={i}
                  cx={b.dx * 0.9}
                  cy={b.dz * 0.9}
                  r={b.kind === 'enemy' ? 0.12 : b.kind === 'drone' ? 0.08 : 0.06}
                  fill={
                    b.kind === 'enemy'
                      ? '#ef4444'
                      : b.kind === 'drone'
                        ? '#38bdf8'
                        : b.kind === 'repair'
                          ? '#22c55e'
                          : '#f59e0b'
                  }
                />
              ))}
              <circle cx="0" cy="0" r="0.09" fill="#ffffff" />
            </svg>
          </div>
        </div>

        {/* Centro superior: Barra de vida delgada y discreta + munición compacta */}
        <div className="fixed left-1/2 top-3 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/15 bg-[#0c1524]/78 px-3 py-1">
          <div className="flex items-center gap-1.5">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/15 sm:w-36">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hpPct}%`,
                  backgroundColor: hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
            <span className="font-mono-tabular text-[11px] font-bold text-white">{hud.hp}</span>
          </div>
          <span className="h-3 w-[1px] bg-white/15" />
          <div className="font-mono-tabular text-[11px] font-bold text-amber-300">
            {hud.reloading ? 'REC...' : `${hud.ammo}/${hud.magSize}`}
          </div>
        </div>

        {/* Derecha: Debug colapsable + killfeed */}
        <div className="flex flex-col items-end gap-1.5">
          <DebugPanel
            fps={hud.fps}
            drawCalls={hud.drawCalls}
            triangles={hud.triangles}
            settings={debugSettings}
            onChange={onDebugChange}
          />
          {killFeed.length > 0 && (
            <div className="flex flex-col items-end gap-1">
              {killFeed.slice(0, 3).map((kf) => (
                <div
                  key={kf.id}
                  className="rounded-md bg-[#0c1524]/80 px-2 py-0.5 text-[10px] font-medium text-slate-200"
                >
                  <span className="font-semibold text-[#ff9352]">{kf.killerName}</span>
                  <span className="mx-1 text-slate-400">{kf.cause}</span>
                  <span className="font-semibold text-white">{kf.victimName}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tabla de sala opcional */}
      {showBoard && (
        <div className="pointer-events-auto fixed left-1/2 top-16 z-30 w-full max-w-sm -translate-x-1/2 rounded-xl border border-white/15 bg-[#0c1524]/95 p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-white">
              Marcador · {room?.code ?? '1V1'}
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
            <div className="grid grid-cols-[1fr_40px_40px_52px] px-2 pb-1 text-[11px] text-slate-400">
              <span>Piloto</span>
              <span className="text-right">K</span>
              <span className="text-right">D</span>
              <span className="text-right">Pts</span>
            </div>
            {sortedPlayers.map((p) => (
              <div
                key={p.id}
                className={`grid grid-cols-[1fr_40px_40px_52px] rounded-md px-2 py-1 ${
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

      {/* Pie discreto: solo en escritorio (teclado), oculto en móvil/táctil */}
      {!isTouchMode && (
        <div className="flex items-end justify-end">
          <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0c1524]/72 px-3 py-1 text-[10px] font-medium text-slate-300">
            <span>WASD · Mover</span>
            <span className={hud.adsActive ? 'text-sky-300' : ''}>Q · ADS</span>
            <span>C · Slide</span>
            <span>Space · Salto</span>
            <span>R · Recargar</span>
            {!hud.onFoot && (
              <span className="font-mono-tabular font-bold text-white">{hud.speedKmh} KM/H</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
