import React from 'react';
import {
  GRAPHICS_PRESETS,
  type FpsCapOption,
  type GraphicsSettings,
  type TextureQualityId,
} from '../game/core/settingsStore';

interface GraphicsSettingsPanelProps {
  graphics: GraphicsSettings;
  onChange: (next: GraphicsSettings) => void;
  onUiSound?: (kind?: 'hover' | 'tap' | 'toggle' | 'confirm' | 'tab') => void;
}

const PRESET_OPTIONS: Array<{ id: 'low' | 'medium' | 'high'; label: string; desc: string }> = [
  { id: 'low', label: 'Bajo / Patata', desc: 'Máx. FPS gama media' },
  { id: 'medium', label: 'Medio', desc: 'Equilibrado 60 FPS' },
  { id: 'high', label: 'Alto', desc: 'Sombras y nitidez' },
];

const FPS_OPTIONS: FpsCapOption[] = [30, 60, 90, 120];
const TEX_OPTIONS: Array<{ id: TextureQualityId; label: string }> = [
  { id: 'low', label: 'Baja' },
  { id: 'medium', label: 'Media' },
  { id: 'high', label: 'Alta' },
];

export const GraphicsSettingsPanel: React.FC<GraphicsSettingsPanelProps> = ({
  graphics,
  onChange,
  onUiSound,
}) => {
  const applyPreset = (id: 'low' | 'medium' | 'high') => {
    onUiSound?.('confirm');
    onChange({ ...GRAPHICS_PRESETS[id] });
  };

  const patch = (partial: Partial<GraphicsSettings>, soundKind: 'toggle' | 'tap' = 'tap') => {
    onUiSound?.(soundKind);
    onChange({ ...graphics, ...partial, preset: 'custom' });
  };

  return (
    <div className="space-y-3.5 text-xs text-slate-200">
      {/* Presets principales */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-300">Preset gráfico</span>
          {graphics.preset === 'custom' && (
            <span className="text-[10px] font-semibold text-sky-300">Personalizado</span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {PRESET_OPTIONS.map((opt) => {
            const active = graphics.preset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyPreset(opt.id)}
                className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition duration-150 active:scale-[0.97] ${
                  active
                    ? 'border-[#ff6a1a] bg-[#ff6a1a]/18 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <span className="text-[11px] font-bold leading-tight whitespace-nowrap">{opt.label}</span>
                <span className="mt-0.5 text-[9px] text-slate-400">{opt.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Resolución dinámica */}
      <div className="space-y-1 rounded-xl border border-white/10 bg-white/[0.025] p-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">Escala de resolución</span>
          <span className="font-mono-tabular font-bold text-sky-300">
            {Math.round(graphics.resolutionScale * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={50}
          max={135}
          step={5}
          value={Math.round(graphics.resolutionScale * 100)}
          onChange={(e) => patch({ resolutionScale: Number(e.target.value) / 100 })}
          className="tb-slider w-full"
        />
      </div>

      {/* Límite de FPS */}
      <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.025] p-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">Límite de FPS</span>
          <span className="font-mono-tabular text-[11px] font-bold text-emerald-300">
            {graphics.fpsCap} FPS
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {FPS_OPTIONS.map((cap) => {
            const active = graphics.fpsCap === cap;
            return (
              <button
                key={cap}
                type="button"
                onClick={() => patch({ fpsCap: cap }, 'toggle')}
                className={`rounded-lg border py-1.5 font-mono-tabular text-[11px] font-bold transition duration-150 active:scale-95 ${
                  active
                    ? 'border-emerald-300/80 bg-emerald-500/22 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {cap}
              </button>
            );
          })}
        </div>
      </div>

      {/* Distancia de dibujado */}
      <div className="space-y-1 rounded-xl border border-white/10 bg-white/[0.025] p-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">Distancia de dibujado</span>
          <span className="font-mono-tabular font-bold text-amber-300">
            {Math.round(graphics.drawDistance)}m
          </span>
        </div>
        <input
          type="range"
          min={95}
          max={320}
          step={10}
          value={graphics.drawDistance}
          onChange={(e) => patch({ drawDistance: Number(e.target.value) })}
          className="tb-slider w-full"
        />
      </div>

      {/* Calidad de texturas */}
      <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.025] p-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">Calidad de texturas</span>
          <span className="text-[10px] font-semibold text-slate-300 capitalize">
            {TEX_OPTIONS.find((t) => t.id === graphics.textureQuality)?.label}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {TEX_OPTIONS.map((t) => {
            const active = graphics.textureQuality === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => patch({ textureQuality: t.id }, 'toggle')}
                className={`rounded-lg border py-1.5 text-[11px] font-bold transition duration-150 active:scale-95 ${
                  active
                    ? 'border-sky-300/80 bg-sky-500/22 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toggles de rendimiento */}
      <div className="grid grid-cols-3 gap-1.5">
        <ToggleChip
          label="Sombras"
          active={graphics.shadows}
          onClick={() => patch({ shadows: !graphics.shadows }, 'toggle')}
        />
        <ToggleChip
          label="Partículas"
          active={graphics.particles}
          onClick={() => patch({ particles: !graphics.particles }, 'toggle')}
        />
        <ToggleChip
          label="Post-proceso"
          active={graphics.postProcessing}
          onClick={() => patch({ postProcessing: !graphics.postProcessing }, 'toggle')}
        />
      </div>
    </div>
  );
};

const ToggleChip: React.FC<{ label: string; active: boolean; onClick: () => void }> = ({
  label,
  active,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2 transition duration-150 active:scale-95 ${
      active
        ? 'border-emerald-300/60 bg-emerald-500/18 text-emerald-100'
        : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.07]'
    }`}
  >
    <span className="text-[10px] font-semibold whitespace-nowrap">{label}</span>
    <span className="mt-0.5 text-[10px] font-bold">{active ? 'ON' : 'OFF'}</span>
  </button>
);
