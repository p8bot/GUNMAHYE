import React, { useRef, useState } from 'react';
import { Check, Crosshair, Palette, X } from 'lucide-react';
import {
  NINJA_BELT_SWATCHES,
  NINJA_BLADE_SWATCHES,
  NINJA_SKIN_SWATCHES,
  NINJA_SUIT_SWATCHES,
} from '../shared/protocol';
import type { AnimRigColors } from '../game/core/animRig';
import { PLAYER_WEAPONS, WEAPON_ORDER, type PlayerWeaponId } from '../game/core/weaponSystem';

interface CharacterModalProps {
  open: boolean;
  colors: AnimRigColors;
  weaponId: PlayerWeaponId;
  onColorsChange: (next: Partial<AnimRigColors>) => void;
  onSelectWeapon: (id: PlayerWeaponId) => void;
  onOrbit: (dx: number) => void;
  onClose: () => void;
}

export const CharacterModal: React.FC<CharacterModalProps> = ({
  open,
  colors,
  weaponId,
  onColorsChange,
  onSelectWeapon,
  onOrbit,
  onClose,
}) => {
  const [tab, setTab] = useState<'ninja' | 'weapons'>('ninja');
  const dragRef = useRef<{ active: boolean; lastX: number; pointerId: number }>({
    active: false,
    lastX: 0,
    pointerId: -1,
  });

  if (!open) return null;

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, pointerId: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.lastX;
    dragRef.current.lastX = e.clientX;
    onOrbit(dx);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false;
      dragRef.current.pointerId = -1;
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between">
      {/* Zona superior transparente para rotar el personaje 3D con el dedo */}
      <div
        className="pointer-events-auto flex-1 touch-none"
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
      >
        <div className="flex items-center justify-between p-4">
          <div className="rounded-lg border border-white/15 bg-[#0c1524]/88 px-3 py-1.5 text-xs font-medium text-slate-200">
            Arrastra para girar al personaje
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar personalización"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-[#0c1524]/90 text-slate-200 active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Panel compacto inferior */}
      <div className="pointer-events-auto mx-auto w-full max-w-2xl rounded-t-2xl border-x border-t border-white/15 bg-[#0c1524]/96 p-4 text-slate-100 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('ninja')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                tab === 'ninja' ? 'bg-white/15 text-white' : 'text-slate-400'
              }`}
            >
              <Palette className="h-3.5 w-3.5" />
              Ninja
            </button>
            <button
              type="button"
              onClick={() => setTab('weapons')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                tab === 'weapons' ? 'bg-white/15 text-white' : 'text-slate-400'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Armas
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 rounded-lg bg-[#ff6a1a] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#ff7d38] active:scale-95"
          >
            <Check className="h-3.5 w-3.5" />
            Listo
          </button>
        </div>

        {tab === 'ninja' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <SwatchRow
              label="Traje"
              value={colors.suit}
              swatches={NINJA_SUIT_SWATCHES}
              onChange={(hex) => onColorsChange({ suit: hex })}
            />
            <SwatchRow
              label="Cinturón / Banda"
              value={colors.belt}
              swatches={NINJA_BELT_SWATCHES}
              onChange={(hex) => onColorsChange({ belt: hex })}
            />
            <SwatchRow
              label="Piel"
              value={colors.skin}
              swatches={NINJA_SKIN_SWATCHES}
              onChange={(hex) => onColorsChange({ skin: hex })}
            />
            <SwatchRow
              label="Filo Katanas"
              value={colors.blade}
              swatches={NINJA_BLADE_SWATCHES}
              onChange={(hex) => onColorsChange({ blade: hex })}
            />
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-3">
            {WEAPON_ORDER.map((id) => {
              const w = PLAYER_WEAPONS[id];
              const active = weaponId === id;
              const dmgLabel = w.pellets > 1 ? `${w.pellets}×${w.damageNear}` : `${w.damageNear}`;
              const rpm = Math.round(60 / w.cooldown);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectWeapon(id)}
                  className={`flex flex-col rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                    active
                      ? 'border-[#ff6a1a] bg-[#ff6a1a]/18 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-bold">{w.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        active ? 'bg-[#ff6a1a] text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {active ? 'Activa' : 'Elegir'}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1 text-[10px] text-slate-300">
                    <div>
                      <div className="text-slate-400">Daño</div>
                      <div className="font-mono-tabular font-bold text-white">{dmgLabel}</div>
                    </div>
                    <div>
                      <div className="text-slate-400">Carg.</div>
                      <div className="font-mono-tabular font-bold text-white">{w.magSize}</div>
                    </div>
                    <div>
                      <div className="text-slate-400">Cad.</div>
                      <div className="font-mono-tabular font-bold text-white">{rpm}/m</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface SwatchRowProps {
  label: string;
  value: string;
  swatches: Array<{ name: string; hex: string }>;
  onChange: (hex: string) => void;
}

const SwatchRow: React.FC<SwatchRowProps> = ({ label, value, swatches, onChange }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-[11px]">
      <span className="font-semibold text-slate-300">{label}</span>
      <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-slate-400">
        <span className="font-mono-tabular uppercase">{value}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-5 w-6 cursor-pointer rounded border border-white/20 bg-transparent p-0"
        />
      </label>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {swatches.map((s) => {
        const selected = value.toLowerCase() === s.hex.toLowerCase();
        return (
          <button
            key={s.hex}
            type="button"
            title={s.name}
            onClick={() => onChange(s.hex)}
            className={`h-7 w-7 rounded-lg border-2 transition active:scale-90 ${
              selected ? 'border-white ring-2 ring-[#ff6a1a]/70' : 'border-white/20'
            }`}
            style={{ backgroundColor: s.hex }}
          />
        );
      })}
    </div>
  </div>
);
