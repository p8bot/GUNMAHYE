/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Radio, Skull, Volume2, VolumeX, X } from 'lucide-react';
import {
  DEFAULT_VEHICLE_CONFIG,
  type GameModeId,
  type PlayerNetState,
  type RoomSummary,
  type ServerMessage,
  type VehicleConfig,
} from './shared/protocol';
import type { AnimRigColors } from './game/core/animRig';
import { MAX_PRACTICE_BOTS, type BotBehavior } from './game/core/botSystem';
import { parseChibiGltfFile } from './game/core/chibiGltfLoader';
import { DEFAULT_MOVEMENT_TUNING, type MovementTuning } from './game/core/movementController';
import {
  PlaygroundEngine,
  type AppScreenMode,
  type PlaygroundHudSnapshot,
} from './game/core/PlaygroundEngine';
import {
  loadAppSettings,
  loadHudLayout,
  saveAppSettings,
  saveHudLayout,
  type AppSettings,
  type HudLayout,
} from './game/core/settingsStore';
import { PLAYER_WEAPONS, type PlayerWeaponId } from './game/core/weaponSystem';
import { MAP_CATALOG, MAP_ORDER, type MapId } from './game/world/mapDefs';
import { getSavedServerUrl, NetworkClient } from './game/network/NetworkClient';
import { P2PClient } from './game/network/P2PClient';
import { CharacterModal } from './components/CharacterModal';
import { HudLayoutEditor } from './components/HudLayoutEditor';
import { PauseMenuModal } from './components/PauseMenuModal';
import { RoomLobbyModal } from './components/RoomLobbyModal';
import { TitleScreen } from './components/TitleScreen';
import { TouchControls } from './components/TouchControls';
import { TuningPanel } from './components/TuningPanel';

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
  paused: true,
  mode: 'menu',
  mapId: 'rooftops',
  grappleEnabled: true,
  grappleActive: false,
  grappleInRange: false,
  grappleCooldownRatio: 0,
  grappleCooldownLeft: 0,
  grappleIsLedge: false,
};

const BEHAVIOR_LABELS: Array<{ id: BotBehavior; label: string }> = [
  { id: 'static', label: 'Estático' },
  { id: 'strafe', label: 'Strafe' },
  { id: 'combat', label: 'Combate' },
];

