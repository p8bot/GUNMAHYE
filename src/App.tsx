/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Shield, Volume2, VolumeX, X } from 'lucide-react';
import {
  DEFAULT_VEHICLE_CONFIG,
  type ClientMessage,
  type GameModeId,
  type PlayerNetState,
  type RoomSummary,
  type ServerMessage,
  type VehicleConfig,
} from './shared/protocol';
import type { AnimRigColors } from './game/core/animRig';
import { AssetTransferManager, type AssetProgressEvent } from './game/core/assetTransfer';
import { MAX_PRACTICE_BOTS, type BotBehavior } from './game/core/botSystem';
import { parseChibiGltfBuffer, parseChibiGltfFile } from './game/core/chibiGltfLoader';
import { parseGlbMapBuffer } from './game/world/glbMapLoader';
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
  type AdsMode,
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
  sniperScoped: false,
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
  hp: 100,
  maxHp: 100,
  alive: true,
  respawnTimer: 0,
  spawnProtected: false,
  damageDirAngle: 0,
  damageDirFlash: 0,
  customMapName: null,
  playerX: 0,
  playerY: 0,
  playerZ: 0,
  playerYaw: Math.PI,
  radarEnemies: [],
};

interface KillFeedEntry {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  expiresAt: number;
}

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

  // Toast de descarga de skins / mapas LAN/P2P + killfeed discreto
  const assetMgrRef = useRef<AssetTransferManager | null>(null);
  const [assetToast, setAssetToast] = useState<AssetProgressEvent | null>(null);
  const [killFeed, setKillFeed] = useState<KillFeedEntry[]>([]);
  const killIdRef = useRef(0);
  const toastHideTimerRef = useRef<number>(0);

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
      auraColor: appSettings.auraColor,
      grappleColor: appSettings.grappleColor,
    }),
    [appSettings.ninjaColors, appSettings.auraColor, appSettings.grappleColor]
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
    engine.setAuraColor(initial.auraColor);
    engine.setGrappleColor(initial.grappleColor);
    engine.selectWeapon(initial.defaultWeapon);
    engine.setMap(initial.mapId);
    engine.setGrappleConfig({
      enabled: initial.grappleEnabled,
      cooldown: initial.grappleCooldown,
    });
    engine.setOnPvpHit((ev) => {
      const msg: ClientMessage = {
        type: 'pvp_hit',
        targetId: ev.targetId,
        damage: ev.damage,
        headshot: ev.headshot,
        weaponId: ev.weaponId,
        ix: ev.ix,
        iy: ev.iy,
        iz: ev.iz,
        fromX: ev.fromX,
        fromY: ev.fromY,
        fromZ: ev.fromZ,
      };
      if (activeNetKindRef.current === 'lan') {
        netRef.current?.send(msg);
      } else if (activeNetKindRef.current === 'p2p') {
        p2pRef.current?.send(msg);
      }
    });

    return () => {
      engine.setOnPvpHit(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Gestor offline de transferencia por fragmentos (skins `.glb` / mapas `.glb` en LAN/P2P)
  useEffect(() => {
    const sendActiveNet = (msg: ClientMessage) => {
      if (activeNetKindRef.current === 'lan') netRef.current?.send(msg);
      else if (activeNetKindRef.current === 'p2p') p2pRef.current?.send(msg);
    };
    const mgr = new AssetTransferManager(
      sendActiveNet,
      (ev) => {
        setAssetToast(ev);
        if (toastHideTimerRef.current) {
          window.clearTimeout(toastHideTimerRef.current);
          toastHideTimerRef.current = 0;
        }
        if (ev.done) {
          toastHideTimerRef.current = window.setTimeout(() => {
            setAssetToast((prev) => (prev?.assetId === ev.assetId ? null : prev));
          }, 1500);
        }
      },
      (kind, assetId, ownerId, name, buf) => {
        if (kind === 'skin') {
          void parseChibiGltfBuffer(buf, name, undefined, assetId)
            .then((loaded) => {
              engineRef.current?.setRemoteCustomSkin(ownerId, loaded);
            })
            .catch(() => {
              // Fallback silencioso al Chibi Ninja integrado si el archivo remoto falla
            });
        } else if (kind === 'map') {
          void parseGlbMapBuffer(buf, name, assetId)
            .then((loadedMap) => {
              engineRef.current?.setCustomGlbMap(loadedMap);
            })
            .catch(() => {
              // Fallback silencioso al mapa integrado
            });
        }
      }
    );
    assetMgrRef.current = mgr;
    return () => {
      if (toastHideTimerRef.current) window.clearTimeout(toastHideTimerRef.current);
      mgr.dispose();
      assetMgrRef.current = null;
    };
  }, []);

  // Limpiar entradas expiradas del killfeed
  useEffect(() => {
    const t = window.setInterval(() => {
      const now = Date.now();
      setKillFeed((prev) => {
        const next = prev.filter((k) => k.expiresAt > now);
        return next.length === prev.length ? prev : next;
      });
    }, 1000);
    return () => window.clearInterval(t);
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
        // Compartir nuestra skin/mapa .glb local con la sala automáticamente
        window.setTimeout(() => assetMgrRef.current?.reannounceAll(), 450);
      } else if (msg.type === 'state_snapshot') {
        if (activeNetKindRef.current !== source) return;
        remotePlayersRef.current = msg.players;
        setRoomPlayerCount(msg.players.length);
        engineRef.current?.syncRemotePlayers(msg.players, localId);
        const me = msg.players.find((p) => p.id === localId);
        if (me) {
          engineRef.current?.syncSelfFromServer(me.hp, me.maxHp, me.alive, me.spawnProtected);
        }
      } else if (msg.type === 'player_disconnecting') {
        if (activeNetKindRef.current !== source) return;
        engineRef.current?.markRemoteDisconnecting(msg.playerId, true);
      } else if (msg.type === 'player_left') {
        if (activeNetKindRef.current !== source) return;
        const leftPlayer = remotePlayersRef.current.find((p) => p.id === msg.playerId);
        const next = remotePlayersRef.current.filter((p) => p.id !== msg.playerId);
        remotePlayersRef.current = next;
        setRoomPlayerCount(next.length);
        engineRef.current?.removeRemotePlayerWithFx(msg.playerId, true);
        if (leftPlayer) {
          const id = ++killIdRef.current;
          setKillFeed((prev) => [
            ...prev.slice(-3),
            {
              id,
              killer: msg.reason === 'timeout' ? 'Desconexión' : 'Sala',
              victim: leftPlayer.name,
              weapon: msg.reason === 'timeout' ? '5s timeout' : 'salió',
              expiresAt: Date.now() + 4500,
            },
          ]);
        }
      } else if (msg.type === 'player_joined') {
        if (activeNetKindRef.current !== source) return;
        const exists = remotePlayersRef.current.some((p) => p.id === msg.player.id);
        const next = exists ? remotePlayersRef.current : [...remotePlayersRef.current, msg.player];
        remotePlayersRef.current = next;
        setRoomPlayerCount(next.length);
        engineRef.current?.syncRemotePlayers(next, localId);
        window.setTimeout(() => assetMgrRef.current?.reannounceAll(), 350);
      } else if (msg.type === 'damage_event') {
        if (activeNetKindRef.current !== source) return;
        if (msg.targetId === localId) {
          engineRef.current?.applyRemoteDamage(msg.amount, msg.fromX, msg.fromY, msg.fromZ, msg.killed);
        }
      } else if (msg.type === 'kill_feed') {
        if (activeNetKindRef.current !== source) return;
        const id = ++killIdRef.current;
        setKillFeed((prev) => [
          ...prev.slice(-3),
          {
            id,
            killer: msg.entry.killerName,
            victim: msg.entry.victimName,
            weapon: msg.entry.cause,
            expiresAt: Date.now() + 6000,
          },
        ]);
      } else if (msg.type === 'asset_announce' || msg.type === 'asset_request' || msg.type === 'asset_chunk') {
        if (activeNetKindRef.current !== source) return;
        void assetMgrRef.current?.handleServerMessage(msg);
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
        grappleAx: snap.grappleAx,
        grappleAy: snap.grappleAy,
        grappleAz: snap.grappleAz,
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

  const sendProfileUpdate = useCallback((next: AppSettings) => {
    if (!roomCodeRef.current) return;
    const msg: ClientMessage = {
      type: 'update_profile',
      playerName: next.playerName.trim() || 'Ninja',
      vehicle: {
        ...DEFAULT_VEHICLE_CONFIG,
        ninjaSuitColor: next.ninjaColors.suit,
        ninjaBeltColor: next.ninjaColors.belt,
        ninjaSkinColor: next.ninjaColors.skin,
        ninjaBladeColor: next.ninjaColors.blade,
        ninjaHairColor: next.ninjaColors.hair,
        ninjaMaskColor: next.ninjaColors.mask,
        ninjaEyeColor: next.ninjaColors.eye,
        auraColor: next.auraColor,
        grappleColor: next.grappleColor,
      },
    };
    if (activeNetKindRef.current === 'lan') {
      netRef.current?.send(msg);
    } else if (activeNetKindRef.current === 'p2p') {
      p2pRef.current?.send(msg);
    }
  }, []);

  const handleColorsChange = useCallback(
    (partial: Partial<AnimRigColors>) => {
      persistSettings((prev) => {
        const nextColors = { ...prev.ninjaColors, ...partial };
        engineRef.current?.setRigColors(nextColors);
        const next = { ...prev, ninjaColors: nextColors };
        sendProfileUpdate(next);
        return next;
      });
    },
    [persistSettings, sendProfileUpdate]
  );

  const handleAuraColorChange = useCallback(
    (hex: string) => {
      engineRef.current?.setAuraColor(hex);
      persistSettings((prev) => {
        const next = { ...prev, auraColor: hex };
        sendProfileUpdate(next);
        return next;
      });
    },
    [persistSettings, sendProfileUpdate]
  );

  const handleGrappleColorChange = useCallback(
    (hex: string) => {
      engineRef.current?.setGrappleColor(hex);
      persistSettings((prev) => {
        const next = { ...prev, grappleColor: hex };
        sendProfileUpdate(next);
        return next;
      });
    },
    [persistSettings, sendProfileUpdate]
  );

  const handleAdsModeChange = useCallback(
    (adsMode: AdsMode) => {
      engineRef.current?.clearAdsToggle();
      persistSettings((prev) => ({ ...prev, adsMode }));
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

  const handleImportGlbMap = useCallback(async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const loadedMap = await parseGlbMapBuffer(buf, file.name);
      engineRef.current?.setCustomGlbMap(loadedMap);
      if (activeNetKindRef.current !== 'none') {
        void assetMgrRef.current?.registerAndAnnounce('map', loadedMap.id, loadedMap.name, buf);
      }
    } catch (err) {
      setLanError(err instanceof Error ? err.message : 'No se pudo cargar el mapa .glb');
    }
  }, []);

  const handleClearGlbMap = useCallback(() => {
    engineRef.current?.setCustomGlbMap(null);
  }, []);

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
          auraColor={appSettings.auraColor}
          grappleColor={appSettings.grappleColor}
          weaponId={hud.weaponId}
          customModelName={customModelName}
          modelError={modelError}
          loadingModel={loadingModel}
          onColorsChange={handleColorsChange}
          onAuraColorChange={handleAuraColorChange}
          onGrappleColorChange={handleGrappleColorChange}
          onImportModel={async (file) => {
            setModelError(null);
            setLoadingModel(true);
            try {
              const loaded = await parseChibiGltfFile(file, appSettings.ninjaColors);
              engineRef.current?.setCustomGltf(loaded);
              setCustomModelName(file.name);
              void assetMgrRef.current?.registerAndAnnounce('skin', loaded.id, file.name, loaded.rawBuffer);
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

              {/* Modo de apuntado (ADS) */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Modo de apuntado (ADS)</span>
                  <span className="text-[10px] font-bold text-sky-300">
                    {appSettings.adsMode === 'toggle' ? 'Tocar' : 'Mantener'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAdsModeChange('toggle')}
                    className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                      appSettings.adsMode === 'toggle'
                        ? 'border-sky-300/80 bg-sky-500/25 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300'
                    }`}
                  >
                    Tocar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdsModeChange('hold')}
                    className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                      appSettings.adsMode === 'hold'
                        ? 'border-sky-300/80 bg-sky-500/25 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300'
                    }`}
                  >
                    Mantener
                  </button>
                </div>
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
          {/* Barra de vida propia + escudo de aparición (Kills y FPS ahora son movibles desde el Editor de HUD) */}
          <div className="pointer-events-none fixed left-3 top-[58px] z-10 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0c1524]/82 px-2 py-1">
              <div className="h-2 w-24 overflow-hidden rounded-full bg-white/15">
                <div
                  className={`h-full transition-all duration-100 ${
                    hud.spawnProtected
                      ? 'bg-sky-400'
                      : hud.hp > 55
                        ? 'bg-emerald-400'
                        : hud.hp > 28
                          ? 'bg-amber-400'
                          : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100))}%` }}
                />
              </div>
              <span className="font-mono-tabular text-[10px] font-bold text-white">{hud.hp}</span>
              {hud.spawnProtected && (
                <Shield className="h-3 w-3 text-sky-300" />
              )}
            </div>
          </div>

          {/* Killfeed discreto en esquina superior derecha */}
          {killFeed.length > 0 && (
            <div className="pointer-events-none fixed right-3 top-[60px] z-10 flex flex-col items-end gap-1">
              {killFeed.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-1 rounded-md border border-white/10 bg-[#0c1524]/82 px-2 py-0.5 text-[10px] font-semibold text-slate-100"
                >
                  <span className="text-amber-300">{entry.killer}</span>
                  <span className="text-slate-400">[{entry.weapon}]</span>
                  <span className="text-rose-300">{entry.victim}</span>
                </div>
              ))}
            </div>
          )}

          {/* Indicador direccional de daño recibido */}
          {hud.damageDirFlash > 0.04 && (
            <div
              className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center"
              style={{ opacity: Math.min(1, hud.damageDirFlash) }}
            >
              <div
                className="relative h-36 w-36"
                style={{ transform: `rotate(${(hud.damageDirAngle * 180) / Math.PI}deg)` }}
              >
                <div className="mx-auto h-2 w-12 rounded-full bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.9)]" />
              </div>
            </div>
          )}

          {/* Overlay discreto al ser eliminado / reapareciendo */}
          {!hud.alive && (
            <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center bg-[#190509]/45">
              <div className="rounded-2xl border border-rose-400/40 bg-[#0c1524]/92 px-6 py-4 text-center shadow-2xl">
                <div className="text-sm font-bold tracking-wider text-rose-300 uppercase">Eliminado</div>
                <div className="mt-1 font-mono-tabular text-2xl font-black text-white">
                  {hud.respawnTimer.toFixed(1)}s
                </div>
              </div>
            </div>
          )}

          {/* Mira telescópica de Sniper (solo tras terminar de levantar la DL Q33-Zealot en 1P) */}
          {hud.sniperScoped ? (
            <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
              {/* Viñeta circular oscura de la mira óptica */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 50% 50%, transparent 0%, transparent 29vh, rgba(5, 10, 18, 0.88) 33vh, rgba(2, 5, 10, 0.98) 46vh)',
                }}
              />
              {/* Aro óptico exterior */}
              <div className="absolute left-1/2 top-1/2 h-[60vh] w-[60vh] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-200/35 shadow-[inset_0_0_24px_rgba(56,189,248,0.18)]" />
              {/* Líneas de retícula con marcas mil-dot */}
              <svg
                viewBox="0 0 200 200"
                className="absolute left-1/2 top-1/2 h-[60vh] w-[60vh] -translate-x-1/2 -translate-y-1/2 text-sky-200/85"
              >
                <line x1="0" y1="100" x2="90" y2="100" stroke="currentColor" strokeWidth="0.6" />
                <line x1="110" y1="100" x2="200" y2="100" stroke="currentColor" strokeWidth="0.6" />
                <line x1="100" y1="0" x2="100" y2="90" stroke="currentColor" strokeWidth="0.6" />
                <line x1="100" y1="110" x2="100" y2="200" stroke="currentColor" strokeWidth="0.6" />
                <line x1="0" y1="100" x2="48" y2="100" stroke="#0c1524" strokeWidth="2.2" />
                <line x1="152" y1="100" x2="200" y2="100" stroke="#0c1524" strokeWidth="2.2" />
                <line x1="100" y1="152" x2="100" y2="200" stroke="#0c1524" strokeWidth="2.2" />
                {/* Mil-dots */}
                <circle cx="80" cy="100" r="0.8" fill="currentColor" />
                <circle cx="70" cy="100" r="0.8" fill="currentColor" />
                <circle cx="120" cy="100" r="0.8" fill="currentColor" />
                <circle cx="130" cy="100" r="0.8" fill="currentColor" />
                <circle cx="100" cy="120" r="0.8" fill="currentColor" />
                <circle cx="100" cy="130" r="0.8" fill="currentColor" />
                <circle cx="100" cy="140" r="0.8" fill="currentColor" />
                {/* Punto central */}
                <circle cx="100" cy="100" r="1.1" fill="#38bdf8" />
              </svg>
              {hud.hitmarker > 0 && (
                <div className="fixed inset-0 flex items-center justify-center">
                  <svg viewBox="0 0 24 24" className={`h-8 w-8 ${hitmarkerColor}`}>
                    <path
                      d="M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5"
                      stroke="currentColor"
                      strokeWidth={hud.hitmarkerKind === 'kill' ? '2.8' : '2.3'}
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          ) : (
            /* Mira minimalista siempre centrada + hitmarker diferenciado */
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
          )}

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
        adsMode={appSettings.adsMode}
        adsActive={hud.adsActive}
        reloading={hud.reloading}
        reloadRatio={hud.reloadRatio}
        slideCooldownRatio={hud.slideCooldownRatio}
        weaponId={hud.weaponId}
        ammo={hud.ammo}
        magSize={hud.magSize}
        kills={hud.kills}
        botCount={hud.botCount}
        fps={hud.fps}
        roomCode={currentRoomCode}
        roomPlayerCount={roomPlayerCount}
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
        mapId={hud.mapId}
        playerX={hud.playerX}
        playerY={hud.playerY}
        playerZ={hud.playerZ}
        playerYaw={hud.playerYaw}
        radarEnemies={hud.radarEnemies}
      />

      {/* ===== ESTADO: PAUSA ===== */}
      <PauseMenuModal
        open={mode === 'paused' && !showLanModal}
        hud={hud}
        muted={appSettings.muted}
        lookSensitivity={appSettings.lookSensitivity}
        adsMode={appSettings.adsMode}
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
        onAdsModeChange={handleAdsModeChange}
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
        customMapName={hud.customMapName}
        onImportGlbMap={handleImportGlbMap}
        onClearGlbMap={handleClearGlbMap}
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

      {/* Toast discreto de descarga de skins / mapas LAN/P2P */}
      {assetToast && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 w-[260px] -translate-x-1/2 rounded-xl border border-sky-400/35 bg-[#0c1524]/95 px-3 py-2 shadow-xl">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-100">
            <span className="truncate">
              {assetToast.assetKind === 'skin'
                ? `${assetToast.ownerName} está entrando con su skin`
                : `Descargando mapa: ${assetToast.name}`}
            </span>
            <span className="font-mono-tabular shrink-0 text-sky-300">{assetToast.percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full transition-all duration-100 ${assetToast.done ? 'bg-emerald-400' : 'bg-sky-400'}`}
              style={{ width: `${assetToast.percent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
