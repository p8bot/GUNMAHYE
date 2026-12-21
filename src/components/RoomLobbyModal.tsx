import React, { useState } from 'react';
import { Plus, RefreshCw, Users, X, LogIn, Copy, Check, ChevronDown, ChevronUp, Map as MapIcon } from 'lucide-react';
import type { GameModeId, RoomSummary } from '../shared/protocol';
import type { NetworkDiagnostic } from '../game/network/NetworkClient';
import { MAP_CATALOG, MAP_ORDER, type MapId } from '../game/world/mapDefs';

interface RoomLobbyModalProps {
  rooms: RoomSummary[];
  currentRoomCode: string | null;
  errorMessage: string | null;
  serverUrl: string;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  netDiag?: NetworkDiagnostic;
  p2pStatus: 'idle' | 'hosting' | 'connected' | 'connecting' | 'error';
  onServerUrlSave: (url: string) => void;
  onRetryConnect?: () => void;
  onRefresh: () => void;
  onCreate: (name: string, mode: GameModeId, maxPlayers: number) => void;
  onJoin: (code: string) => void;
  onClose: () => void;
  mapId: MapId;
  onSelectMap: (id: MapId) => void;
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
  netDiag,
  p2pStatus,
  onServerUrlSave,
  onRetryConnect,
  onRefresh,
  onCreate,
  onJoin,
  onClose,
  mapId,
  onSelectMap,
}) => {
  const [roomName, setRoomName] = useState('Sala Ninja');
  const [mode, setMode] = useState<GameModeId>('deathmatch');
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [joinCode, setJoinCode] = useState('');
  const [serverDraft, setServerDraft] = useState(serverUrl);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate(roomName.trim() || 'Sala Ninja', mode, maxPlayers);
  };

  const handleCodeJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    onJoin(joinCode.trim().toUpperCase());
  };

  const copyCode = async () => {
    if (!currentRoomCode) return;
    try {
      await navigator.clipboard.writeText(currentRoomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const hostAddr = netDiag?.serverInfo
    ? `${netDiag.serverInfo.zeroTierIp || netDiag.serverInfo.primaryIp}:${netDiag.serverInfo.port}`
    : null;

  const modeBadge =
    connStatus === 'connected'
      ? { text: `Directo ZeroTier/LAN conectado${hostAddr ? ` · ${hostAddr}` : ''}`, cls: 'text-emerald-400' }
      : netDiag?.phase === 'timeout'
        ? { text: netDiag.message, cls: 'text-amber-300' }
        : netDiag?.phase === 'refused' || netDiag?.phase === 'mixed_content'
          ? { text: netDiag.message, cls: 'text-rose-300' }
          : p2pStatus === 'hosting' || p2pStatus === 'connected'
            ? { text: 'Sala Online P2P activa', cls: 'text-sky-300' }
            : { text: netDiag?.message || 'Directo IP:Puerto listo (ZeroTier / LAN)', cls: 'text-sky-300' };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/75 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0e1728] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-white">Salas Multijugador</h2>
            <p className={`text-[11px] font-medium ${modeBadge.cls}`}>{modeBadge.text}</p>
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

        <div className="tb-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {errorMessage && (
            <div className="rounded-lg border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-xs font-medium text-red-200">
              {errorMessage}
            </div>
          )}

          {/* Código actual si estás dentro de una sala */}
          {currentRoomCode && (
            <div className="flex items-center justify-between rounded-lg border border-sky-400/40 bg-sky-500/15 px-4 py-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-200">
                  Tu código para invitar amigos
                </div>
                <div className="font-mono-tabular text-2xl font-bold tracking-[0.22em] text-white">
                  {currentRoomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="flex items-center gap-1.5 rounded-lg bg-sky-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-300"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          )}

          {/* Unirse rápido con código (funciona directo entre teléfonos por P2P o LAN) */}
          <form onSubmit={handleCodeJoin} className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Unirse con código
            </h3>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={6}
                placeholder="Ej. K7M2P"
                className="font-mono-tabular flex-1 rounded-lg border border-white/15 bg-[#09101e] px-3.5 py-2.5 text-sm uppercase tracking-wider text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a]"
              />
              <button
                type="submit"
                className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#ff6a1a] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#ff7d38]"
              >
                <LogIn className="h-4 w-4" />
                Unirse
              </button>
            </div>
          </form>

          {/* Crear nueva sala (SIEMPRE funciona en teléfono/APK vía P2P o servidor LAN) */}
          <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-white/10 bg-[#09101e] p-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Crear nueva sala
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                maxLength={28}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Nombre de la sala"
                className="rounded-lg border border-white/15 bg-[#0e1728] px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a] sm:col-span-2"
              />
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="rounded-lg border border-white/15 bg-[#0e1728] px-3 py-2 text-sm text-white outline-none focus:border-[#ff6a1a]"
              >
                {[2, 4, 6, 8, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} jugadores
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <MapIcon className="h-3.5 w-3.5 text-cyan-300" />
                  Mapa de la sala
                </span>
                <span className="text-[10px] font-semibold text-cyan-200">
                  {MAP_CATALOG[mapId].name} · {MAP_CATALOG[mapId].styleTag}
                </span>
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
                      className={`flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition active:scale-[0.98] ${
                        active
                          ? 'border-cyan-300/80 bg-cyan-500/25 text-white'
                          : 'border-white/10 bg-[#0e1728] text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="text-[11px] font-bold leading-tight">{info.shortLabel}</span>
                      <span className="text-[9px] uppercase tracking-wide text-slate-400">{info.styleTag}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-1 rounded-lg bg-[#0e1728] p-1">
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
                className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-white px-5 py-2.5 text-xs font-bold text-slate-900 transition hover:bg-slate-200 active:scale-95"
              >
                <Plus className="h-4 w-4" />
                Crear y Entrar
              </button>
            </div>
          </form>

          {/* Lista de salas del servidor LAN (solo cuando hay servidor conectado) */}
          {rooms.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Salas en servidor LAN ({rooms.length})
              </h3>
              <div className="divide-y divide-white/10 overflow-hidden rounded-lg border border-white/10 bg-[#09101e]">
                {rooms.map((room) => {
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
                })}
              </div>
            </div>
          )}

          {/* Configuración opcional de servidor LAN/IP */}
          <div className="border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 hover:text-slate-200"
            >
              <span>Servidor LAN dedicado (opcional / avanzado)</span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showAdvanced && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onServerUrlSave(serverDraft.trim());
                }}
                className="mt-2.5 flex items-center gap-2 rounded-lg border border-white/10 bg-[#09101e] p-2.5"
              >
                <input
                  type="text"
                  value={serverDraft}
                  onChange={(e) => setServerDraft(e.target.value)}
                  placeholder="ej. 192.168.1.25:3000"
                  className="font-mono-tabular flex-1 rounded-md border border-white/15 bg-[#0e1728] px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-[#ff6a1a]"
                />
                <button
                  type="submit"
                  className="whitespace-nowrap rounded-md border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  Conectar
                </button>
                {onRetryConnect && (netDiag?.phase === 'timeout' || netDiag?.phase === 'refused' || netDiag?.phase === 'error') && (
                  <button
                    type="button"
                    onClick={onRetryConnect}
                    className="whitespace-nowrap rounded-md border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                  >
                    Reintentar
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
