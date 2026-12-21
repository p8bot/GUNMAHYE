/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shield } from 'lucide-react';
import {
  DEFAULT_VEHICLE_CONFIG,
  type CharacterId,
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
      characterId: appSettings.characterId,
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
      appSettings.characterId,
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
    if (initial.characterId && initial.characterId !== 'ninja') {
      void engine.setCharacterId(initial.characterId).catch(() => {});
    }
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
   
