/**
 * TouchControls.tsx
 * HUD táctil 100% móvil siempre activo con soporte multi-touch real (`touch-action: none`
 * + `setPointerCapture` por dedo en todos los controles).
 * Posiciones en % de pantalla, escala y opacidad leídas desde `settingsStore`.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Focus,
  ArrowUpFromLine,
  ChevronsDown,
  RotateCw,
  Pause,
  Anchor,
  Skull,
  Radio,
  Activity,
} from 'lucide-react';
import type { PlaygroundTouchInput } from '../game/core/PlaygroundEngine';
import {
  clampHudPosition,
  type AdsMode,
  type HudControlConfig,
  type HudControlId,
  type HudLayout,
} from '../game/core/settingsStore';
import { PLAYER_WEAPONS, WEAPON_ORDER, type PlayerWeaponId } from '../game/core/weaponSystem';
import { Minimap, type RadarEnemyDot } from './Minimap';

interface TouchControlsProps {
  visible: boolean;
  layout: HudLayout;
  adsMode: AdsMode;
  adsActive: boolean;
  reloading: boolean;
  reloadRatio: number;
  slideCooldownRatio: number;
  weaponId: PlayerWeaponId;
  ammo: number;
  magSize: number;
  kills: number;
  botCount: number;
  fps: number;
  roomCode: string | null;
  roomPlayerCount: number;
  onTouchChange: (partial: Partial<PlaygroundTouchInput>) => void;
  onLook: (dx: number, dy: number) => void;
  onToggleAds: () => void;
  onSlide: () => void;
  onJump: () => void;
  onReload: () => void;
  onSelectWeapon: (id: PlayerWeaponId) => void;
  onTogglePause: () => void;
  grappleEnabled: boolean;
  grappleActive: boolean;
  grappleInRange: boolean;
  grappleCooldownRatio: number;
  grappleCooldownLeft: number;
  grappleIsLedge: boolean;
  onGrapple: () => void;
  mapId: string;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  radarEnemies: RadarEnemyDot[];
  moveState: string;
  speedMs: number;
}

const JOY_MAX_RADIUS = 40;

export const TouchControls: React.FC<TouchControlsProps> = ({
  visible,
  layout,
  adsMode,
  adsActive,
  reloading,
  reloadRatio,
  slideCooldownRatio,
  weaponId,
  ammo,
  magSize,
  kills,
  botCount,
  fps,
  roomCode,
  roomPlayerCount,
  onTouchChange,
  onLook,
  onToggleAds,
  onSlide,
  onJump,
  onReload,
  onSelectWeapon,
  onTogglePause,
  grappleEnabled,
  grappleActive,
  grappleInRange,
  grappleCooldownRatio,
  grappleCooldownLeft,
  grappleIsLedge,
  onGrapple,
  mapId,
  playerX,
  playerY,
  playerZ,
  playerYaw,
  radarEnemies,
  moveState,
  speedMs,
}) => {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const firePointerId = useRef<number | null>(null);
  const fireLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const slidePointerId = useRef<number | null>(null);
  const adsPointerId = useRef<number | null>(null);

  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 844, h: 390 }
  );

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!visible) return null;

  const getStyle = (id: HudControlId, cfg: HudControlConfig): React.CSSProperties => {
    const safe = clampHudPosition(id, cfg.x, cfg.y, cfg.scale, viewport.w, viewport.h);
    return {
      left: `${safe.x}%`,
      top: `${safe.y}%`,
      opacity: cfg.opacity,
      transform: `translate(-50%, -50%) scale(${cfg.scale})`,
      transformOrigin: 'center center',
    };
  };

  const updateJoystick = (clientX: number, clientY: number, scale: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxPx = JOY_MAX_RADIUS * Math.max(0.5, scale);
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxPx) {
      dx = (dx / dist) * maxPx;
      dy = (dy / dist) * maxPx;
    }
    const localDx = dx / Math.max(0.5, scale);
    const localDy = dy / Math.max(0.5, scale);
    setKnobOffset({ x: localDx, y: localDy });
    onTouchChange({
      moveX: localDx / JOY_MAX_RADIUS,
      moveY: -localDy / JOY_MAX_RADIUS,
      sprint: dist > maxPx * 0.72,
    });
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onTouchChange({ moveX: 0, moveY: 0, sprint: false });
  };

  const slideOnCd = slideCooldownRatio > 0.02;
  const grappleOnCd = grappleCooldownRatio > 0.01 && !grappleActive;
  const grappleCirc = 2 * Math.PI * 25;
  const grappleDashOffset = grappleCirc * (1 - Math.max(0, Math.min(1, grappleCooldownRatio)));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none touch-none">
      {/* Superficie de giro libre de cámara TPS en toda la zona derecha */}
      <div
        className="pointer-events-auto fixed bottom-0 left-[32%] right-0 top-0 z-10 touch-none"
        onPointerDown={(e) => {
          if (lookPointerId.current !== null) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          lookPointerId.current = e.pointerId;
          lookLast.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (lookPointerId.current !== e.pointerId) return;
          e.preventDefault();
          const dx = e.clientX - lookLast.current.x;
          const dy = e.clientY - lookLast.current.y;
          lookLast.current = { x: e.clientX, y: e.clientY };
          onLook(dx * 1.15, dy * 0.95);
        }}
        onPointerUp={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
        onPointerCancel={(e) => {
          if (lookPointerId.current === e.pointerId) lookPointerId.current = null;
        }}
      />

      {/* Botón Pausa (siempre visible, reubicable y escalable) */}
      <button
        type="button"
        aria-label="Pausa"
        style={getStyle('pause', layout.pause)}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onTogglePause();
        }}
        className="pointer-events-auto fixed z-30 flex h-9 items-center gap-1.5 rounded-lg border border-white/20 bg-[#0c1524]/88 px-2.5 text-xs font-semibold text-white touch-none active:scale-95"
      >
        <Pause className="h-3.5 w-3.5 text-[#ff6a1a]" />
        <span>Pausa</span>
      </button>

      {/* Contador movible de Kills / Bots / Sala */}
      {layout.kills.visible && (
        <div
          style={getStyle('kills', layout.kills)}
          className="pointer-events-none fixed z-20 flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#0c1524]/82 px-2 py-1 text-[10px] text-slate-200"
        >
          <span className="flex items-center gap-1 font-mono-tabular font-bold text-amber-300">
            <Skull className="h-3 w-3" />
            {kills}
          </span>
          <span className="text-white/20">·</span>
          <span className="font-mono-tabular text-slate-300">{botCount} bots</span>
          {roomCode && (
            <>
              <span className="text-white/20">·</span>
              <span className="flex items-center gap-1 font-mono-tabular font-bold text-sky-300">
                <Radio className="h-3 w-3" />
                {roomCode}
                {roomPlayerCount > 0 ? ` (${roomPlayerCount})` : ''}
              </span>
            </>
          )}
        </div>
      )}

      {/* Indicador movible de FPS */}
      {layout.fps.visible && (
        <div
          style={getStyle('fps', layout.fps)}
          className="pointer-events-none fixed z-20 flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-[#0c1524]/82 px-2 py-1 text-[10px] font-bold text-emerald-300"
        >
          <Activity className="h-3 w-3 text-emerald-400" />
          <span className="font-mono-tabular">{fps} FPS</span>
        </div>
      )}

      {/* Widget movible de estado físico y velocidad (antes fijo en esquina: IDLE · 0.0 m/s) */}
      {layout.state_badge.visible && (
        <div
          style={getStyle('state_badge', layout.state_badge)}
          title="Estado físico actual y velocidad horizontal en metros/segundo"
          className="pointer-events-none fixed z-20 flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-[#0c1524]/82 px-2.5 py-1 text-[10px] text-slate-200"
        >
          <span
            className={`font-mono-tabular font-bold uppercase ${
              moveState === 'slide' ? 'text-amber-300' : moveState === 'sprint' ? 'text-sky-300' : 'text-white'
            }`}
          >
            {moveState.replace('_', ' ')}
          </span>
          <span className="text-white/25">·</span>
          <span className="font-mono-tabular text-slate-300">{speedMs.toFixed(1)} m/s</span>
        </div>
      )}

      {/* Minimapa radar circular movible */}
      {layout.minimap.visible && (
        <div
          style={getStyle('minimap', layout.minimap)}
          className="pointer-events-none fixed z-20"
        >
          <Minimap
            mapId={mapId}
            playerX={playerX}
            playerY={playerY}
            playerZ={playerZ}
            playerYaw={playerYaw}
            enemies={radarEnemies}
            size={112}
          />
        </div>
      )}

      {/* Selector rápido de armas (100% táctil, sin atajos de teclado) */}
      {layout.weapons.visible && (
        <div
          style={getStyle('weapons', layout.weapons)}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed z-30 flex items-center gap-1 whitespace-nowrap rounded-xl border border-white/15 bg-[#0c1524]/86 p-1 touch-none"
        >
          {WEAPON_ORDER.map((id) => {
            const spec = PLAYER_WEAPONS[id];
            const active = weaponId === id;
            return (
              <button
                key={id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectWeapon(id);
                }}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold touch-none active:scale-95 ${
                  active ? 'bg-[#ff6a1a] text-white' : 'text-slate-300'
                }`}
              >
                {spec.shortLabel}
              </button>
            );
          })}
          <span className="mx-0.5 h-4 w-[1px] bg-white/15" />
          <div className="flex min-w-[40px] flex-col items-end pr-1 text-[10px] leading-none">
            <span className={`font-mono-tabular font-bold ${reloading ? 'text-amber-300' : 'text-white'}`}>
              {reloading ? 'REC' : `${ammo}/${magSize}`}
            </span>
            {reloading && (
              <span className="mt-0.5 block h-1 w-8 overflow-hidden rounded-full bg-white/15">
                <span
                  className="block h-full bg-amber-300"
                  style={{ width: `${Math.round(reloadRatio * 100)}%` }}
                />
              </span>
            )}
          </div>
        </div>
      )}

      {/* Joystick virtual analógico 360° */}
      {layout.joystick.visible && (
        <div
          ref={joyBaseRef}
          aria-label="Joystick de movimiento"
          style={getStyle('joystick', layout.joystick)}
          onPointerDown={(e) => {
            if (joyPointerId.current !== null) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            joyPointerId.current = e.pointerId;
            updateJoystick(e.clientX, e.clientY, layout.joystick.scale);
          }}
          onPointerMove={(e) => {
            if (joyPointerId.current !== e.pointerId) return;
            e.preventDefault();
            updateJoystick(e.clientX, e.clientY, layout.joystick.scale);
          }}
          onPointerUp={(e) => {
            if (joyPointerId.current === e.pointerId) resetJoystick();
          }}
          onPointerCancel={(e) => {
            if (joyPointerId.current === e.pointerId) resetJoystick();
          }}
          className="pointer-events-auto fixed z-20 flex h-32 w-32 touch-none items-center justify-center rounded-full border-2 border-white/25 bg-[#0c1524]/45"
        >
          <span className="h-14 w-14 rounded-full border border-white/15" />
          <span
            className="absolute h-12 w-12 rounded-full border-2 border-white/75 bg-white/30 shadow-lg"
            style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
          />
        </div>
      )}

      {/* Botón Recargar */}
      {layout.reload.visible && (
        <button
          type="button"
          aria-label="Recargar"
          style={getStyle('reload', layout.reload)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onReload();
          }}
          className={`pointer-events-auto fixed z-20 flex h-12 w-12 touch-none flex-col items-center justify-center rounded-full border text-[8px] font-bold active:scale-95 ${
            reloading
              ? 'border-amber-300 bg-amber-500/45 text-white'
              : 'border-white/25 bg-[#0c1524]/68 text-slate-100'
          }`}
        >
          <RotateCw className={`h-4 w-4 ${reloading ? 'animate-spin' : ''}`} />
          <span className="leading-none">REC</span>
        </button>
      )}

      {/* Botón Apuntar (ADS) - soporta Tocar (toggle) o Mantener (hold) */}
      {layout.ads.visible && (
        <button
          type="button"
          aria-label="Apuntar ADS"
          style={getStyle('ads', layout.ads)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (adsMode === 'hold') {
              e.currentTarget.setPointerCapture(e.pointerId);
              adsPointerId.current = e.pointerId;
              onTouchChange({ ads: true });
            } else {
              onToggleAds();
            }
          }}
          onPointerUp={(e) => {
            if (adsPointerId.current === e.pointerId) {
              adsPointerId.current = null;
              onTouchChange({ ads: false });
            }
          }}
          onPointerCancel={(e) => {
            if (adsPointerId.current === e.pointerId) {
              adsPointerId.current = null;
              onTouchChange({ ads: false });
            }
          }}
          className={`pointer-events-auto fixed z-20 flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border text-[9px] font-bold active:scale-95 ${
            adsActive ? 'border-sky-300 bg-sky-500/45 text-white' : 'border-white/25 bg-[#0c1524]/68 text-slate-100'
          }`}
        >
          <Focus className="h-5 w-5" />
          <span className="leading-none">ADS</span>
        </button>
      )}

      {/* Botón Saltar */}
      {layout.jump.visible && (
        <button
          type="button"
          aria-label="Saltar"
          style={getStyle('jump', layout.jump)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onJump();
          }}
          className="pointer-events-auto fixed z-20 flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border border-emerald-300/50 bg-[#0c1524]/68 text-[9px] font-bold text-emerald-100 active:scale-95 active:bg-emerald-500/45"
        >
          <ArrowUpFromLine className="h-5 w-5" />
          <span className="leading-none">SALTO</span>
        </button>
      )}

      {/* Botón Slide / Agachar (multi-touch real con pointer capture) */}
      {layout.slide.visible && (
        <button
          type="button"
          aria-label="Slide"
          style={getStyle('slide', layout.slide)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            slidePointerId.current = e.pointerId;
            onSlide();
            onTouchChange({ slideHeld: true });
          }}
          onPointerUp={(e) => {
            if (slidePointerId.current === e.pointerId) {
              slidePointerId.current = null;
              onTouchChange({ slideHeld: false });
            }
          }}
          onPointerCancel={(e) => {
            if (slidePointerId.current === e.pointerId) {
              slidePointerId.current = null;
              onTouchChange({ slideHeld: false });
            }
          }}
          className={`pointer-events-auto fixed z-20 flex h-14 w-14 touch-none flex-col items-center justify-center overflow-hidden rounded-full border text-[9px] font-bold active:scale-95 ${
            slideOnCd
              ? 'border-white/15 bg-[#0c1524]/45 text-slate-400'
              : 'border-amber-300/60 bg-[#0c1524]/72 text-amber-100 active:bg-amber-500/45'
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
      )}

      {/* Botón dedicado de Pistola de Gancho (habilidad independiente, no ocupa slot de arma) */}
      {grappleEnabled && layout.grapple.visible && (
        <button
          type="button"
          aria-label="Pistola de Gancho"
          style={getStyle('grapple', layout.grapple)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onGrapple();
          }}
          className={`pointer-events-auto fixed z-20 flex h-14 w-14 touch-none flex-col items-center justify-center rounded-full border-2 text-[8px] font-bold active:scale-95 ${
            grappleActive
              ? 'border-amber-300 bg-amber-500/45 text-white shadow-lg'
              : grappleOnCd
                ? 'border-white/15 bg-[#0c1524]/65 text-slate-400'
                : grappleInRange
                  ? grappleIsLedge
                    ? 'border-cyan-200 bg-cyan-500/45 text-white shadow-[0_0_16px_rgba(34,211,238,0.55)]'
                    : 'border-sky-300 bg-sky-500/38 text-sky-50 shadow-[0_0_12px_rgba(56,189,248,0.4)]'
                  : 'border-white/25 bg-[#0c1524]/68 text-slate-200'
          }`}
        >
          {grappleOnCd && (
            <svg viewBox="0 0 56 56" className="pointer-events-none absolute inset-0 h-full w-full -rotate-90">
              <circle
                cx="28"
                cy="28"
                r="25"
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="3"
              />
              <circle
                cx="28"
                cy="28"
                r="25"
                fill="none"
                stroke="#22d3ee"
                strokeWidth="3"
                strokeDasharray={grappleCirc}
                strokeDashoffset={grappleDashOffset}
                strokeLinecap="round"
              />
            </svg>
          )}
          <Anchor
            className={`h-5 w-5 ${
              grappleActive
                ? 'text-amber-100'
                : grappleOnCd
                  ? 'text-slate-400'
                  : grappleInRange
                    ? 'text-cyan-100'
                    : 'text-slate-200'
            }`}
          />
          <span className="mt-0.5 leading-none font-mono-tabular">
            {grappleActive
              ? 'SOLTAR'
              : grappleOnCd
                ? `${grappleCooldownLeft.toFixed(1)}s`
                : 'GANCHO'}
          </span>
        </button>
      )}

      {/* Botón Disparar principal (con arrastre integrado para corregir mira mientras dispara) */}
      {layout.fire.visible && (
        <button
          type="button"
          aria-label="Disparar"
          style={getStyle('fire', layout.fire)}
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
            e.preventDefault();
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
          className="pointer-events-auto fixed z-20 flex h-20 w-20 touch-none flex-col items-center justify-center rounded-full border-2 border-[#ff9352] bg-[#ff6a1a]/60 text-white shadow-xl active:scale-95 active:bg-[#ff6a1a]/88"
        >
          <Crosshair className="h-8 w-8" />
          <span className="mt-0.5 text-[9px] font-bold tracking-wider">FUEGO</span>
        </button>
      )}
    </div>
  );
};
