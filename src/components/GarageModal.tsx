import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  ACCENT_SWATCHES,
  CHASSIS_CATALOG,
  PAINT_SWATCHES,
  UNDERGLOW_SWATCHES,
  WEAPON_CATALOG,
  type PaintFinishId,
  type SpoilerId,
  type VehicleChassisId,
  type VehicleConfig,
  type WeaponId,
  type WheelStyleId,
} from '../shared/protocol';

interface GarageModalProps {
  config: VehicleConfig;
  onChange: (next: VehicleConfig) => void;
  onClose: () => void;
}

type GarageTab = 'chassis' | 'paint' | 'weapon' | 'mods';

export const GarageModal: React.FC<GarageModalProps> = ({ config, onChange, onClose }) => {
  const [tab, setTab] = useState<GarageTab>('chassis');
  const set = <K extends keyof VehicleConfig>(key: K, val: VehicleConfig[K]) => {
    onChange({ ...config, [key]: val });
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 md:p-6">
      {/* Top minimal bar */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto rounded-lg border border-white/15 bg-[#0d1626]/90 px-4 py-2.5">
          <div className="font-display text-lg font-bold tracking-wide text-white">
            Garaje · {CHASSIS_CATALOG[config.chassis].name}
          </div>
          <div className="text-xs text-slate-300">Arrastra el fondo para girar tu vehículo</div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto flex items-center gap-2 rounded-lg bg-[#ff6a1a] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#ff7d38]"
        >
          <Check className="h-4 w-4" />
          Listo
          <X className="ml-1 hidden h-3.5 w-3.5 opacity-80 sm:inline" />
        </button>
      </div>

      {/* Bottom consolidated dock so the central 3D car stays 100% unobstructed */}
      <div className="pointer-events-auto mx-auto w-full max-w-[920px] rounded-xl border border-white/15 bg-[#0d1626]/92 p-4 shadow-2xl">
        {/* Tabs */}
        <div className="mb-3 flex flex-wrap items-center gap-1 border-b border-white/10 pb-3">
          {(
            [
              ['chassis', 'Chasis'],
              ['paint', 'Pintura y Luz'],
              ['weapon', 'Arma de Techo'],
              ['mods', 'Alerón y Rines'],
            ] as Array<[GarageTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                tab === id ? 'bg-[#ff6a1a] text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab bodies */}
        {tab === 'chassis' && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {(Object.keys(CHASSIS_CATALOG) as VehicleChassisId[]).map((id) => {
              const ch = CHASSIS_CATALOG[id];
              const active = config.chassis === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => set('chassis', id)}
                  className={`rounded-lg border p-3 text-left transition ${
                    active
                      ? 'border-[#ff6a1a] bg-[#ff6a1a]/15'
                      : 'border-white/10 bg-[#09101e] hover:border-white/25'
                  }`}
                >
                  <div className="font-display text-sm font-bold text-white">{ch.name}</div>
                  <div className="text-[11px] text-slate-400">{ch.role}</div>
                  <div className="font-mono-tabular mt-2 flex items-center gap-2 text-[11px] text-slate-300">
                    <span>{ch.maxHp} HP</span>
                    <span>·</span>
                    <span>{Math.round(ch.maxSpeed * 3.6)} km/h</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'paint' && (
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Color Principal
              </div>
              <div className="flex flex-wrap gap-2">
                {PAINT_SWATCHES.map((s) => (
                  <button
                    key={s.hex}
                    type="button"
                    title={s.name}
                    onClick={() => set('paintColor', s.hex)}
                    className={`h-8 w-8 rounded-md border-2 transition ${
                      config.paintColor === s.hex ? 'scale-110 border-white' : 'border-white/20 hover:border-white/60'
                    }`}
                    style={{ backgroundColor: s.hex }}
                  />
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Franja / Acento
              </div>
              <div className="flex flex-wrap gap-2">
                {ACCENT_SWATCHES.map((s) => (
                  <button
                    key={s.hex}
                    type="button"
                    title={s.name}
                    onClick={() => set('accentColor', s.hex)}
                    className={`h-8 w-8 rounded-md border-2 transition ${
                      config.accentColor === s.hex ? 'scale-110 border-white' : 'border-white/20 hover:border-white/60'
                    }`}
                    style={{ backgroundColor: s.hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Acabado
                </div>
                <div className="flex gap-1.5">
                  {(['gloss', 'metallic', 'matte'] as PaintFinishId[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => set('finish', f)}
                      className={`flex-1 rounded-md py-1.5 text-xs font-semibold capitalize transition ${
                        config.finish === f ? 'bg-white text-slate-900' : 'bg-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {f === 'gloss' ? 'Brillo' : f === 'metallic' ? 'Metal' : 'Mate'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Luz Inferior / Nitro
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {UNDERGLOW_SWATCHES.map((u) => (
                    <button
                      key={u.name}
                      type="button"
                      title={u.name}
                      onClick={() => set('underglowColor', u.hex)}
                      className={`flex h-6 w-6 items-center justify-center rounded border text-[9px] font-bold transition ${
                        config.underglowColor === u.hex ? 'scale-110 border-white' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: u.hex || '#111827' }}
                    >
                      {u.hex === '' ? '×' : ''}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'weapon' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(Object.keys(WEAPON_CATALOG) as WeaponId[]).map((id) => {
              const w = WEAPON_CATALOG[id];
              const active = config.weapon === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => set('weapon', id)}
                  className={`rounded-lg border p-3 text-left transition ${
                    active
                      ? 'border-[#ff6a1a] bg-[#ff6a1a]/15'
                      : 'border-white/10 bg-[#09101e] hover:border-white/25'
                  }`}
                >
                  <div className="font-display text-sm font-bold text-white">{w.name}</div>
                  <div className="text-[11px] text-slate-400">{w.ammoNote}</div>
                  <div className="font-mono-tabular mt-2 flex items-center gap-2 text-[11px] text-slate-300">
                    <span>{w.damage} DMG</span>
                    <span>·</span>
                    <span>{w.cooldown.toFixed(2)}s</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {tab === 'mods' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Alerón Trasero
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    ['none', 'Ninguno'],
                    ['lip', 'Lip'],
                    ['gt', 'GT Wing'],
                    ['twin', 'Doble'],
                  ] as Array<[SpoilerId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => set('spoiler', id)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition ${
                      config.spoiler === id
                        ? 'border-[#ff6a1a] bg-[#ff6a1a]/20 text-white'
                        : 'border-white/10 bg-[#09101e] text-slate-300 hover:border-white/30'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Estilo de Rines
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['alloy', 'Alloy'],
                    ['offroad', 'Off-Road'],
                    ['deepdish', 'Deep Dish'],
                  ] as Array<[WheelStyleId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => set('wheels', id)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition ${
                      config.wheels === id
                        ? 'border-[#ff6a1a] bg-[#ff6a1a]/20 text-white'
                        : 'border-white/10 bg-[#09101e] text-slate-300 hover:border-white/30'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
