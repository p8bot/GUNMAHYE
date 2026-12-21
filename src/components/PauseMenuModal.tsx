import React, { useState } from 'react';
import {
  Pause,
  Play,
  Plus,
  Minus,
  RotateCcw,
  HeartPulse,
  Box,
  Volume2,
  VolumeX,
  Crosshair,
  Shield,
  Users,
  SlidersHorizontal,
  Smartphone,
  Radio,
  Home,
  Anchor,
  Map as MapIcon,
  Check,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { MAX_PRACTICE_BOTS, type BotBehavior } from '../game/core/botSystem';
import type { PlaygroundHudSnapshot } from '../game/core/PlaygroundEngine';
import type { AdsMode } from '../game/core/settingsStore';
import { MAP_CATALOG, MAP_ORDER, type MapId } from '../game/world/mapDefs';

interface PauseMenuModalProps {
  open: boolean;
  hud: PlaygroundHudSnapshot;
  muted: boolean;
  lookSensitivity: number;
  adsMode: AdsMode;
  roomCode: string | null;
  connStatus: 'connecting' | 'connected' | 'disconnected';
  p2pStatus: 'idle' | 'hosting' | 'connected' | 'connecting' | 'error';
  onResume: () => void;
  onReturnToMenu: () => void;
  onOpenLan: () => void;
  onOpenHudEditor: () => void;
  onSensitivityChange: (sens: number) => void;
  onAdsModeChange: (mode: AdsMode) => void;
  onAddBot: () => void;
  onRemoveBot: () => void;
  onSetBehavior: (behavior: BotBehavior) => void;
  onResetBots: () => void;
  onHealBots: () => void;
  onToggleHitboxes: (show: boolean) => void;
  onToggleMute: () => void;
  onResetPos: () => void;
  mapId: MapId;
  grappleEnabled: boolean;
  grappleCooldown: number;
  onSelectMap: (id: MapId) => void;
  onToggleGrapple: (enabled: boolean) => void;
  onGrappleCooldownChange: (sec: number) => void;
  customMapName?: string | null;
  onImportGlbMap?: (file: File) => void;
  onClearGlbMap?: () => void;
}

const BEHAVIOR_OPTIONS: Array<{ id: BotBehavior; title: string; desc: string }> = [
  { id: 'static', title: 'Estático', desc: 'Blanco de práctica fijo' },
  { id: 'strafe', title: 'Strafe', desc: 'Movimiento lateral continuo' },
  { id: 'combat', title: 'Combate', desc: 'Se mueve, cubre y dispara' },
];

export const PauseMenuModal: React.FC<PauseMenuModalProps> = ({
  open,
  hud,
  muted,
  lookSensitivity,
  adsMode,
  roomCode,
  connStatus,
  p2pStatus,
  onResume,
  onReturnToMenu,
  onOpenLan,
  onOpenHudEditor,
  onSensitivityChange,
  onAdsModeChange,
  onAddBot,
  onRemoveBot,
  onSetBehavior,
  onResetBots,
  onHealBots,
  onToggleHitboxes,
  onToggleMute,
  onResetPos,
  mapId,
  grappleEnabled,
  grappleCooldown,
  onSelectMap,
  onToggleGrapple,
  onGrappleCooldownChange,
  customMapName,
  onImportGlbMap,
  onClearGlbMap,
}) => {
  const [tab, setTab] = useState<'room' | 'controls'>('room');
  const [pendingMapId, setPendingMapId] = useState<MapId>(mapId);
  const [justSwitchedLabel, setJustSwitchedLabel] = useState<string | null>(null);
  const glbInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setPendingMapId(mapId);
  }, [mapId, open]);

  React.useEffect(() => {
    if (!justSwitchedLabel) return;
    const t = window.setTimeout(() => setJustSwitchedLabel(null), 2200);
    return () => window.clearTimeout(t);
  }, [justSwitchedLabel]);

  if (!open) return null;

  const hasPendingMap = pendingMapId !== mapId;
  const confirmMapChange = () => {
    if (!hasPendingMap) return;
    const nextInfo = MAP_CATALOG[pendingMapId];
    onSelectMap(pendingMapId);
    setJustSwitchedLabel(nextInfo.name);
  };

  const netLabel =
    connStatus === 'connected'
      ? 'LAN conectado'
      : p2pStatus === 'hosting' || p2pStatus === 'connected'
        ? 'Sala P2P activa'
        : 'Modo local · P2P listo';

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/65 p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#0c1524]/95 p-4 text-slate-100 shadow-2xl">
        {/* Cabecera */}
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Pause className="h-4 w-4 text-[#ff6a1a]" />
            <h2 className="text-sm font-bold tracking-wide text-white">Menú de Pausa</h2>
          </div>
          <button
            type="button"
            onClick={onResume}
            className="flex items-center gap-1.5 rounded-lg bg-[#ff6a1a] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#ff7f3b] active:scale-95"
          >
            <Play className="h-3.5 w-3.5" />
            Continuar
          </button>
        </div>

        {/* Bloque rápido superior de mapas (siempre visible al pausar) */}
        <div className="mb-3 rounded-xl border border-cyan-400/25 bg-[#091120] p-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-200">
              <MapIcon className="h-3.5 w-3.5 text-cyan-300" />
              Mapa rápido
            </span>
            <span className="truncate text-[10px] font-semibold text-slate-300">
              Activo: <strong className="text-white">{MAP_CATALOG[mapId].name}</strong>
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {MAP_ORDER.map((id) => {
              const info = MAP_CATALOG[id];
              const isActive = mapId === id;
              const isPending = pendingMapId === id && !isActive;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPendingMapId(id)}
                  className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left transition active:scale-[0.97] ${
                    isActive
                      ? 'border-cyan-300/90 bg-cyan-500/25 text-white'
                      : isPending
                        ? 'border-amber-300/90 bg-amber-500/20 text-amber-50'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-bold">{info.shortLabel}</span>
                    {isActive && <Check className="h-3 w-3 shrink-0 text-cyan-200" />}
                  </div>
                  <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-300/90">
                    {info.styleTag}
                  </span>
                </button>
              );
            })}
          </div>

          {onImportGlbMap && (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                ref={glbInputRef}
                type="file"
                accept=".glb,.gltf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportGlbMap(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => glbInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/12 py-1.5 text-[11px] font-bold text-sky-100 hover:bg-sky-500/22 active:scale-[0.98]"
              >
                <Upload className="h-3.5 w-3.5" />
                {customMapName ? `GLB: ${customMapName}` : 'Importar mapa .GLB'}
              </button>
              {customMapName && onClearGlbMap && (
                <button
                  type="button"
                  onClick={onClearGlbMap}
                  className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 hover:bg-white/10"
                >
                  Base
                </button>
              )}
            </div>
          )}

          {hasPendingMap && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-1.5">
              <span className="truncate text-[10px] font-medium text-amber-100">
                Cambiar a <strong>{MAP_CATALOG[pendingMapId].name}</strong>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingMapId(mapId)}
                  className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/10"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmMapChange}
                  className="flex items-center gap-1 rounded-md bg-amber-400 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-amber-300 active:scale-95"
                >
                  <RefreshCw className="h-3 w-3" />
                  Cambiar mapa
                </button>
              </div>
            </div>
          )}

          {!hasPendingMap && justSwitchedLabel && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-100">
              <Check className="h-3 w-3 shrink-0 text-emerald-300" />
              <span>Arena actualizada: {justSwitchedLabel} (spawns y gancho reiniciados)</span>
            </div>
          )}
        </div>

        {/* Pestañas */}
        <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl bg-white/5 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('room')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
              tab === 'room' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Sala / Práctica
          </button>
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
              tab === 'controls' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            Controles
          </button>
        </div>

        {tab === 'room' ? (
          <div className="space-y-3">
            {/* Acceso a salas Multijugador LAN / P2P */}
            <button
              type="button"
              onClick={onOpenLan}
              className="flex w-full items-center justify-between rounded-xl border border-sky-400/35 bg-sky-500/12 px-3 py-2.5 text-left transition hover:bg-sky-500/20 active:scale-[0.98]"
            >
              <div className="flex items-center gap-2.5">
                <Radio className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="text-xs font-bold text-white">Multijugador LAN / P2P</div>
                  <div className="text-[10px] text-sky-200/85">
                    {netLabel}
                    {roomCode ? ` · Sala ${roomCode}` : ''}
                  </div>
                </div>
              </div>
              <span className="rounded-md bg-sky-400/20 px-2 py-1 text-[10px] font-bold text-sky-200">
                {roomCode ? 'Ver sala' : 'Abrir'}
              </span>
            </button>

            {/* Selector detallado de mapas PvP en Sala / Práctica */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                  <MapIcon className="h-3.5 w-3.5 text-cyan-300" />
                  Mapas disponibles
                </span>
                <span className="text-[10px] font-medium text-cyan-200">
                  {MAP_CATALOG[mapId].name} · {MAP_CATALOG[mapId].styleTag}
                </span>
              </div>

              <div className="space-y-1.5">
                {MAP_ORDER.map((id) => {
                  const info = MAP_CATALOG[id];
                  const isActive = mapId === id;
                  const isPending = pendingMapId === id && !isActive;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPendingMapId(id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.99] ${
                        isActive
                          ? 'border-cyan-300/80 bg-cyan-500/20 text-white'
                          : isPending
                            ? 'border-amber-300/80 bg-amber-500/15 text-amber-50'
                            : 'border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-white">{info.name}</span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                            style={{
                              backgroundColor: `${info.accentHex}29`,
                              color: isActive ? '#e0f2fe' : '#e2e8f0',
                            }}
                          >
                            {info.styleTag}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[10px] text-slate-300/85">{info.tagline}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          isActive
                            ? 'bg-cyan-400/25 text-cyan-100'
                            : isPending
                              ? 'bg-amber-400/25 text-amber-100'
                              : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {isActive ? 'Activo' : isPending ? 'Elegido' : 'Ver'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {hasPendingMap && (
                <button
                  type="button"
                  onClick={confirmMapChange}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-400 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 active:scale-[0.98]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Cambiar mapa a {MAP_CATALOG[pendingMapId].name}
                </button>
              )}
            </div>

            {/* Pistola de Gancho (habilidad independiente) */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Anchor className="h-3.5 w-3.5 text-cyan-300" />
                  Pistola de Gancho
                </span>
                <button
                  type="button"
                  onClick={() => onToggleGrapple(!grappleEnabled)}
                  className={`rounded-md border px-2.5 py-0.5 text-[10px] font-bold transition ${
                    grappleEnabled
                      ? 'border-cyan-300/60 bg-cyan-500/25 text-cyan-100'
                      : 'border-white/15 bg-white/5 text-slate-400'
                  }`}
                >
                  {grappleEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              {grappleEnabled && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Cooldown</span>
                    <span className="font-mono-tabular font-bold text-cyan-200">
                      {grappleCooldown.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={grappleCooldown}
                    onChange={(e) => onGrappleCooldownChange(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
              )}
            </div>

            {/* Contador y botones + / - bots */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Bots de práctica</span>
                <span className="font-mono-tabular rounded-md bg-white/10 px-2 py-0.5 text-xs font-bold text-amber-300">
                  {hud.botCount} / {MAX_PRACTICE_BOTS}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onRemoveBot}
                  disabled={hud.botCount <= 0}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-2 text-xs font-bold text-slate-100 hover:bg-white/10 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                  Quitar bot
                </button>
                <button
                  type="button"
                  onClick={onAddBot}
                  disabled={hud.botCount >= MAX_PRACTICE_BOTS}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/20 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Añadir bot
                </button>
              </div>
            </div>

            {/* Selector de comportamiento */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Comportamiento
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {BEHAVIOR_OPTIONS.map((opt) => {
                  const active = hud.botBehavior === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSetBehavior(opt.id)}
                      className={`flex flex-col items-start rounded-xl border p-2 text-left transition ${
                        active
                          ? 'border-[#ff6a1a] bg-[#ff6a1a]/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span className="text-[11px] font-bold">{opt.title}</span>
                      <span className="mt-0.5 text-[9px] leading-tight text-slate-300/80">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Acciones rápidas: Reiniciar / Curar / Hitboxes */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onHealBots}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/15 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
              >
                <HeartPulse className="h-3.5 w-3.5" />
                Curar bots
              </button>
              <button
                type="button"
                onClick={onResetBots}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-2 text-xs font-semibold text-slate-100 hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reiniciar bots
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleHitboxes(!hud.showHitboxes)}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                hud.showHitboxes
                  ? 'border-sky-300/60 bg-sky-500/20 text-sky-100'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-2">
                <Box className="h-3.5 w-3.5" />
                Mostrar hitboxes / vida
              </span>
              <span className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-bold">
                {hud.showHitboxes ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={onOpenHudEditor}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#ff9352]/60 bg-[#ff6a1a] py-3.5 text-sm font-bold text-white shadow-lg hover:bg-[#ff7e38] active:scale-[0.98]"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Personalizar HUD
            </button>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Sensibilidad de cámara</span>
                <span className="font-mono-tabular font-bold text-amber-300">{lookSensitivity.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.0}
                step={0.05}
                value={lookSensitivity}
                onChange={(e) => onSensitivityChange(Number(e.target.value))}
                className="w-full accent-[#ff6a1a]"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Modo de apuntado (ADS)</span>
                <span className="text-[10px] font-bold text-sky-300">
                  {adsMode === 'toggle' ? 'Tocar' : 'Mantener'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onAdsModeChange('toggle')}
                  className={`rounded-lg border py-2 text-xs font-bold transition ${
                    adsMode === 'toggle'
                      ? 'border-sky-300/80 bg-sky-500/25 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Tocar (Toggle)
                </button>
                <button
                  type="button"
                  onClick={() => onAdsModeChange('hold')}
                  className={`rounded-lg border py-2 text-xs font-bold transition ${
                    adsMode === 'hold'
                      ? 'border-sky-300/80 bg-sky-500/25 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  Mantener (Hold)
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] text-slate-300">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-white">
                <Smartphone className="h-3.5 w-3.5 text-sky-300" />
                <span>Controles táctiles (Multi-touch)</span>
              </div>
              <Row label="Movimiento y sprint" value="Joystick izquierdo 360°" />
              <Row label="Girar cámara libre" value="Arrastrar zona derecha" />
              <Row label="Disparo con mira fina" value="Arrastrar sobre Disparar" />
              <Row label="Combate simultáneo" value="Mover + mirar + disparar + slide" />
            </div>
          </div>
        )}

        {/* Pie utilitario */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onReturnToMenu}
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/20"
          >
            <Home className="h-3.5 w-3.5 text-[#ff8b4d]" />
            Menú
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/20"
            >
              {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-300" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-300" />}
              {muted ? 'Mute' : 'Audio'}
            </button>
            <button
              type="button"
              onClick={() => {
                onResetPos();
                onResume();
              }}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/20"
            >
              <Shield className="h-3.5 w-3.5 text-amber-300" />
              Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between rounded-lg bg-white/[0.04] px-2.5 py-1.5">
    <span className="text-slate-400">{label}</span>
    <span className="font-semibold text-white">{value}</span>
  </div>
);
