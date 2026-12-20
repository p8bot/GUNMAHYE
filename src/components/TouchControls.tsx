import React, { useRef, useState } from 'react';
import { Crosshair, Focus, ArrowUpFromLine, ChevronsDown, RotateCw } from 'lucide-react';
import type { TouchInputState } from '../game/engine/GameEngine';

// [PvP Móvil] Controles táctiles reales de shooter:
// - Izquierda: joystick analógico virtual 360° (avance, atrás, strafe lateral)
// - Mitad derecha: arrastre libre para rotar la cámara TPS (yaw + pitch)
// - Esquina inferior derecha: botones separados sin solapamiento (Disparar, ADS, Salto, Slide, Recargar)
interface TouchControlsProps {
  visible: boolean;
  adsActive: boolean;
  slideCooldownRatio: number;
  ammo: number;
  magSize: number;
  reloading: boolean;
  onTouchChange: (partial: Partial<TouchInputState>) => void;
  onLook: (dx: number, dy: number) => void;
  onToggleAds: () => void;
  onSlide: () => void;
  onJump: () => void;
  onReload: () => void;
}

const JOY_MAX_RADIUS = 40;

export const TouchControls: React.FC<TouchControlsProps> = ({
  visible,
  adsActive,
  slideCooldownRatio,
  ammo,
  magSize,
  reloading,
  onTouchChange,
  onLook,
  onToggleAds,
  onSlide,
  onJump,
  onReload,
}) => {
  // Estado del joystick analógico
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Estado del área táctil derecha para cámara libre
  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Soporte drag-to-aim dentro del propio botón de disparo
  const firePointerId = useRef<number | null>(null);
  const fireLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  if (!visible) return null;

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > JOY_MAX_RADIUS) {
      dx = (dx / dist) * JOY_MAX_RADIUS;
      dy = (dy / dist) * JOY_MAX_RADIUS;
    }
    setKnobOffset({ x: dx, y: dy });
    // Arriba (dy < 0) = avanzar (+moveY); derecha (dx > 0) = strafe derecha (+moveX)
    onTouchChange({
      moveX: dx / JOY_MAX_RADIUS,
      moveY: -dy / JOY_MAX_RADIUS,
    });
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onTouchChange({ moveX: 0, moveY: 0 });
  };

  const slideOnCd = slideCooldownRatio > 0.02;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none">
      {/* Zona táctil derecha invisible para girar la cámara libremente */}
      <div
        className="pointer-events-auto fixed bottom-0 left-[40%] right-0 top-14 z-10 touch-none"
        onPointerDown={(e) => {
          if (lookPointerId.current !== null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          lookPointerId.current = e.pointerId;
          lookLast.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (lookPointerId.current !== e.pointerId) return;
          const dx = e.clientX - lookLast.current.x;
          const dy = e.clientY - lookLast.current.y;
          lookLast.current = { x: e.clientX, y: e.clientY };
          onLook(dx * 1.15, dy * 0.9);
        }}
        onPointerUp={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
        onPointerCancel={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
      />

      {/* Joystick virtual analógico 360° (esquina inferior izquierda) */}
      <div className="pointer-events-auto fixed bottom-6 left-6 z-20 touch-none">
        <div
          ref={joyBaseRef}
          aria-label="Joystick de movimiento"
          className="relative flex h-32 w-32 items-center justify-center rounded-full border-2 border-white/25 bg-[#0c1524]/45"
          onPointerDown={(e) => {
            if (joyPointerId.current !== null) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            joyPointerId.current = e.pointerId;
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (joyPointerId.current !== e.pointerId) return;
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (joyPointerId.current === e.pointerId) resetJoystick();
          }}
          onPointerCancel={(e) => {
            if (joyPointerId.current === e.pointerId) resetJoystick();
          }}
        >
          {/* Anillo interior guía */}
          <span className="h-14 w-14 rounded-full border border-white/15" />
          {/* Perilla que sigue el dedo */}
          <span
            className="absolute h-12 w-12 rounded-full border-2 border-white/75 bg-white/30 shadow-lg"
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
          />
        </div>
      </div>

      {/* Botones táctiles separados sin solapamiento (esquina inferior derecha) */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-20 h-[196px] w-[216px]">
        {/* RECARGAR */}
        <button
          type="button"
          aria-label="Recargar"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onReload();
          }}
          className={`pointer-events-auto absolute bottom-[56px] right-[162px] flex h-12 w-12 touch-none flex-col items-center justify-center rounded-full border text-[9px] font-bold active:scale-95 ${
            reloading
              ? 'border-amber-400 bg-amber-500/30 text-amber-100'
              : ammo <= 5
                ? 'border-red-400/80 bg-red-500/25 text-red-100'
                : 'border-white/25 bg-[#0c1524]/65 text-slate-100'
          }`}
        >
          <RotateCw className="h-4 w-4" />
          <span className="font-mono-tabular leading-none">{reloading ? '...' : `${ammo}`}</span>
        </button>

        {/* ADS */}
        <button
          type="button"
          aria-label="Apuntar ADS"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleAds();
          }}
          className={`pointer-events-auto absolute bottom-[84px] right-[94px] flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border text-[9px] font-bold active:scale-95 ${
            adsActive
              ? 'border-sky-300 bg-sky-500/45 text-white'
              : 'border-white/25 bg-[#0c1524]/65 text-slate-100'
          }`}
        >
          <Focus className="h-5 w-5" />
          <span className="leading-none">ADS</span>
        </button>

        {/* SALTO */}
        <button
          type="button"
          aria-label="Saltar"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onJump();
            onTouchChange({ jump: true });
          }}
          onPointerUp={() => onTouchChange({ jump: false })}
          onPointerLeave={() => onTouchChange({ jump: false })}
          onPointerCancel={() => onTouchChange({ jump: false })}
          className="pointer-events-auto absolute bottom-[96px] right-2 flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border border-emerald-300/50 bg-[#0c1524]/65 text-[9px] font-bold text-emerald-100 active:scale-95 active:bg-emerald-500/45"
        >
          <ArrowUpFromLine className="h-5 w-5" />
          <span className="leading-none">SALTO</span>
        </button>

        {/* SLIDE / AGACHARSE */}
        <button
          type="button"
          aria-label="Slide o agacharse"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSlide();
            onTouchChange({ crouch: true });
          }}
          onPointerUp={() => onTouchChange({ crouch: false })}
          onPointerLeave={() => onTouchChange({ crouch: false })}
          onPointerCancel={() => onTouchChange({ crouch: false })}
          className={`pointer-events-auto absolute bottom-2 right-[98px] flex h-14 w-14 touch-none flex-col items-center justify-center overflow-hidden rounded-full border text-[9px] font-bold active:scale-95 active:bg-amber-500/45 ${
            slideOnCd
              ? 'border-white/15 bg-[#0c1524]/50 text-slate-400'
              : 'border-amber-300/60 bg-[#0c1524]/70 text-amber-100'
          }`}
        >
          <ChevronsDown className="h-5 w-5" />
          <span className="leading-none">SLIDE</span>
          {slideOnCd && (
            <span
              className="absolute bottom-0 left-0 h-1 bg-amber-400/90"
              style={{ width: `${Math.round(slideCooldownRatio * 100)}%` }}
            />
          )}
        </button>

        {/* DISPARAR (grande + permite arrastrar el dedo para seguir apuntando) */}
        <button
          type="button"
          aria-label="Disparar"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            firePointerId.current = e.pointerId;
            fireLast.current = { x: e.clientX, y: e.clientY };
            onTouchChange({ fire: true });
          }}
          onPointerMove={(e) => {
            if (firePointerId.current !== e.pointerId) return;
            const dx = e.clientX - fireLast.current.x;
            const dy = e.clientY - fireLast.current.y;
            fireLast.current = { x: e.clientX, y: e.clientY };
            onLook(dx * 0.9, dy * 0.75);
          }}
          onPointerUp={(e) => {
            if (firePointerId.current === e.pointerId) {
              firePointerId.current = null;
              onTouchChange({ fire: false });
            }
          }}
          onPointerCancel={(e) => {
            if (firePointerId.current === e.pointerId) {
              firePointerId.current = null;
              onTouchChange({ fire: false });
            }
          }}
          className="pointer-events-auto absolute bottom-0 right-0 flex h-20 w-20 touch-none flex-col items-center justify-center rounded-full border-2 border-[#ff9352] bg-[#ff6a1a]/55 text-white shadow-xl active:scale-95 active:bg-[#ff6a1a]/85"
        >
          <Crosshair className="h-8 w-8" />
          <span className="mt-0.5 text-[9px] font-bold tracking-wider">FUEGO</span>
        </button>
      </div>

      {/* Etiqueta sutil oculta si no se usa — el número de cargador total vive en HUD */}
      <span className="sr-only">
        {ammo}/{magSize}
      </span>
    </div>
  );
};
