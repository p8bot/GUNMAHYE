import React from 'react';
import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Crosshair, Flame, Bomb } from 'lucide-react';
import type { TouchInputState } from '../game/engine/GameEngine';

interface TouchControlsProps {
  onTouchChange: (partial: Partial<TouchInputState>) => void;
  onMineDrop: () => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({ onTouchChange, onMineDrop }) => {
  const hold = (partial: Partial<TouchInputState>, reset: Partial<TouchInputState>) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      onTouchChange(partial);
    },
    onPointerUp: () => onTouchChange(reset),
    onPointerLeave: () => onTouchChange(reset),
    onPointerCancel: () => onTouchChange(reset),
  });

  const btnCls =
    'flex h-12 w-12 items-center justify-center rounded-xl border border-white/20 bg-[#0d1626]/75 text-white active:bg-[#ff6a1a]';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-20 flex items-end justify-between px-4 md:hidden">
      {/* Steering */}
      <div className="pointer-events-auto flex items-center gap-2">
        <button type="button" aria-label="Izquierda" className={btnCls} {...hold({ steer: 1 }, { steer: 0 })}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button type="button" aria-label="Derecha" className={btnCls} {...hold({ steer: -1 }, { steer: 0 })}>
          <ArrowRight className="h-5 w-5" />
        </button>
      </div>

      {/* Drive & Combat */}
      <div className="pointer-events-auto flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Mina" className={btnCls} onPointerDown={onMineDrop}>
            <Bomb className="h-5 w-5 text-red-400" />
          </button>
          <button type="button" aria-label="Nitro" className={btnCls} {...hold({ boost: true }, { boost: false })}>
            <Flame className="h-5 w-5 text-sky-400" />
          </button>
          <button
            type="button"
            aria-label="Disparar"
            className={`${btnCls} border-[#ff6a1a]/60 bg-[#ff6a1a]/30`}
            {...hold({ fire: true }, { fire: false })}
          >
            <Crosshair className="h-5 w-5" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Frenar" className={btnCls} {...hold({ throttle: -1 }, { throttle: 0 })}>
            <ArrowDown className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Acelerar"
            className={`${btnCls} h-14 w-16`}
            {...hold({ throttle: 1 }, { throttle: 0 })}
          >
            <ArrowUp className="h-6 w-6" />
          </button>
        </div>
      </div>
    </div>
  );
};
