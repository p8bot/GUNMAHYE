/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shield } from 'lucide-react';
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
  loadFavoriteServers,
  loadHudLayout,
  saveAppSettings,
  saveFavoriteServers,
  saveHudLayout,
  type AdsMode,
  type AppSettings,
  type FavoriteServer,
  type GraphicsSettings,
  type HudLayout,
} from './game/core/settingsStore';
import { triggerHaptic } from './game/audio/SoundEngine';
import { PLAYER_WEAPONS, type PlayerWeaponId } from './game/core/weaponSystem';
import { MAP_CATALOG, type MapId } from './game/world/mapDefs';
import { getSavedServerUrl, NetworkClient, type NetworkDiagnostic } from './game/network/NetworkClient';
import { P2PClient } from './game/network/P2PClient';
import { HudLayoutEditor } from './components/HudLayoutEditor';
import { MainMenuShell, type MenuSectionId } from './components/MainMenuShell';
import { PauseMenuModal } from './components/PauseMenuModal';
import { RoomLobbyModal } from './components/RoomLobbyModal';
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

const VALID_MAP_IDS: ReadonlySet<string> = new Set(Object.keys(MAP_CATALOG));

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
  const [shadows, setShadows] = useState(() => loadAppSettings().graphics.shadows);

  // Estado explícito de pantalla: SIEMPRE arranca en 'menu'
  const [mode, setMode] = useState<AppScreenMode>('menu');
  const [menuSection, setMenuSection] = useState<MenuSectionId>('play');
  const [editorReturnMode, setEditorReturnMode] = useState<'menu' | 'paused'>('menu');
  const [showLanModal, setShowLanModal] = useState(false);
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [loadingModel, setLoadingModel] = useState(false);

  // Estado de red LAN (WebSocket) y P2P (PeerJS WebRTC) + sincronización de mapa del host
  const [serverUrl, setServerUrl] = useState<string>(() => getSavedServerUrl());
  const [favoriteServers, setFavoriteServers] = useState<FavoriteServer[]>(() => loadFavoriteServers());
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [netDiag, setNetDiag] = useState<NetworkDiagnostic>({
    phase: 'idle',
    message: 'Modo local (sin servidor LAN)',
    targetUrl: '',
    attempt: 0,
    maxAttempts: 5,
    pingMs: 0,
    serverInfo: null,
  });
  const [pingMs, setPingMs] = useState(0);
  const [p2pStatus, setP2pStatus] = useState<'idle' | 'hosting' | 'connected' | 'connecting' | 'error'>('idle');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [currentRoomCode, setCurrentRoomCode] = useState<string | null>(null);
  const [isRoomHost, setIsRoomHost] = useState(false);
  const [roomLockedMapId, setRoomLockedMapId] = useState<MapId | null>(null);
  const [roomLockedCustomMapName, setRoomLockedCustomMapName] = useState<string | null>(null);
  const [mapSyncing, setMapSyncing] = useState(false);
  const [mapSyncTimedOut, setMapSyncTimedOut] = useState(false);
  const [mapSyncPercent, setMapSyncPercent] = useState(0);
  const [lanError, setLanError] = useState<string | null>(null);
  const [roomPlayerCount, setRoomPlayerCount] = useState(0);

  const createdAsHostRef = useRef(false);
  const loadedCustomMapIdRef = useRef<string | null>(null);
  const pendingCustomMapIdRef = useRef<string | null>(null);
  const mapSyncLastProgressRef = useRef<number>(0);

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
      auraIntensity: appSettings.auraIntensity,
      auraThickness: appSettings.auraThickness,
      auraOnSlide: appSettings.auraOnSlide,
      auraOnJump: appSettings.auraOnJump,
      grappleColor: appSettings.grappleColor,
    }),
    [
      appSettings.ninjaColors,
      appSettings.auraColor,
      appSettings.auraIntensity,
      appSettings.auraThickness,
      appSettings.auraOnSlide,
      appSettings.auraOnJump,
      appSettings.grappleColor,
    ]
  );

  const persistSettings = useCallback((updater: (prev: AppSettings) => AppSettings) => {
    setAppSettings((prev) => {
      const next = updater(prev);
      saveAppSettings(next);
      return next;
    });
  }, []);

  const handleUiSound = useCallback((kind: 'hover' | 'tap' | 'toggle' | 'confirm' | 'tab' = 'tap') => {
    engineRef.current?.sound.unlock();
    engineRef.current?.sound.playUiTick(kind);
    if (kind !== 'hover') {
      triggerHaptic(kind === 'confirm' ? 10 : 5);
    }
  }, []);

  const changeMode = useCallback((nextMode: AppScreenMode) => {
    setMode(nextMode);
    engineRef.current?.setMode(nextMode);
    if (nextMode === 'playing') {
      setShowLanModal(false);
      engineRef.current?.setAuraPreview(false);
      engineRef.current?.setMenuFocusCharacter(false);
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
    engine.setAuraConfig({
      color: initial.auraColor,
      intensity: initial.auraIntensity,
      thickness: initial.auraThickness,
      onSlide: initial.auraOnSlide,
      onJump: initial.auraOnJump,
    });
    engine.setGrappleColor(initial.grappleColor);
    engine.selectWeapon(initial.defaultWeapon);
    engine.setMap(initial.mapId);
    engine.applyGraphics(initial.graphics);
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
        if (ev.assetKind === 'map' && pendingCustomMapIdRef.current === ev.assetId) {
          mapSyncLastProgressRef.current = Date.now();
          setMapSyncPercent(ev.percent);
          setMapSyncTimedOut(false);
        }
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
              loadedCustomMapIdRef.current = assetId;
              engineRef.current?.setCustomGlbMap(loadedMap);
              if (pendingCustomMapIdRef.current === assetId) {
                pendingCustomMapIdRef.current = null;
                setMapSyncing(false);
                if (roomCodeRef.current) {
                  setMode('playing');
                  engineRef.current?.setMode('playing');
                }
              }
            })
            .catch(() => {
              // Fallback silencioso al mapa integrado si el .glb falla
              if (pendingCustomMapIdRef.current === assetId) {
                pendingCustomMapIdRef.current = null;
                setMapSyncing(false);
              }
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
        const hostFlag = createdAsHostRef.current;
        setIsRoomHost(hostFlag);
        remotePlayersRef.current = msg.players;
        setRoomPlayerCount(msg.players.length);
        engineRef.current?.syncRemotePlayers(msg.players, localId);
        setShowLanModal(false);
        engineRef.current?.setAuraPreview(false);
        engineRef.current?.setMenuFocusCharacter(false);

        const rawMapId = msg.room.mapId;
        const validHostMap: MapId =
          typeof rawMapId === 'string' && VALID_MAP_IDS.has(rawMapId) ? (rawMapId as MapId) : 'rooftops';

        if (!hostFlag) {
          setRoomLockedMapId(validHostMap);
          setRoomLockedCustomMapName(msg.room.customMapName ?? null);
        } else {
          setRoomLockedMapId(null);
          setRoomLockedCustomMapName(null);
        }

        if (msg.room.customMapId && loadedCustomMapIdRef.current !== msg.room.customMapId) {
          // Bloquear spawn hasta recibir y validar el mapa .glb del host
          pendingCustomMapIdRef.current = msg.room.customMapId;
          mapSyncLastProgressRef.current = Date.now();
          setMapSyncPercent(0);
          setMapSyncTimedOut(false);
          setMapSyncing(true);
          setMode('menu');
          engineRef.current?.setMode('menu');
        } else {
          pendingCustomMapIdRef.current = null;
          setMapSyncing(false);
          if (!msg.room.customMapId) {
            engineRef.current?.setCustomGlbMap(null);
            loadedCustomMapIdRef.current = null;
            engineRef.current?.setMap(validHostMap);
          }
          setMode('playing');
          engineRef.current?.setMode('playing');
        }
        // Compartir nuestra skin/mapa .glb local con la sala automáticamente
        window.setTimeout(() => assetMgrRef.current?.reannounceAll(), 450);
      } else if (msg.type === 'room_map_change') {
        if (activeNetKindRef.current !== source) return;
        const validHostMap: MapId =
          typeof msg.mapId === 'string' && VALID_MAP_IDS.has(msg.mapId) ? (msg.mapId as MapId) : 'rooftops';
        setRoomLockedMapId(createdAsHostRef.current ? null : validHostMap);
        setRoomLockedCustomMapName(msg.customMapName ?? null);
        if (msg.customMapId && loadedCustomMapIdRef.current !== msg.customMapId) {
          pendingCustomMapIdRef.current = msg.customMapId;
          setMapSyncing(true);
          engineRef.current?.setMode('menu');
        } else {
          pendingCustomMapIdRef.current = null;
          setMapSyncing(false);
          if (!msg.customMapId) {
            engineRef.current?.setCustomGlbMap(null);
            loadedCustomMapIdRef.current = null;
            engineRef.current?.setMap(validHostMap);
          }
        }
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
      (status, ping) => {
        setConnStatus(status);
        setPingMs(ping);
      },
      serverUrl,
      (diag) => {
        setNetDiag(diag);
      }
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

  // Sincronizar enfoque de cámara + vista previa viva del aura en la pestaña Personalización
  useEffect(() => {
    const previewing = mode === 'menu' && menuSection === 'customize';
    engineRef.current?.setMenuFocusCharacter(previewing);
    engineRef.current?.setAuraPreview(previewing);
  }, [mode, menuSection]);

  // Evitar que el cliente quede colgado para siempre si el host se cae durante mapSyncing
  useEffect(() => {
    if (!mapSyncing) return;
    const timer = window.setInterval(() => {
      if (Date.now() - mapSyncLastProgressRef.current > 14000) {
        setMapSyncTimedOut(true);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [mapSyncing]);

  // Enviar estado local a ~18Hz cuando hay sala activa y estamos jugando (nunca durante mapSyncing)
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
        auraIntensity: next.auraIntensity,
        auraThickness: next.auraThickness,
        auraOnSlide: next.auraOnSlide,
        auraOnJump: next.auraOnJump,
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

  const handleAuraChange = useCallback(
    (patch: { color?: string; intensity?: number; thickness?: number; onSlide?: boolean; onJump?: boolean }) => {
      engineRef.current?.setAuraConfig(patch);
      persistSettings((prev) => {
        const next: AppSettings = {
          ...prev,
          auraColor: patch.color ?? prev.auraColor,
          auraIntensity: patch.intensity ?? prev.auraIntensity,
          auraThickness: patch.thickness ?? prev.auraThickness,
          auraOnSlide: patch.onSlide ?? prev.auraOnSlide,
          auraOnJump: patch.onJump ?? prev.auraOnJump,
        };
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

  const handleGraphicsChange = useCallback(
    (nextGraphics: GraphicsSettings) => {
      setShadows(nextGraphics.shadows);
      engineRef.current?.applyGraphics(nextGraphics);
      persistSettings((prev) => ({ ...prev, graphics: nextGraphics }));
    },
    [persistSettings]
  );

  const handleShadowsChange = useCallback(
    (enabled: boolean) => {
      setShadows(enabled);
      persistSettings((prev) => {
        const nextGraphics: GraphicsSettings = { ...prev.graphics, shadows: enabled, preset: 'custom' };
        engineRef.current?.applyGraphics(nextGraphics);
        return { ...prev, graphics: nextGraphics };
      });
    },
    [persistSettings]
  );

  const handleSelectMap = useCallback(
    (mapId: MapId) => {
      // Si es invitado en una sala, el mapa está bloqueado por el anfitrión
      if (roomCodeRef.current && !isRoomHost) {
        return;
      }
      engineRef.current?.setCustomGlbMap(null);
      loadedCustomMapIdRef.current = null;
      engineRef.current?.setMap(mapId);
      persistSettings((prev) => ({ ...prev, mapId }));
      if (roomCodeRef.current && isRoomHost) {
        const msg: ClientMessage = { type: 'room_set_map', mapId };
        if (activeNetKindRef.current === 'lan') netRef.current?.send(msg);
        else if (activeNetKindRef.current === 'p2p') p2pRef.current?.send(msg);
      }
    },
    [persistSettings, isRoomHost]
  );

  const handleImportGlbMap = useCallback(async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const loadedMap = await parseGlbMapBuffer(buf, file.name);
      loadedCustomMapIdRef.current = loadedMap.id;
      engineRef.current?.setCustomGlbMap(loadedMap);
      if (activeNetKindRef.current !== 'none') {
        void assetMgrRef.current?.registerAndAnnounce('map', loadedMap.id, loadedMap.name, buf);
        if (isRoomHost) {
          const msg: ClientMessage = {
            type: 'room_set_map',
            mapId: appSettings.mapId,
            customMapId: loadedMap.id,
            customMapName: loadedMap.name,
          };
          if (activeNetKindRef.current === 'lan') netRef.current?.send(msg);
          else if (activeNetKindRef.current === 'p2p') p2pRef.current?.send(msg);
        }
      }
    } catch (err) {
      setLanError(err instanceof Error ? err.message : 'No se pudo cargar el mapa .glb');
    }
  }, [appSettings.mapId, isRoomHost]);

  const handleClearGlbMap = useCallback(() => {
    loadedCustomMapIdRef.current = null;
    engineRef.current?.setCustomGlbMap(null);
    if (roomCodeRef.current && isRoomHost) {
      const msg: ClientMessage = { type: 'room_set_map', mapId: appSettings.mapId };
      if (activeNetKindRef.current === 'lan') netRef.current?.send(msg);
      else if (activeNetKindRef.current === 'p2p') p2pRef.current?.send(msg);
    }
  }, [appSettings.mapId, isRoomHost]);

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

  const handleConnectIpPort = useCallback((ip: string, port: string, label?: string) => {
    const addr = `${ip}:${port}`;
    setServerUrl(addr);
    setLanError(null);
    netRef.current?.setServerUrl(addr);
    setFavoriteServers((prev) => {
      const next: FavoriteServer[] = [
        {
          id: addr,
          label: (label || ip).slice(0, 24),
          ip,
          port,
          lastUsed: Date.now(),
        },
        ...prev.filter((item) => item.id !== addr),
      ].slice(0, 8);
      saveFavoriteServers(next);
      return next;
    });
  }, []);

  const handleRetryConnect = useCallback(() => {
    setLanError(null);
    netRef.current?.retryNow();
  }, []);

  const handleDisconnectLan = useCallback(() => {
    setLanError(null);
    netRef.current?.disconnect();
  }, []);

  const handleRemoveFavorite = useCallback((id: string) => {
    setFavoriteServers((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveFavoriteServers(next);
      return next;
    });
  }, []);

  const handleLeaveRoom = useCallback(() => {
    if (activeNetKindRef.current === 'lan') {
      netRef.current?.send({ type: 'leave_room' });
    } else if (activeNetKindRef.current === 'p2p') {
      p2pRef.current?.leave();
    }
    activeNetKindRef.current = 'none';
    createdAsHostRef.current = false;
    pendingCustomMapIdRef.current = null;
    setIsRoomHost(false);
    setRoomLockedMapId(null);
    setRoomLockedCustomMapName(null);
    setMapSyncing(false);
    setMapSyncTimedOut(false);
    setMapSyncPercent(0);
    setCurrentRoomCode(null);
    remotePlayersRef.current = [];
    setRoomPlayerCount(0);
    engineRef.current?.syncRemotePlayers([], '');
  }, []);

  const handleCreateRoom = useCallback(
    (name: string, gameMode: GameModeId, maxPlayers: number) => {
      setLanError(null);
      createdAsHostRef.current = true;
      const playerName = appSettings.playerName.trim() || 'Ninja';
      const customId = loadedCustomMapIdRef.current ?? undefined;
      const customName = hud.customMapName ?? undefined;
      if (connStatusRef.current === 'connected' && netRef.current) {
        netRef.current.send({
          type: 'create_room',
          name,
          mode: gameMode,
          maxPlayers,
          playerName,
          vehicle: currentVehicleConfig,
          mapId: appSettings.mapId,
          customMapId: customId,
          customMapName: customName,
        });
      } else if (p2pRef.current) {
        p2pRef.current.createRoom(
          name,
          gameMode,
          maxPlayers,
          playerName,
          currentVehicleConfig,
          appSettings.mapId,
          customId,
          customName
        );
      }
    },
    [appSettings.playerName, appSettings.mapId, hud.customMapName, currentVehicleConfig]
  );

  const handleJoinRoom = useCallback(
    (code: string) => {
      setLanError(null);
      createdAsHostRef.current = false;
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

  const handleOpenHudEditor = useCallback(
    (from: 'menu' | 'paused') => {
      setEditorReturnMode(from);
      setShowLanModal(false);
      engineRef.current?.setAuraPreview(false);
      engineRef.current?.setMenuFocusCharacter(false);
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
    changeMode('menu');
  }, [changeMode]);

  const hitmarkerColor =
    hud.hitmarkerKind === 'kill'
      ? 'text-rose-400'
      : hud.hitmarkerKind === 'head'
        ? 'text-yellow-300'
        : 'text-[#ff6a1a]';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e1522] touch-none">
      {/* Canvas WebGL limpio a pantalla completa */}
      <div ref={hostRef} className="fixed inset-0 h-full w-full touch-none" />

      {/* ===== ESTADO: MENU PRINCIPAL / LOBBY REDISEÑADO (RAIL / PESTAÑAS ASMR) ===== */}
      {mode === 'menu' && (
        <MainMenuShell
          activeSection={menuSection}
          onSectionChange={setMenuSection}
          appSettings={appSettings}
          weaponId={hud.weaponId}
          botCount={hud.botCount}
          botBehavior={hud.botBehavior}
          connStatus={connStatus}
          netDiag={netDiag}
          pingMs={pingMs}
          p2pStatus={p2pStatus}
          mapSyncing={mapSyncing}
          rooms={rooms}
          currentRoomCode={currentRoomCode}
          isRoomHost={isRoomHost}
          roomLockedMapId={roomLockedMapId}
          roomLockedCustomMapName={roomLockedCustomMapName}
          customMapName={hud.customMapName}
          serverUrl={serverUrl}
          favoriteServers={favoriteServers}
          lanError={lanError}
          customModelName={customModelName}
          modelError={modelError}
          loadingModel={loadingModel}
          onUiSound={handleUiSound}
          onNameChange={handleNameChange}
          onSelectMap={handleSelectMap}
          onQuickPlay={() => {
            if (mapSyncing) return;
            changeMode('playing');
          }}
          onOpenHudEditor={() => handleOpenHudEditor('menu')}
          onToggleMute={handleToggleMute}
          onOrbit={(dx) => engineRef.current?.orbitMenu(dx)}
          onRefreshRooms={handleRefreshRooms}
          onConnectIpPort={handleConnectIpPort}
          onRetryConnect={handleRetryConnect}
          onDisconnectLan={handleDisconnectLan}
          onRemoveFavorite={handleRemoveFavorite}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onColorsChange={handleColorsChange}
          onAuraChange={handleAuraChange}
          onGrappleColorChange={handleGrappleColorChange}
          onSelectWeapon={handleSelectWeapon}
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
          onGraphicsChange={handleGraphicsChange}
          onSensitivityChange={handleSensitivityChange}
          onAdsModeChange={handleAdsModeChange}
          onToggleGrapple={handleToggleGrapple}
          onGrappleCooldownChange={handleGrappleCooldownChange}
          onAddBot={() => engineRef.current?.addBot()}
          onRemoveBot={() => engineRef.current?.removeBot()}
          onSetBehavior={(b) => engineRef.current?.setBotBehavior(b)}
        />
      )}

      {/* Bloqueo de sincronización obligatoria de mapa del anfitrión (evita jugadores flotando en otro mapa) */}
      {mapSyncing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#060b14]/88 p-4">
          <div className="w-full max-w-xs rounded-2xl border border-cyan-400/30 bg-[#0b1322] p-5 text-center shadow-2xl">
            {!mapSyncTimedOut && (
              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-300" />
            )}
            <h3 className="font-display text-sm font-bold text-white">
              {mapSyncTimedOut ? 'Timeout al sincronizar mapa' : 'Sincronizando mapa del host'}
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              {mapSyncTimedOut
                ? 'No se recibieron datos del mapa en 14s. Revisa la conexión ZeroTier o reintenta la descarga.'
                : roomLockedCustomMapName
                  ? `Descargando "${roomLockedCustomMapName}" (${mapSyncPercent}%)...`
                  : 'Verificando geometría y colisiones compartidas...'}
            </p>
            {!mapSyncTimedOut && mapSyncPercent > 0 && (
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-cyan-400 transition-all duration-150"
                  style={{ width: `${mapSyncPercent}%` }}
                />
              </div>
            )}
            <div className="mt-4 flex flex-col gap-2">
              {mapSyncTimedOut && pendingCustomMapIdRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    const id = pendingCustomMapIdRef.current;
                    if (!id) return;
                    mapSyncLastProgressRef.current = Date.now();
                    setMapSyncTimedOut(false);
                    assetMgrRef.current?.requestAssetNow('map', id);
                  }}
                  className="w-full rounded-xl bg-sky-500 py-2 text-xs font-bold text-slate-950 active:scale-95"
                >
                  Reintentar descarga
                </button>
              )}
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="w-full rounded-xl border border-white/15 bg-white/5 py-2 text-xs font-bold text-slate-200 active:scale-95"
              >
                Salir de la sala
              </button>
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
        moveState={hud.state}
        speedMs={hud.speedMs}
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

      {/* Modal Multijugador LAN / P2P desde el menú de pausa */}
      {showLanModal && mode === 'paused' && (
        <RoomLobbyModal
          rooms={rooms}
          currentRoomCode={currentRoomCode}
          errorMessage={lanError}
          serverUrl={serverUrl}
          connStatus={connStatus}
          netDiag={netDiag}
          p2pStatus={p2pStatus}
          onServerUrlSave={handleServerUrlSave}
          onRetryConnect={handleRetryConnect}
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
