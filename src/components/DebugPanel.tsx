import React, { useState } from 'react';
import { SlidersHorizontal, ChevronUp, ChevronDown } from 'lucide-react';
import type { DebugSettings } from '../game/engine/GameEngine';

interface DebugPanelProps {
  fps: number;
  drawCalls: number;
  triangles: number;
  settings: DebugSettings;
  onChange: (partial: Partial<DebugSettings>) => void;
}

const DPR_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const DebugPanel: React.FC<DebugPanelProps> = ({
  fps,
  drawCalls,
  triangles,
  settings,
  onChange,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="pointer-events-auto flex flex-col items-end">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/88 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-[#142238]"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#ff8b4d]" />
        <span className="font-mono-tabular">{fps} FPS</span>
        {open ? <ChevronUp className="h-3.5 w-3.5 text-slate-400" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
      </button>

      {open && (
        <div className="mt-2 w-60 space-y-3 rounded-xl border border-white/15 bg-[#0c1524]/92 p-3.5 text-xs text-slate-200 shadow-xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="font-semibold text-white">Debug Gráfico</span>
            <span className="font-mono-tabular text-[11px] text-slate-400">
              {drawCalls} draws · {Math.round(triangles / 1000)}k tris
            </span>
          </div>

          {/* DPR Resolution Scale */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Escala DPR</span>
              <span className="font-mono-tabular text-white">{settings.dprScale.toFixed(2)}x</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {DPR_OPTIONS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onChange({ dprScale: v })}
                  className={`font-mono-tabular rounded py-1 text-[10px] font-semibold transition ${
                    Math.abs(settings.dprScale - v) < 0.05
                      ? 'bg-[#ff6a1a] text-white'
                      : 'bg-white/10 text-slate-300 hover:bg-white/20'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* Shadows toggle */}
          <div className="flex items-center justify-between">
            <span className="text-slate-300">Sombras (1024²)</span>
            <button
              type="button"
              onClick={() => onChange({ shadowsEnabled: !settings.shadowsEnabled })}
              className={`rounded-md px-3 py-1 text-[11px] font-bold transition ${
                settings.shadowsEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-700 text-slate-300'
              }`}
            >
              {settings.shadowsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Fog distance slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Distancia Niebla</span>
              <span className="font-mono-tabular text-white">{Math.round(settings.fogDistance)} m</span>
            </div>
            <input
              type="range"
              min={110}
              max={420}
              step={5}
              value={settings.fogDistance}
              onChange={(e) => onChange({ fogDistance: Number(e.target.value) })}
              className="tb-slider w-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};