export default function App() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PlaygroundEngine | null>(null);
  const netRef = useRef<NetworkClient | null>(null);
  const p2pRef = useRef<P2PClient | null>(null);
  const activeNetKindRef = useRef<'none' | 'lan' | 'p2p'>('none');
  const remotePlayersRef = useRef<PlayerNetState[]>([]);

  const [appSettings, setAppSettings] = useState<AppSettings>(() => loadAppSettings());
  const [hud, setHud] = useState<PlaygroundHudSnapshot>(INITIAL_HUD);
  const [tuning, setTuning] = useState<MovementTuning>(DEFAULT_MOVEMENT_TUNING);
  const [shadows, setShadows] = useState(true);

  // Estado explícito de pantalla: SIEMPRE arranca en 'menu'
  const [mode, setMode] = useState<AppScreenMode>('menu');
  const [editorReturnMode, setEditorReturnMode] = useState<'menu' | 'paused'>('menu');
  const [showLanModal, setShowLanModal] = useState(false);
  const [showCharacterModal, setShowCharacterModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [loadingModel, setLoadingModel] = useState(false);

  // Estado de red LAN (WebSocket) y P2P (PeerJS WebRTC)
  const [serverUrl, setServerUrl] = useState<string>(() => getSavedServerUrl());
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [p2pStatus, setP2pStatus] = useState<'idle' | 'hosting' | 'connected' | 'connecting' | 'error'>('idle');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [currentRoomCode, setCurrentRoomCode] = useState<string | null>(null);
  const [lanError, setLanError] = useState<string | null>(null);
  const [roomPlayerCount, setRoomPlayerCount] = useState(0);

  // Diseño de HUD táctil persistente en % de pantalla (`settingsStore` -> `localStorage`)
  const [hudLayout, setHudLayout] = useState<HudLayout>(() => loadHudLayout());

  const modeRef = useRef<AppScreenMode>(mode);
  const roomCodeRef = useRef<string | null>(currentRoomCode);
  const connStatusRef = useRef(connStatus);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    roomCodeRef.current = currentRoomCode;
  }, [currentRoomCode]);
  useEffect(() => {
    connStatusRef.current = connStatus;
  }, [connStatus]);

  const currentVehicleConfig = useMemo<VehicleConfig>(
    () => ({
      ...DEFAULT_VEHICLE_CONFIG,
      ninjaSuitColor: appSettings.ninjaColors.suit,
      ninjaBeltColor: appSettings.ninjaColors.belt,
      ninjaSkinColor: appSettings.ninjaColors.skin,
      ninjaBladeColor: appSettings.ninjaColors.blade,
      ninjaHairColor: appSettings.ninjaColors.hair,
      ninjaMaskColor: appSettings.ninjaColors.mask,
      ninjaEyeColor: appSettings.ninjaColors.eye,
    }),
    [appSettings.ninjaColors]
  );

  const persistSettings = useCallback((updater: (prev: AppSettings) => AppSettings) => {
    setAppSettings((prev) => {
      const next = updater(prev);
      saveAppSettings(next);
      return next;
    });
  }, []);

  const changeMode = useCallback((nextMode: AppScreenMode) => {
    setMode(nextMode);
    engineRef.current?.setMode(nextMode);
    if (nextMode === 'playing') {
      setShowLanModal(false);
      setShowCharacterModal(false);
      setShowSettingsModal(false);
    }
  }, []);

  // Inicializar motor Three.js arrancando en modo 'menu'
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new PlaygroundEngine(host, (snap) => {
      setHud(snap);
      setMode(snap.mode);
    });
    engineRef.current = engine;

    const initial = loadAppSettings();
    engine.setMode('menu');
    engine.setLookSensitivity(initial.lookSensitivity);
    engine.sound.setMuted(initial.muted);
    engine.setRigColors(initial.ninjaColors);
    engine.selectWeapon(initial.defaultWeapon);
    engine.setMap(initial.mapId);
    engine.setGrappleConfig({
      enabled: initial.grappleEnabled,
      cooldown: initial.grappleCooldown,
    });

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Manejador unificado de mensajes LAN / P2P
  const handleServerMessage = useCallback(
    (source: 'lan' | 'p2p', msg: ServerMessage) => {
      const localId = source === 'lan' ? netRef.current?.playerId || '' : p2pRef.current?.playerId || '';

      if (msg.type === 'welcome') {
        if (source === 'lan') setRooms(msg.rooms);
      } else if (msg.type === 'room_list') {
        if (source === 'lan') setRooms(msg.rooms);
      } else if (msg.type === 'room_error') {
        setLanError(msg.message);
      } else if (msg.type === 'joined_room') {
        activeNetKindRef.current = source;
        setLanError(null);
        setCurrentRoomCode(msg.room.code);
        remotePlayersRef.current = msg.players;
        setRoomPlayerCount(msg.players.length);
        engineRef.current?.syncRemotePlayers(msg.players, localId);
        setShowLanModal(false);
        setShowCharacterModal(false);
        setShowSettingsModal(false);
        setMode('playing');
        engineRef.current?.setMode('playing');
      } else if (msg.type === 'state_snapshot') {
        if (activeNetKindRef.current !== source) return;
        remotePlayersRef.current = msg.players;
        setRoomPlayerCount(msg.players.length);
        engineRef.current?.syncRemotePlayers(msg.players, localId);
      } else if (msg.type === 'player_left') {
        if (activeNetKindRef.current !== source) return;
        const next = remotePlayersRef.current.filter((p) => p.id !== msg.playerId);
        remotePlayersRef.current = next;
        setRoomPlayerCount(next.length);
        engineRef.current?.syncRemotePlayers(next, localId);
      } else if (msg.type === 'player_joined') {
        if (activeNetKindRef.current !== source) return;
        const exists = remotePlayersRef.current.some((p) => p.id === msg.player.id);
        const next = exists ? remotePlayersRef.current : [...remotePlayersRef.current, msg.player];
        remotePlayersRef.current = next;
        setRoomPlayerCount(next.length);
        engineRef.current?.syncRemotePlayers(next, localId);
      }
    },
    []
  );

  // Inicializar clientes de red (WebSocket LAN + PeerJS P2P)
  useEffect(() => {
    const net = new NetworkClient(
      (msg) => handleServerMessage('lan', msg),
      (status) => setConnStatus(status),
      serverUrl
    );
    netRef.current = net;

    const p2p = new P2PClient(
      (msg) => handleServerMessage('p2p', msg),
      (status, info) => {
        setP2pStatus(status);
        if (status === 'error' && info) {
          setLanError(info);
        }
      }
    );
    p2pRef.current = p2p;

    return () => {
      net.dispose();
      netRef.current = null;
      p2p.dispose();
      p2pRef.current = null;
    };
    // Only instantiate once on mount; URL updates go through netRef.current.setServerUrl
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleServerMessage]);

  // Enviar estado local a ~18Hz cuando hay sala activa y estamos jugando
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!roomCodeRef.current || modeRef.current !== 'playing') return;
      const engine = engineRef.current;
      if (!engine) return;
      const snap = engine.getLocalNetSnapshot();
      const msg = {
        type: 'player_state' as const,
        x: snap.x,
        y: snap.y,
        z: snap.z,
        yaw: snap.yaw,
        pitch: snap.pitch,
        roll: 0,
        vx: snap.vx,
        vy: snap.vy,
        vz: snap.vz,
        steer: 0,
        speed: snap.speed,
        nitro: 100,
        boostActive: false,
        onFoot: true,
        stance: snap.stance,
        animState: snap.animState,
        weaponId: snap.weaponId,
        isGrounded: snap.isGrounded,
        isAiming: snap.isAiming,
        isReloading: snap.isReloading,
        isGrappling: snap.isGrappling,
        firePulse: snap.firePulse,
      };
      if (activeNetKindRef.current === 'lan') {
        netRef.current?.send(msg);
      } else if (activeNetKindRef.current === 'p2p') {
        p2pRef.current?.send(msg);
      }
    }, 55);
    return () => clearInterval(timer);
  }, []);

  // Handlers de configuración y personalización
  const handleNameChange = useCallback(
    (name: string) => {
      persistSettings((prev) => ({ ...prev, playerName: name }));
    },
    [persistSettings]
  );

  const handleColorsChange = useCallback(
    (partial: Partial<AnimRigColors>) => {
      persistSettings((prev) => {
        const nextColors = { ...prev.ninjaColors, ...partial };
        engineRef.current?.setRigColors(nextColors);
        return { ...prev, ninjaColors: nextColors };
      });
    },
    [persistSettings]
  );

  const handleSelectWeapon = useCallback(
    (id: PlayerWeaponId) => {
      engineRef.current?.selectWeapon(id);
      persistSettings((prev) => ({ ...prev, defaultWeapon: id }));
    },
    [persistSettings]
  );

  const handleSensitivityChange = useCallback(
    (sens: number) => {
      engineRef.current?.setLookSensitivity(sens);
      persistSettings((prev) => ({ ...prev, lookSensitivity: sens }));
    },
    [persistSettings]
  );

  const handleToggleMute = useCallback(() => {
    persistSettings((prev) => {
      const nextMuted = !prev.muted;
      engineRef.current?.sound.setMuted(nextMuted);
      return { ...prev, muted: nextMuted };
    });
  }, [persistSettings]);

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

  const handleSelectMap = useCallback(
    (mapId: MapId) => {
      engineRef.current?.setMap(mapId);
      persistSettings((prev) => ({ ...prev, mapId }));
    },
    [persistSettings]
  );

  const handleToggleGrapple = useCallback(
    (enabled: boolean) => {
      engineRef.current?.setGrappleConfig({ enabled });
      persistSettings((prev) => ({ ...prev, grappleEnabled: enabled }));
    },
    [persistSettings]
  );

  const handleGrappleCooldownChange = useCallback(
    (cooldown: number) => {
      engineRef.current?.setGrappleConfig({ cooldown });
      persistSettings((prev) => ({ ...prev, grappleCooldown: cooldown }));
    },
    [persistSettings]
  );

  // Handlers LAN / P2P
  const handleServerUrlSave = useCallback((url: string) => {
    setServerUrl(url);
    setLanError(null);
    netRef.current?.setServerUrl(url);
  }, []);

  const handleRefreshRooms = useCallback(() => {
    setLanError(null);
    if (connStatusRef.current === 'connected') {
      netRef.current?.send({ type: 'list_rooms' });
    } else {
      netRef.current?.setServerUrl(serverUrl);
    }
  }, [serverUrl]);

  const handleCreateRoom = useCallback(
    (name: string, gameMode: GameModeId, maxPlayers: number) => {
      setLanError(null);
      const playerName = appSettings.playerName.trim() || 'Ninja';
      if (connStatusRef.current === 'connected' && netRef.current) {
        netRef.current.send({
          type: 'create_room',
          name,
          mode: gameMode,
          maxPlayers,
          playerName,
          vehicle: currentVehicleConfig,
        });
      } else if (p2pRef.current) {
        p2pRef.current.createRoom(name, gameMode, maxPlayers, playerName, currentVehicleConfig);
      }
    },
    [appSettings.playerName, currentVehicleConfig]
  );

  const handleJoinRoom = useCallback(
    (code: string) => {
      setLanError(null);
      const playerName = appSettings.playerName.trim() || 'Ninja';
      if (connStatusRef.current === 'connected' && netRef.current) {
        netRef.current.send({
          type: 'join_room',
          code,
          playerName,
          vehicle: currentVehicleConfig,
        });
      } else if (p2pRef.current) {
        p2pRef.current.joinRoom(code, playerName, currentVehicleConfig);
      }
    },
    [appSettings.playerName, currentVehicleConfig]
  );

  // Handlers de sub-modales del menú y editor de HUD
  const handleOpenCharacter = useCallback(() => {
    setShowCharacterModal(true);
    engineRef.current?.setMenuFocusCharacter(true);
  }, []);

  const handleCloseCharacter = useCallback(() => {
    setShowCharacterModal(false);
    engineRef.current?.setMenuFocusCharacter(false);
  }, []);

  const handleOpenHudEditor = useCallback(
    (from: 'menu' | 'paused') => {
      setEditorReturnMode(from);
      setShowLanModal(false);
      setShowCharacterModal(false);
      setShowSettingsModal(false);
      changeMode('hud_editor');
    },
    [changeMode]
  );

  const handleSaveHudLayout = useCallback(
    (nextLayout: HudLayout) => {
      saveHudLayout(nextLayout);
      setHudLayout(nextLayout);
      changeMode(editorReturnMode);
    },
    [changeMode, editorReturnMode]
  );

  const handleCancelHudEditor = useCallback(() => {
    changeMode(editorReturnMode);
  }, [changeMode, editorReturnMode]);

  const handleReturnToMenu = useCallback(() => {
    setShowLanModal(false);
    setShowCharacterModal(false);
    setShowSettingsModal(false);
    engineRef.current?.setMenuFocusCharacter(false);
    changeMode('menu');
  }, [changeMode]);

  const hitmarkerColor =
    hud.hitmarkerKind === 'kill'
      ? 'text-rose-400'
      : hud.hitmarkerKind === 'head'
        ? 'text-yellow-300'
        : 'text-[#ff6a1a]';

  const anyMenuOverlay = showLanModal || showCharacterModal || showSettingsModal;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e1522] touch-none">
      {/* Canvas WebGL limpio a pantalla completa */}
      <div ref={hostRef} className="fixed inset-0 h-full w-full touch-none" />

      {/* ===== ESTADO: MENU PRINCIPAL / LOBBY ===== */}
      {mode === 'menu' && !anyMenuOverlay && (
        <TitleScreen
          playerName={appSettings.playerName}
          onNameChange={handleNameChange}
          ninjaColors={appSettings.ninjaColors}
          weaponId={hud.weaponId}
          botCount={hud.botCount}
          connStatus={connStatus}
          p2pStatus={p2pStatus}
          roomCode={currentRoomCode}
          roomCount={rooms.length}
          muted={appSettings.muted}
          onToggleMute={handleToggleMute}
          onQuickPlay={() => changeMode('playing')}
          onOpenLan={() => {
            setLanError(null);
            setShowLanModal(true);
          }}
          onOpenCharacter={handleOpenCharacter}
          onOpenHudEditor={() => handleOpenHudEditor('menu')}
          onOpenSettings={() => setShowSettingsModal(true)}
          onOrbit={(dx) => engineRef.current?.orbitMenu(dx)}
          mapId={appSettings.mapId}
          onSelectMap={handleSelectMap}
        />
      )}

      {/* Personalización de personaje Chibi Ninja y armas en 3D */}
      {mode === 'menu' && showCharacterModal && (
        <CharacterModal
          open={showCharacterModal}
          colors={appSettings.ninjaColors}
          weaponId={hud.weaponId}
          customModelName={customModelName}
          modelError={modelError}
          loadingModel={loadingModel}
          onColorsChange={handleColorsChange}
          onImportModel={async (file) => {
            setModelError(null);
            setLoadingModel(true);
            try {
              const loaded = await parseChibiGltfFile(file, appSettings.ninjaColors);
              engineRef.current?.setCustomGltf(loaded);
              setCustomModelName(file.name);
            } catch (err) {
              setModelError(err instanceof Error ? err.message : 'Error al importar el modelo 3D.');
            } finally {
              setLoadingModel(false);
            }
          }}
          onResetModel={() => {
            engineRef.current?.setCustomGltf(null);
            setCustomModelName(null);
            setModelError(null);
          }}
          onSelectWeapon={handleSelectWeapon}
          onOrbit={(dx) => engineRef.current?.orbitMenu(dx)}
          onClose={handleCloseCharacter}
        />
      )}

      {/* Configuración rápida desde el menú (sala/bots, sonido, sensibilidad) */}
      {mode === 'menu' && showSettingsModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/75 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0c1524] p-4 text-slate-100 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
              <h2 className="font-display text-base font-bold text-white">Configuración</h2>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 text-slate-200 hover:bg-white/10"
                aria-label="Cerrar configuración"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Mapa y Gancho en configuración rápida */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Mapa</span>
                  <span className="text-[10px] text-cyan-200">{MAP_CATALOG[appSettings.mapId].shortLabel}</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MAP_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectMap(id)}
                      className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                        appSettings.mapId === id
                          ? 'border-cyan-300/80 bg-cyan-500/25 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      {MAP_CATALOG[id].shortLabel}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-white/10 pt-2 text-xs">
                  <span className="font-semibold text-slate-200">Pistola de Gancho</span>
                  <button
                    type="button"
                    onClick={() => handleToggleGrapple(!appSettings.grappleEnabled)}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      appSettings.grappleEnabled
                        ? 'border-cyan-300/60 bg-cyan-500/25 text-cyan-100'
                        : 'border-white/15 bg-white/5 text-slate-400'
                    }`}
                  >
                    {appSettings.grappleEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Bots de práctica */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Bots en la arena</span>
                  <span className="font-mono-tabular font-bold text-amber-300">
                    {hud.botCount} / {MAX_PRACTICE_BOTS}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.removeBot()}
                    disabled={hud.botCount <= 0}
                    className="flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/5 py-2 text-xs font-bold disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                    Quitar
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.addBot()}
                    disabled={hud.botCount >= MAX_PRACTICE_BOTS}
                    className="flex items-center justify-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/20 py-2 text-xs font-bold text-emerald-100 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Añadir
                  </button>
                </div>
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  {BEHAVIOR_LABELS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => engineRef.current?.setBotBehavior(opt.id)}
                      className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                        hud.botBehavior === opt.id
                          ? 'border-[#ff6a1a] bg-[#ff6a1a]/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sensibilidad de cámara */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Sensibilidad de cámara</span>
                  <span className="font-mono-tabular font-bold text-amber-300">
                    {appSettings.lookSensitivity.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={appSettings.lookSensitivity}
                  onChange={(e) => handleSensitivityChange(Number(e.target.value))}
                  className="w-full accent-[#ff6a1a]"
                />
              </div>

              {/* Sonido y sombras */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-100"
                >
                  {appSettings.muted ? (
                    <VolumeX className="h-4 w-4 text-rose-300" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-emerald-300" />
                  )}
                  {appSettings.muted ? 'Silenciado' : 'Sonido ON'}
                </button>
                <button
                  type="button"
                  onClick={() => handleShadowsChange(!shadows)}
                  className="flex items-center justify-center rounded-lg border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-100"
                >
                  Sombras: {shadows ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== ESTADO: JUGANDO ===== */}
      {mode === 'playing' && (
        <>
          {/* Contador mínimo de bajas / bots + sala LAN/P2P activa */}
          <div className="pointer-events-none fixed left-3 top-[58px] z-10 flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/78 px-2 py-1 text-[10px] text-slate-200">
            <span className="flex items-center gap-1 font-mono-tabular font-bold text-amber-300">
              <Skull className="h-3 w-3" />
              {hud.kills}
            </span>
            <span className="text-white/20">·</span>
            <span className="font-mono-tabular text-slate-300">{hud.botCount} bots</span>
            {currentRoomCode && (
              <>
                <span className="text-white/20">·</span>
                <span className="flex items-center gap-1 font-mono-tabular font-bold text-sky-300">
                  <Radio className="h-3 w-3" />
                  {currentRoomCode}
                  {roomPlayerCount > 0 ? ` (${roomPlayerCount})` : ''}
                </span>
              </>
            )}
          </div>

          {/* Mira minimalista siempre centrada + hitmarker diferenciado */}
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
              {hud.grappleEnabled && hud.grappleInRange && !hud.grappleActive && (
                <span
                  className={`pointer-events-none absolute -inset-2 rounded-full border ${
                    hud.grappleIsLedge ? 'border-cyan-300/85' : 'border-sky-300/60'
                  }`}
                />
              )}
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

          <TuningPanel
            hud={hud}
            tuning={tuning}
            shadows={shadows}
            onTuningChange={handleTuningChange}
            onShadowsChange={handleShadowsChange}
            onTestHit={() => engineRef.current?.triggerHitTest()}
            onResetPos={() => engineRef.current?.resetPosition()}
          />
        </>
      )}

      {/* HUD táctil 100% móvil: SOLO visible durante 'playing' */}
      <TouchControls
        visible={mode === 'playing'}
        layout={hudLayout}
        adsActive={hud.adsActive}
        reloading={hud.reloading}
        reloadRatio={hud.reloadRatio}
        slideCooldownRatio={hud.slideCooldownRatio}
        weaponId={hud.weaponId}
        ammo={hud.ammo}
        magSize={hud.magSize}
        onTouchChange={(p) => engineRef.current?.setTouchInput(p)}
        onLook={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
        onToggleAds={() => engineRef.current?.toggleAds()}
        onSlide={() => engineRef.current?.triggerSlide()}
        onJump={() => engineRef.current?.triggerJump()}
        onReload={() => engineRef.current?.triggerReload()}
        onSelectWeapon={handleSelectWeapon}
        onTogglePause={() => changeMode('paused')}
        grappleEnabled={hud.grappleEnabled}
        grappleActive={hud.grappleActive}
        grappleInRange={hud.grappleInRange}
        grappleCooldownRatio={hud.grappleCooldownRatio}
        grappleCooldownLeft={hud.grappleCooldownLeft}
        grappleIsLedge={hud.grappleIsLedge}
        onGrapple={() => engineRef.current?.triggerGrapple()}
      />

      {/* ===== ESTADO: PAUSA ===== */}
      <PauseMenuModal
        open={mode === 'paused' && !showLanModal}
        hud={hud}
        muted={appSettings.muted}
        lookSensitivity={appSettings.lookSensitivity}
        roomCode={currentRoomCode}
        connStatus={connStatus}
        p2pStatus={p2pStatus}
        onResume={() => changeMode('playing')}
        onReturnToMenu={handleReturnToMenu}
        onOpenLan={() => {
          setLanError(null);
          setShowLanModal(true);
        }}
        onOpenHudEditor={() => handleOpenHudEditor('paused')}
        onSensitivityChange={handleSensitivityChange}
        onAddBot={() => engineRef.current?.addBot()}
        onRemoveBot={() => engineRef.current?.removeBot()}
        onSetBehavior={(b) => engineRef.current?.setBotBehavior(b)}
        onResetBots={() => engineRef.current?.resetBots()}
        onHealBots={() => engineRef.current?.healBots()}
        onToggleHitboxes={(show) => engineRef.current?.setShowBotHitboxes(show)}
        onToggleMute={handleToggleMute}
        onResetPos={() => engineRef.current?.resetPosition()}
        mapId={appSettings.mapId}
        grappleEnabled={appSettings.grappleEnabled}
        grappleCooldown={appSettings.grappleCooldown}
        onSelectMap={handleSelectMap}
        onToggleGrapple={handleToggleGrapple}
        onGrappleCooldownChange={handleGrappleCooldownChange}
      />

      {/* Modal Multijugador LAN / P2P (compartido entre Menú Principal y Pausa) */}
      {showLanModal && (mode === 'menu' || mode === 'paused') && (
        <RoomLobbyModal
          rooms={rooms}
          currentRoomCode={currentRoomCode}
          errorMessage={lanError}
          serverUrl={serverUrl}
          connStatus={connStatus}
          p2pStatus={p2pStatus}
          onServerUrlSave={handleServerUrlSave}
          onRefresh={handleRefreshRooms}
          onCreate={handleCreateRoom}
          onJoin={handleJoinRoom}
          onClose={() => setShowLanModal(false)}
          mapId={appSettings.mapId}
          onSelectMap={handleSelectMap}
        />
      )}

      {/* ===== ESTADO: EDITOR DE HUD ===== */}
      <HudLayoutEditor
        open={mode === 'hud_editor'}
        initialLayout={hudLayout}
        onSave={handleSaveHudLayout}
        onCancel={handleCancelHudEditor}
      />
    </div>
  );
}
