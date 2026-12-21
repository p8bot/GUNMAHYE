/**
 * HudLayoutEditor.tsx
 * Editor interactivo a pantalla completa para reubicar, escalar (50%-180%),
 * ajustar opacidad (20%-100%) y mostrar/ocultar cada control del HUD táctil.
 * Guarda posiciones en % de pantalla con límites seguros en `settingsStore`.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  X,
  RotateCcw,
  Eye,
  EyeOff,
  Crosshair,
  Focus,
  ArrowUpFromLine,
  ChevronsDown,
  RotateCw,
  Pause,
  Move,
  Anchor,
  Skull,
  Activity,
} from 'lucide-react';
import {
  clampHudPosition,
  cloneHudLayout,
  DEFAULT_HUD_LAYOUT,
  HUD_CONTROL_META,
  HUD_CONTROL_ORDER,
  type HudControlId,
  type HudLayout,
} from '../game/core/settingsStore';

interface HudLayoutEditorProps {
  open: boolean;
  initialLayout: HudLayout;
  onSave: (layout: HudLayout) => void;
  onCancel: () => void;
}

export const HudLayoutEditor: React.FC<HudLayoutEditorProps> = ({
  open,
  initialLayout,
  onSave,
  onCancel,
}) => {
  const [draft, setDraft] = useState<HudLayout>(() => cloneHudLayout(initialLayout));
  const [selectedId, setSelectedId] = useState<HudControlId>('fire');
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 844, h: 390 }
  );

  const dragRef = useRef<{
    id: HudControlId;
    pointerId: number;
    offsetPctX: number;
    offsetPctY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(cloneHudLayout(initialLayout));
      setSelectedId('fire');
    }
  }, [open, initialLayout]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!open) return null;

  const selectedCfg = draft[selectedId];
  const selectedMeta = HUD_CONTROL_META[selectedId];
  const inspectorAtTop = selectedCfg.y > 50;

  const updateControl = (id: HudControlId, patch: Partial<HudLayout[HudControlId]>) => {
    setDraft((prev) => {
      const merged = { ...prev[id], ...patch };
      const safe = clampHudPosition(id, merged.x, merged.y, merged.scale, viewport.w, viewport.h);
      return {
        ...prev,
        [id]: {
          ...merged,
          x: safe.x,
          y: safe.y,
        },
      };
    });
  };

  const handlePointerDownItem = (id: HudControlId, e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedId(id);
    const px = (e.clientX / Math.max(1, viewport.w)) * 100;
    const py = (e.clientY / Math.max(1, viewport.h)) * 100;
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      offsetPctX: draft[id].x - px,
      offsetPctY: draft[id].y - py,
    };
  };

  const handlePointerMoveItem = (id: HudControlId, e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== id || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    const rawX = (e.clientX / Math.max(1, viewport.w)) * 100 + d.offsetPctX;
    const rawY = (e.clientY / Math.max(1, viewport.h)) * 100 + d.offsetPctY;
    const safe = clampHudPosition(id, rawX, rawY, draft[id].scale, viewport.w, viewport.h);
    setDraft((prev) => ({
      ...prev,
      [id]: { ...prev[id], x: safe.x, y: safe.y },
    }));
  };

  const handlePointerEndItem = (id: HudControlId, e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d && d.id === id && d.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const renderPreview = (id: HudControlId) => {
    switch (id) {
      case 'joystick':
        return (
          <div className="flex h-32 w-32 items-center justify-center rounded-full border-2 border-white/35 bg-[#0c1524]/55">
            <span className="h-14 w-14 rounded-full border border-white/20" />
            <span className="absolute h-12 w-12 rounded-full border-2 border-white/80 bg-white/35" />
          </div>
        );
      case 'fire':
        return (
          <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-[#ff9352] bg-[#ff6a1a]/65 text-white">
            <Crosshair className="h-8 w-8" />
            <span className="mt-0.5 text-[9px] font-bold">FUEGO</span>
          </div>
        );
      case 'ads':
        return (
          <div className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-sky-300/60 bg-[#0c1524]/75 text-[9px] font-bold text-white">
            <Focus className="h-5 w-5" />
            <span>ADS</span>
          </div>
        );
      case 'jump':
        return (
          <div className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-emerald-300/60 bg-[#0c1524]/75 text-[9px] font-bold text-emerald-100">
            <ArrowUpFromLine className="h-5 w-5" />
            <span>SALTO</span>
          </div>
        );
      case 'slide':
        return (
          <div className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-amber-300/65 bg-[#0c1524]/75 text-[9px] font-bold text-amber-100">
            <ChevronsDown className="h-5 w-5" />
            <span>SLIDE</span>
          </div>
        );
      case 'reload':
        return (
          <div className="flex h-12 w-12 flex-col items-center justify-center rounded-full border border-white/35 bg-[#0c1524]/75 text-[8px] font-bold text-white">
            <RotateCw className="h-4 w-4" />
            <span>REC</span>
          </div>
        );
      case 'weapons':
        return (
          <div className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-white/25 bg-[#0c1524]/85 p-1 text-[10px] font-bold text-slate-200">
            <span className="rounded-lg bg-[#ff6a1a] px-2 py-1 text-white">SNIPER</span>
            <span className="px-2 py-1">ESCOPETA</span>
            <span className="px-2 py-1">SMG</span>
            <span className="mx-0.5 h-4 w-[1px] bg-white/15" />
            <span className="font-mono-tabular pr-1 text-[10px] text-white">6/6</span>
          </div>
        );
      case 'pause':
        return (
          <div className="flex h-9 items-center gap-1.5 rounded-lg border border-white/25 bg-[#0c1524]/88 px-2.5 text-xs font-semibold text-white">
            <Pause className="h-3.5 w-3.5 text-[#ff6a1a]" />
            <span>Pausa</span>
          </div>
        );
      case 'grapple':
        return (
          <div className="flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-cyan-300/75 bg-cyan-500/28 text-[8px] font-bold text-cyan-100">
            <Anchor className="h-5 w-5" />
            <span className="mt-0.5 leading-none">GANCHO</span>
          </div>
        );
      case 'kills':
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/25 bg-[#0c1524]/88 px-2 py-1 text-[10px] text-slate-200">
            <span className="flex items-center gap-1 font-mono-tabular font-bold text-amber-300">
              <Skull className="h-3 w-3" />
              12
            </span>
            <span className="text-white/20">·</span>
            <span className="font-mono-tabular text-slate-300">2 bots</span>
          </div>
        );
      case 'fps':
        return (
          <div className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/25 bg-[#0c1524]/88 px-2 py-1 text-[10px] font-bold text-emerald-300">
            <Activity className="h-3 w-3 text-emerald-400" />
            <span className="font-mono-tabular">60 FPS</span>
          </div>
        );
      case 'minimap':
        return (
          <div className="relative flex h-[112px] w-[112px] items-center justify-center overflow-hidden rounded-full border-2 border-cyan-300/65 bg-[#091322]/90 shadow-lg">
            <div className="h-[68px] w-[68px] rounded-full border border-sky-300/25" />
            <span className="absolute top-1 text-[8px] font-extrabold text-amber-300">N</span>
            <span className="absolute left-[34%] top-[28%] h-2.5 w-2.5 rounded-full bg-rose-500 ring-1 ring-white/80" />
            <span className="absolute right-[24%] top-[58%] h-2.5 w-2.5 rounded-full bg-orange-500 ring-1 ring-white/80" />
            <svg viewBox="0 0 16 16" className="absolute h-4 w-4 text-sky-300">
              <path d="M8 2L12.5 13L8 10.6L3.5 13Z" fill="currentColor" stroke="#fff" strokeWidth="1" />
            </svg>
          </div>
        );
    }
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 select-none overflow-hidden bg-[#060b14]/55 touch-none">
      {/* Guías visuales suaves de alineación */}
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute bottom-0 left-1/2 top-0 w-[1px] bg-white/10" />
        <div className="absolute left-0 right-0 top-1/2 h-[1px] bg-white/10" />
        <div className="absolute inset-2 rounded-xl border border-dashed border-white/15" />
      </div>

      {/* Todos los controles arrastrables en tiempo real */}
      {HUD_CONTROL_ORDER.map((id) => {
        const cfg = draft[id];
        const safe = clampHudPosition(id, cfg.x, cfg.y, cfg.scale, viewport.w, viewport.h);
        const isSelected = selectedId === id;
        return (
          <div
            key={id}
            style={{
              left: `${safe.x}%`,
              top: `${safe.y}%`,
              opacity: cfg.visible ? cfg.opacity : 0.25,
              transform: `translate(-50%, -50%) scale(${cfg.scale})`,
              transformOrigin: 'center center',
            }}
            onPointerDown={(e) => handlePointerDownItem(id, e)}
            onPointerMove={(e) => handlePointerMoveItem(id, e)}
            onPointerUp={(e) => handlePointerEndItem(id, e)}
            onPointerCancel={(e) => handlePointerEndItem(id, e)}
            className={`fixed z-20 cursor-grab touch-none rounded-2xl p-0.5 active:cursor-grabbing ${
              isSelected
                ? 'ring-2 ring-sky-300 ring-offset-2 ring-offset-transparent'
                : cfg.visible
                  ? 'ring-1 ring-white/25'
                  : 'border border-dashed border-rose-400/70'
            }`}
          >
            {renderPreview(id)}
          </div>
        );
      })}

      {/* Barra flotante compacta de edición (se ubica en el extremo opuesto al control elegido) */}
      <div
        className={`pointer-events-auto fixed left-1/2 z-40 w-[min(96vw,540px)] -translate-x-1/2 rounded-2xl border border-white/20 bg-[#0c1524]/95 p-3 text-slate-100 shadow-2xl ${
          inspectorAtTop ? 'top-3' : 'bottom-3'
        }`}
      >
        {/* Cabecera: control seleccionado + acciones Guardar / Restablecer / Cancelar */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Move className="h-3.5 w-3.5 text-sky-300" />
            <span>{selectedMeta.label}</span>
            <span className="font-mono-tabular rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
              {Math.round(selectedCfg.x)}%, {Math.round(selectedCfg.y)}%
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDraft(cloneHudLayout(DEFAULT_HUD_LAYOUT))}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:bg-white/20 active:scale-95"
            >
              <RotateCcw className="h-3 w-3" />
              Restablecer
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[10px] font-bold text-slate-200 hover:bg-white/10 active:scale-95"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => onSave(cloneHudLayout(draft))}
              className="flex items-center gap-1 rounded-lg bg-[#ff6a1a] px-3 py-1.5 text-[10px] font-bold text-white hover:bg-[#ff7e38] active:scale-95"
            >
              <Check className="h-3.5 w-3.5" />
              Guardar
            </button>
          </div>
        </div>

        {/* Sliders de Escala (50%-180%) + Opacidad (20%-100%) + Mostrar/Ocultar */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-300">Tamaño</span>
              <span className="font-mono-tabular font-bold text-white">
                {Math.round(selectedCfg.scale * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={180}
              step={5}
              value={Math.round(selectedCfg.scale * 100)}
              onChange={(e) => updateControl(selectedId, { scale: Number(e.target.value) / 100 })}
              className="tb-slider w-full"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-300">Opacidad</span>
              <span className="font-mono-tabular font-bold text-white">
                {Math.round(selectedCfg.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={Math.round(selectedCfg.opacity * 100)}
              onChange={(e) => updateControl(selectedId, { opacity: Number(e.target.value) / 100 })}
              className="tb-slider w-full"
            />
          </div>

          {selectedMeta.optional ? (
            <button
              type="button"
              onClick={() => updateControl(selectedId, { visible: !selectedCfg.visible })}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border px-3 text-[11px] font-bold active:scale-95 ${
                selectedCfg.visible
                  ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-100'
                  : 'border-rose-400/40 bg-rose-500/20 text-rose-100'
              }`}
            >
              {selectedCfg.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span>{selectedCfg.visible ? 'Visible' : 'Oculto'}</span>
            </button>
          ) : (
            <div className="flex h-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 text-[10px] font-semibold text-slate-400">
              Siempre visible
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
