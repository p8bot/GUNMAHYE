import React, { useRef, useState } from 'react';
import { Check, Crosshair, Palette, RotateCcw, Upload, X } from 'lucide-react';
import {
  NINJA_BELT_SWATCHES,
  NINJA_BLADE_SWATCHES,
  NINJA_EYE_SWATCHES,
  NINJA_HAIR_SWATCHES,
  NINJA_MASK_SWATCHES,
  NINJA_SKIN_SWATCHES,
  NINJA_SUIT_SWATCHES,
} from '../shared/protocol';
import type { AnimRigColors } from '../game/core/animRig';
import { DEFAULT_CHIBI_COLORS } from '../game/core/chibiNinjaShader';
import { PLAYER_WEAPONS, WEAPON_ORDER, type PlayerWeaponId } from '../game/core/weaponSystem';

interface CharacterModalProps {
  open: boolean;
  colors: AnimRigColors;
  auraColor: string;
  grappleColor: string;
  weaponId: PlayerWeaponId;
  customModelName?: string | null;
  modelError?: string | null;
  loadingModel?: boolean;
  onColorsChange: (next: Partial<AnimRigColors>) => void;
  onAuraColorChange: (hex: string) => void;
  onGrappleColorChange: (hex: string) => void;
  onImportModel?: (file: File) => void;
  onResetModel?: () => void;
  onSelectWeapon: (id: PlayerWeaponId) => void;
  onOrbit: (dx: number) => void;
  onClose: () => void;
}

const AURA_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Cian', hex: '#22d3ee' },
  { name: 'Fuego', hex: '#ff6a1a' },
  { name: 'Oro', hex: '#facc15' },
  { name: 'Esmeralda', hex: '#10b981' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Carmesí', hex: '#f43f5e' },
  { name: 'Blanco', hex: '#f8fafc' },
];

const GRAPPLE_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Cielo', hex: '#38bdf8' },
  { name: 'Cian', hex: '#22d3ee' },
  { name: 'Fuego', hex: '#ff6a1a' },
  { name: 'Oro', hex: '#facc15' },
  { name: 'Verde', hex: '#22c55e' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Carmesí', hex: '#f43f5e' },
  { name: 'Blanco', hex: '#f8fafc' },
];

export const CharacterModal: React.FC<CharacterModalProps> = ({
  open,
  colors,
  auraColor,
  grappleColor,
  weaponId,
  customModelName,
  modelError,
  loadingModel,
  onColorsChange,
  onAuraColorChange,
  onGrappleColorChange,
  onImportModel,
  onResetModel,
  onSelectWeapon,
  onOrbit,
  onClose,
}) => {
  const [tab, setTab] = useState<'ninja' | 'weapons'>('ninja');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onImportModel) {
      onImportModel(file);
    }
    e.target.value = '';
  };

  const handleResetColors = () => {
    onColorsChange({ ...DEFAULT_CHIBI_COLORS });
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
            Arrastra para girar al Chibi Ninja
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('ninja')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                tab === 'ninja' ? 'bg-white/15 text-white' : 'text-slate-400'
              }`}
            >
              <Palette className="h-3.5 w-3.5" />
              Chibi Ninja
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

          <div className="flex items-center gap-1.5">
            {tab === 'ninja' && (
              <>
                <button
                  type="button"
                  onClick={handleResetColors}
                  title="Restablecer colores Chibi Ninja"
                  className="flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-semibold text-slate-200 active:scale-95"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Base
                </button>
                {onImportModel && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".glb,.gltf,.gml"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={loadingModel}
                      className="flex h-8 items-center gap-1 rounded-lg border border-[#38bdf8]/40 bg-[#0ea5e9]/15 px-2.5 text-[11px] font-semibold text-sky-200 active:scale-95 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {loadingModel ? 'Cargando...' : 'Importar GLB'}
                    </button>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-[#ff6a1a] px-4 text-xs font-bold text-white transition hover:bg-[#ff7d38] active:scale-95"
            >
              <Check className="h-3.5 w-3.5" />
              Listo
            </button>
          </div>
        </div>

        {tab === 'ninja' ? (
          <div className="space-y-3">
            {(customModelName || modelError) && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[11px]">
                {modelError ? (
                  <span className="text-rose-300">{modelError}</span>
                ) : (
                  <span className="truncate text-sky-200">Skin activa (auto-animada): {customModelName}</span>
                )}
                {customModelName && onResetModel && (
                  <button
                    type="button"
                    onClick={onResetModel}
                    className="shrink-0 rounded bg-white/10 px-2 py-0.5 font-semibold text-white active:scale-95"
                  >
                    Usar integrado
                  </button>
                )}
              </div>
            )}

            <div className="grid max-h-[38vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              <SwatchRow
                label="Banda y Faja"
                value={colors.belt}
                swatches={NINJA_BELT_SWATCHES}
                onChange={(hex) => onColorsChange({ belt: hex })}
              />
              <SwatchRow
                label="Cabello"
                value={colors.hair || DEFAULT_CHIBI_COLORS.hair}
                swatches={NINJA_HAIR_SWATCHES}
                onChange={(hex) => onColorsChange({ hair: hex })}
              />
              <SwatchRow
                label="Traje / Túnica"
                value={colors.suit}
                swatches={NINJA_SUIT_SWATCHES}
                onChange={(hex) => onColorsChange({ suit: hex })}
              />
              <SwatchRow
                label="Antifaz y Tela"
                value={colors.mask || DEFAULT_CHIBI_COLORS.mask}
                swatches={NINJA_MASK_SWATCHES}
                onChange={(hex) => onColorsChange({ mask: hex })}
              />
              <SwatchRow
                label="Ojos"
                value={colors.eye || DEFAULT_CHIBI_COLORS.eye}
                swatches={NINJA_EYE_SWATCHES}
                onChange={(hex) => onColorsChange({ eye: hex })}
              />
              <SwatchRow
                label="Piel"
                value={colors.skin}
                swatches={NINJA_SKIN_SWATCHES}
                onChange={(hex) => onColorsChange({ skin: hex })}
              />
              <SwatchRow
                label="Filo / Detalles"
                value={colors.blade}
                swatches={NINJA_BLADE_SWATCHES}
                onChange={(hex) => onColorsChange({ blade: hex })}
              />
              <SwatchRow
                label="Aura / Estela (Slide y Salto)"
                value={auraColor}
                swatches={AURA_SWATCHES}
                onChange={onAuraColorChange}
              />
              <SwatchRow
                label="Color de Gancho"
                value={grappleColor}
                swatches={GRAPPLE_SWATCHES}
                onChange={onGrappleColorChange}
              />
            </div>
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
                    <span className="text-sm font-bold">
                      {id === 'shotgun'
                        ? 'Glorious Blaze KRM'
                        : id === 'rifle'
                          ? 'DL Q33 - Zealot'
                          : w.label}
                    </span>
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
