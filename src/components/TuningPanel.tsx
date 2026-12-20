import React, { useState } from 'react';
import { SlidersHorizontal, X, Zap, RotateCcw } from 'lucide-react';
import type { MovementTuning } from '../game/core/movementController';
import type { PlaygroundHudSnapshot } from '../game/core/PlaygroundEngine';

interface TuningPanelProps {
  hud: PlaygroundHudSnapshot;
  tuning: MovementTuning;
  shadows: boolean;
  onTuningChange: (partial: Partial<MovementTuning>) => void;
  onShadowsChange: (enabled: boolean) => void;
  onTestHit: () => void;
  onResetPos: () => void;
}

const STATE_LABEL: Record<PlaygroundHudSnapshot['state'], string> = {
  idle: 'IDLE',
  walk: 'WALK',
  sprint: 'SPRINT',
  slide: 'SLIDE',
  jump_anticipation: 'JUMP_ANT',
  jump: 'JUMP',
  fall: 'FALL',
  land: 'LAND',
  mantle: 'MANTLE',
};

export const TuningPanel: React.FC<TuningPanelProps> = ({
  hud,
  tuning,
  shadows,
  onTuningChange,
  onShadowsChange,
  onTestHit,
  onResetPos,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-auto fixed right-3 top-3 z-30 flex flex-col items-end gap-2">
      {/* Compact live status + toggle */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/82 px-2 py-1.5 text-[10px] text-slate-200 sm:gap-2 sm:px-2.5 sm:text-[11px]">
          <span
            className={`font-mono-tabular font-bold ${
              hud.state === 'slide' ? 'text-amber-300' : hud.state === 'sprint' ? 'text-sky-300' : 'text-white'
            }`}
          >
            {STATE_LABEL[hud.state]}
          </span>
          <span className="hidden text-white/20 md:inline">·</span>
          <span className="hidden font-mono-tabular text-slate-300 md:inline">{hud.speedMs.toFixed(1)} m/s</span>
          <span className="text-white/20">·</span>
          <span className="font-mono-tabular text-emerald-300">{hud.fps} FPS</span>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/88 px-2.5 text-xs font-semibold text-white hover:bg-[#16263f]"
        >
          {open ? <X className="h-3.5 w-3.5" /> : <SlidersHorizontal className="h-3.5 w-3.5 text-sky-300" />}
          <span className="hidden sm:inline">Tuning</span>
        </button>
      </div>

      {/* Collapsible live tuning drawer */}
      {open && (
        <div className="w-64 space-y-3 rounded-xl border border-white/15 bg-[#0c1524]/92 p-3.5 text-xs text-slate-200 shadow-2xl">
          <SliderRow
            label="Sprint (m/s)"
            value={tuning.sprintSpeed}
            min={6}
            max={22}
            step={0.5}
            onChange={(v) => onTuningChange({ sprintSpeed: v })}
          />
          <SliderRow
            label="Fuerza Slide"
            value={tuning.slideImpulse}
            min={10}
            max={34}
            step={0.5}
            onChange={(v) => onTuningChange({ slideImpulse: v })}
          />
          <SliderRow
            label="Duración Slide (s)"
            value={tuning.slideDuration}
            min={0.25}
            max={1.1}
            step={0.05}
            onChange={(v) => onTuningChange({ slideDuration: v })}
          />
          <SliderRow
            label="Suavizado Cámara"
            value={tuning.cameraSmoothing}
            min={4}
            max={24}
            step={1}
            onChange={(v) => onTuningChange({ cameraSmoothing: v })}
          />
          <SliderRow
            label="FOV Base (°)"
            value={tuning.baseFov}
            min={50}
            max={85}
            step={1}
            onChange={(v) => onTuningChange({ baseFov: v })}
          />

          <div className="flex items-center justify-between border-t border-white/10 pt-2">
            <span className="text-[11px] text-slate-300">Sombras</span>
            <button
              type="button"
              onClick={() => onShadowsChange(!shadows)}
              className={`rounded-md px-2.5 py-1 text-[10px] font-bold ${
                shadows ? 'bg-emerald-500/30 text-emerald-200' : 'bg-white/10 text-slate-400'
              }`}
            >
              {shadows ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={onTestHit}
              className="flex items-center justify-center gap-1 rounded-lg bg-[#ff6a1a]/25 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-[#ff6a1a]/40"
            >
              <Zap className="h-3 w-3" />
              Probar Hit
            </button>
            <button
              type="button"
              onClick={onResetPos}
              className="flex items-center justify-center gap-1 rounded-lg bg-white/10 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({ label, value, min, max, step, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-slate-300">{label}</span>
      <span className="font-mono-tabular font-semibold text-white">{value}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-[#ff6a1a]"
    />
  </div>
);
