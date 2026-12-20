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
} from 'lucide-react';
import { MAX_PRACTICE_BOTS, type BotBehavior } from '../game/core/botSystem';
import type { PlaygroundHudSnapshot } from '../game/core/PlaygroundEngine';

interface PauseMenuModalProps {
  open: boolean;
  hud: PlaygroundHudSnapshot;
  muted: boolean;
  onResume: () => void;
  onAddBot: () => void;
  onRemoveBot: () => void;
  onSetBehavior: (behavior: BotBehavior) => void;
  onResetBots: () => void;
  onHealBots: () => void;
  onToggleHitboxes: (show: boolean) => void;
  onToggleMute: () => void;
  onResetPos: () => void;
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
  onResume,
  onAddBot,
  onRemoveBot,
  onSetBehavior,
  onResetBots,
  onHealBots,
  onToggleHitboxes,
  onToggleMute,
  onResetPos,
}) => {
  const [tab, setTab] = useState<'room' | 'controls'>('room');

  if (!open) return null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/65 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0c1524]/95 p-4 text-slate-100 shadow-2xl">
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
          <div className="space-y-3.5">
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
          <div className="space-y-2 text-[11px] text-slate-300">
            <Row label="Mover / Sprint" value="WASD · Shift (Joystick 360°)" />
            <Row label="Slide / Slide-Jump" value="C / Ctrl · Space" />
            <Row label="Armas rápidas" value="1 Carabina · 2 Escopeta · 3 Subfusil" />
            <Row label="Disparo / ADS" value="Clic Izq / F · Clic Der / Q" />
            <Row label="Recargar / Pausa" value="R · Esc / P" />
          </div>
        )}

        {/* Pie utilitario */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={onToggleMute}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/20"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-300" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-300" />}
            {muted ? 'Silenciado' : 'Audio ON'}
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
            Reset posición
          </button>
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
