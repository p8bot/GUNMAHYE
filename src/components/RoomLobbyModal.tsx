import React, { useState } from 'react';
import { Plus, RefreshCw, Users, X, LogIn } from 'lucide-react';
import type { GameModeId, RoomSummary } from '../shared/protocol';

interface RoomLobbyModalProps {
  rooms: RoomSummary[];
  currentRoomCode: string | null;
  errorMessage: string | null;
  serverUrl: string;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  onServerUrlSave: (url: string) => void;
  onRefresh: () => void;
  onCreate: (name: string, mode: GameModeId, maxPlayers: number) => void;
  onJoin: (code: string) => void;
  onClose: () => void;
}

const MODE_LABELS: Record<GameModeId, string> = {
  deathmatch: 'PvP Arena',
  freeroam: 'Libre',
  derby: 'Derby',
};

export const RoomLobbyModal: React.FC<RoomLobbyModalProps> = ({
  rooms,
  currentRoomCode,
  errorMessage,
  serverUrl,
  connStatus,
  onServerUrlSave,
  onRefresh,
  onCreate,
  onJoin,
  onClose,
}) => {
  const [roomName, setRoomName] = useState('Sala Costa LAN');
  const [mode, setMode] = useState<GameModeId>('deathmatch');
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [joinCode, setJoinCode] = useState('');
  const [serverDraft, setServerDraft] = useState(serverUrl);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate(roomName.trim() || 'Sala LAN', mode, maxPlayers);
  };

  const handleCodeJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    onJoin(joinCode.trim().toUpperCase());
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/70 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0e1728] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold tracking-wide text-white">Salas LAN</h2>
            <p className="text-xs text-slate-400">
              Conecta varios dispositivos o pestañas a la misma sala en tiempo real.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-slate-200 transition hover:bg-white/10"
              title="Actualizar salas"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-slate-200 transition hover:bg-white/10"
              title="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="tb-scroll flex-1 space-y-6 overflow-y-auto p-6">
          {errorMessage && (
            <div className="rounded-lg border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-medium text-red-200">
              {errorMessage}
            </div>
          )}

          {/* LAN/Remote Server Endpoint (essential for Android APK) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onServerUrlSave(serverDraft.trim());
            }}
            className="space-y-1.5 rounded-lg border border-white/10 bg-[#09101e] p-3"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-slate-400">
                Servidor LAN / URL (para APK)
              </span>
              <span
                className={
                  connStatus === 'connected'
                    ? 'font-medium text-emerald-400'
                    : connStatus === 'connecting'
                      ? 'font-medium text-amber-400'
                      : 'font-medium text-red-400'
                }
              >
                {connStatus === 'connected'
                  ? 'Conectado'
                  : connStatus === 'connecting'
                    ? 'Conectando...'
                    : 'Sin conexión'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={serverDraft}
                onChange={(e) => setServerDraft(e.target.value)}
                placeholder="Vacío = servidor actual · ej. 192.168.1.25:3000"
                className="font-mono-tabular flex-1 rounded-md border border-white/15 bg-[#0e1728] px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a]"
              />
              <button
                type="submit"
                className="whitespace-nowrap rounded-md border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Conectar
              </button>
            </div>
          </form>

          {/* Join by code */}
          <form onSubmit={handleCodeJoin} className="flex items-center gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="Código de sala (ej. SOL01)"
              className="font-mono-tabular flex-1 rounded-lg border border-white/15 bg-[#09101e] px-3.5 py-2.5 text-sm uppercase tracking-wider text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a]"
            />
            <button
              type="submit"
              className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15"
            >
              <LogIn className="h-4 w-4" />
              Unirse
            </button>
          </form>

          {/* Active rooms list */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Salas disponibles ({rooms.length})
            </h3>
            <div className="divide-y divide-white/10 overflow-hidden rounded-lg border border-white/10 bg-[#09101e]">
              {rooms.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  No hay salas activas. Crea una abajo.
                </div>
              ) : (
                rooms.map((room) => {
                  const isCurrent = room.code === currentRoomCode;
                  const full = room.playerCount >= room.maxPlayers;
                  return (
                    <div
                      key={room.code}
                      className="flex items-center justify-between gap-4 px-4 py-3 transition hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-white">{room.name}</span>
                          {isCurrent && (
                            <span className="text-xs font-medium text-[#ff8b4d]">Actual</span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                          <span className="font-mono-tabular text-slate-300">{room.code}</span>
                          <span aria-hidden="true">·</span>
                          <span>{MODE_LABELS[room.mode]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular inline-flex items-center gap-1">
                            <Users className="h-3 w-3" />
                            {room.playerCount}/{room.maxPlayers}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={full || isCurrent}
                        onClick={() => onJoin(room.code)}
                        className="whitespace-nowrap rounded-lg bg-[#ff6a1a] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#ff7d38] disabled:bg-slate-700 disabled:text-slate-400"
                      >
                        {isCurrent ? 'Dentro' : full ? 'Llena' : 'Entrar'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Create room */}
          <form onSubmit={handleCreate} className="space-y-3 border-t border-white/10 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Crear nueva sala
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                maxLength={28}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Nombre de la sala"
                className="rounded-lg border border-white/15 bg-[#09101e] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a] sm:col-span-2"
              />
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-[#09101e] px-3 py-2 text-sm text-white outline-none focus:border-[#ff6a1a]"
              >
                {[4, 6, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    {n} jugadores
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-[#09101e] p-1">
                {(['deathmatch', 'freeroam', 'derby'] as GameModeId[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                      mode === m ? 'bg-[#ff6a1a] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-white px-5 py-2.5 text-xs font-bold text-slate-900 transition hover:bg-slate-200"
              >
                <Plus className="h-4 w-4" />
                Crear y Entrar
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
