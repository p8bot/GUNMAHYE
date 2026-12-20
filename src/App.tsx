/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Skull } from 'lucide-react';
import { DEFAULT_MOVEMENT_TUNING, type MovementTuning } from './game/core/movementController';
import { PlaygroundEngine, type PlaygroundHudSnapshot } from './game/core/PlaygroundEngine';
import { PLAYER_WEAPONS, WEAPON_ORDER, type PlayerWeaponId } from './game/core/weaponSystem';
import { PauseMenuModal } from './components/PauseMenuModal';
import { TuningPanel } from './components/TuningPanel';
import { TouchControls } from './components/TouchControls';

const INITIAL_HUD: PlaygroundHudSnapshot = {
  fps: 60,
  state: 'idle',
  speedMs: 0,
  grounded: true,
  adsActive: false,
  slideCooldownRatio: 0,
  hitmarker: 0,
  hitmarkerKind: 'none',
  weaponId: 'rifle',
  ammo: PLAYER_WEAPONS.rifle.magSize,
  magSize: PLAYER_WEAPONS.rifle.magSize,
  reloading: false,
  reloadRatio: 0,
  kills: 0,
  botCount: 2,
  botBehavior: 'strafe',
  showHitboxes: false,
  paused: false,
};

export default function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PlaygroundEngine | null>(null);

  const [hud, setHud] = useState<PlaygroundHudSnapshot>(INITIAL_HUD);
  const [tuning, setTuning] = useState<MovementTuning>(DEFAULT_MOVEMENT_TUNING);
  const [shadows, setShadows] = useState(true);
  const [muted, setMuted] = useState(false);
  const [isTouchMode, setIsTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches ||
      window.innerWidth <= 920
    );
  });

  useEffect(() => {
    const check = () => {
      setIsTouchMode(
        'ontouchstart' in window ||
          navigator.maxTouchPoints > 0 ||
          window.matchMedia('(pointer: coarse)').matches ||
          window.innerWidth <= 920
      );
    };
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new PlaygroundEngine(host, (snap) => setHud(snap));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleTuningChange = useCallback((partial: Partial<MovementTuning>) => {
    setTuning((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.setTuning(partial);
      return next;
    });
  }, []);

  const handleShadowsChange = useCallback((enabled: boolean) => {
    setShadows(enabled);
    engineRef.current?.setShadows(enabled);
  }, []);

  const handleSelectWeapon = useCallback((id: PlayerWeaponId) => {
    engineRef.current?.selectWeapon(id);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.sound.setMuted(next);
      return next;
    });
  }, []);

  const hitmarkerColor =
    hud.hitmarkerKind === 'kill'
      ? 'text-rose-400'
      : hud.hitmarkerKind === 'head'
        ? 'text-yellow-300'
        : 'text-[#ff6a1a]';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e1522]">
      {/* Canvas WebGL limpio a pantalla completa */}
      <div ref={hostRef} className="fixed inset-0 h-full w-full" />

      {/* Botón compacto de Pausa + Kills / Bots arriba a la izquierda */}
      <div className="pointer-events-auto fixed left-3 top-3 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => engineRef.current?.togglePause()}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/88 px-2.5 text-xs font-semibold text-white hover:bg-[#16263f]"
        >
          <Pause className="h-3.5 w-3.5 text-[#ff6a1a]" />
          <span className="hidden sm:inline">Pausa</span>
        </button>

        <div className="flex h-8 items-center gap-2 rounded-lg border border-white/15 bg-[#0c1524]/82 px-2.5 text-[11px] text-slate-200">
          <span className="flex items-center gap-1 font-mono-tabular font-bold text-amber-300">
            <Skull className="h-3 w-3" />
            {hud.kills}
          </span>
          <span className="hidden text-white/20 sm:inline">·</span>
          <span className="hidden font-mono-tabular text-slate-300 sm:inline">{hud.botCount} bots</span>
        </div>
      </div>

      {/* Mira minimalista siempre centrada + hitmarker diferenciado (cuerpo / cabeza / kill) */}
      <div className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center">
        <div
          className="relative flex items-center justify-center transition-transform duration-75"
          style={{
            width: hud.weaponId === 'shotgun' ? (hud.adsActive ? 28 : 40) : hud.adsActive ? 18 : 28,
            height: hud.weaponId === 'shotgun' ? (hud.adsActive ? 28 : 40) : hud.adsActive ? 18 : 28,
          }}
        >
          <span
            className={`absolute left-1/2 top-0 h-1.5 w-[2px] -translate-x-1/2 rounded-full ${
              hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
            }`}
          />
          <span
            className={`absolute bottom-0 left-1/2 h-1.5 w-[2px] -translate-x-1/2 rounded-full ${
              hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
            }`}
          />
          <span
            className={`absolute left-0 top-1/2 h-[2px] w-1.5 -translate-y-1/2 rounded-full ${
              hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
            }`}
          />
          <span
            className={`absolute right-0 top-1/2 h-[2px] w-1.5 -translate-y-1/2 rounded-full ${
              hud.adsActive ? 'bg-sky-300' : 'bg-white/85'
            }`}
          />
          <span className={`h-1 w-1 rounded-full ${hud.adsActive ? 'bg-sky-300' : 'bg-white/90'}`} />
          {hud.hitmarker > 0 && (
            <svg viewBox="0 0 24 24" className={`absolute h-7 w-7 ${hitmarkerColor}`}>
              <path
                d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"
                stroke="currentColor"
                strokeWidth={hud.hitmarkerKind === 'kill' ? '2.8' : '2.3'}
                strokeLinecap="round"
              />
            </svg>
          )}
        </div>
      </div>

      {/* Selector rápido de armas + munición discreta (arriba-centro para no tapar controles táctiles) */}
      <div className="pointer-events-auto fixed left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-xl border border-white/15 bg-[#0c1524]/84 p-1 sm:gap-1">
        {WEAPON_ORDER.map((id) => {
          const spec = PLAYER_WEAPONS[id];
          const active = hud.weaponId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelectWeapon(id)}
              className={`flex items-center gap-1 rounded-lg px-1.5 py-1 text-[9px] font-bold transition sm:px-2 sm:text-[10px] ${
                active ? 'bg-[#ff6a1a] text-white' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {!isTouchMode && <span className="opacity-70">{spec.keyHint}</span>}
              <span>{spec.shortLabel}</span>
            </button>
          );
        })}
        <span className="mx-1 h-4 w-[1px] bg-white/15" />
        <div className="flex min-w-[44px] flex-col items-end pr-1 text-[10px] leading-none">
          <span className={`font-mono-tabular font-bold ${hud.reloading ? 'text-amber-300' : 'text-white'}`}>
            {hud.reloading ? 'REC' : `${hud.ammo}/${hud.magSize}`}
          </span>
          {hud.reloading && (
            <span className="mt-0.5 block h-1 w-9 overflow-hidden rounded-full bg-white/15">
              <span
                className="block h-full bg-amber-300"
                style={{ width: `${Math.round(hud.reloadRatio * 100)}%` }}
              />
            </span>
          )}
        </div>
      </div>

      {/* Panel pequeño de tuning en vivo */}
      <TuningPanel
        hud={hud}
        tuning={tuning}
        shadows={shadows}
        onTuningChange={handleTuningChange}
        onShadowsChange={handleShadowsChange}
        onTestHit={() => engineRef.current?.triggerHitTest()}
        onResetPos={() => engineRef.current?.resetPosition()}
      />

      {/* Controles táctiles limpios (ocultos mientras el Menú de Pausa está abierto) */}
      <TouchControls
        visible={isTouchMode && !hud.paused}
        adsActive={hud.adsActive}
        reloading={hud.reloading}
        slideCooldownRatio={hud.slideCooldownRatio}
        onTouchChange={(p) => engineRef.current?.setTouchInput(p)}
        onLook={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
        onToggleAds={() => engineRef.current?.toggleAds()}
        onSlide={() => engineRef.current?.triggerSlide()}
        onJump={() => engineRef.current?.triggerJump()}
        onReload={() => engineRef.current?.triggerReload()}
      />

      {/* Menú de Pausa con gestión en vivo de Bots de Práctica (roomConfig) */}
      <PauseMenuModal
        open={hud.paused}
        hud={hud}
        muted={muted}
        onResume={() => engineRef.current?.setPaused(false)}
        onAddBot={() => engineRef.current?.addBot()}
        onRemoveBot={() => engineRef.current?.removeBot()}
        onSetBehavior={(b) => engineRef.current?.setBotBehavior(b)}
        onResetBots={() => engineRef.current?.resetBots()}
        onHealBots={() => engineRef.current?.healBots()}
        onToggleHitboxes={(show) => engineRef.current?.setShowBotHitboxes(show)}
        onToggleMute={handleToggleMute}
        onResetPos={() => engineRef.current?.resetPosition()}
      />

      {/* Leyenda mínima solo en escritorio */}
      {!isTouchMode && !hud.paused && (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-lg border border-white/10 bg-[#0c1524]/70 px-3 py-1 text-[10px] font-medium tracking-wide text-slate-200">
          WASD Mover · Shift Sprint · C Slide · Space Salto · 1/2/3 Armas · Click / F Disparo · Q / Clic Der ADS · R Recargar · Esc Pausa
        </div>
      )}
    </div>
  );
}
