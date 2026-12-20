/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_VEHICLE_CONFIG,
  type GameModeId,
  type KillFeedEntry,
  type PlayerNetState,
  type RoomSummary,
  type ServerMessage,
  type VehicleConfig,
} from './shared/protocol';
import { GameEngine, type DebugSettings, type HudSnapshot } from './game/engine/GameEngine';
import { NetworkClient, getSavedServerUrl } from './game/network/NetworkClient';
import { TitleScreen } from './components/TitleScreen';
import { RoomLobbyModal } from './components/RoomLobbyModal';
import { GarageModal } from './components/GarageModal';
import { GameHUD } from './components/GameHUD';
import { TouchControls } from './components/TouchControls';

const STORAGE_VEHICLE_KEY = 'torque_bay_vehicle_v1';
const STORAGE_NAME_KEY = 'torque_bay_name_v1';

function loadSavedVehicle(): VehicleConfig {
  try {
    const raw = localStorage.getItem(STORAGE_VEHICLE_KEY);
    if (!raw) return { ...DEFAULT_VEHICLE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<VehicleConfig>;
    return { ...DEFAULT_VEHICLE_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_VEHICLE_CONFIG };
  }
}

function loadSavedName(): string {
  try {
    return localStorage.getItem(STORAGE_NAME_KEY) || `Piloto${Math.floor(10 + Math.random() * 89)}`;
  } catch {
    return 'Piloto';
  }
}

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  hp: 120,
  maxHp: 120,
  nitro: 100,
  alive: true,
  respawnTimer: 0,
  weaponCdRatio: 0,
  mineCdRatio: 0,
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  hitmarker: 0,
  kills: 0,
  deaths: 0,
  score: 0,
  radar: [],
  boostActive: false,
  // [PvP Móvil] Inicia SIEMPRE a pie con arma cargada
  onFoot: true,
  stance: 'stand',
  adsActive: false,
  slideCooldownRatio: 0,
  ammo: 24,
  magSize: 24,
  reloading: false,
  reloadRatio: 1,
  botHp: 100,
  botAlive: true,
};

type ScreenState = 'title' | 'playing' | 'garage' | 'paused';

export default function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const netRef = useRef<NetworkClient | null>(null);

  const [screen, setScreen] = useState<ScreenState>('title');
  const [returnScreen, setReturnScreen] = useState<'title' | 'playing'>('title');
  const [showRooms, setShowRooms] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);

  const [playerName, setPlayerName] = useState<string>(loadSavedName);
  const [vehicle, setVehicle] = useState<VehicleConfig>(loadSavedVehicle);
  const [serverUrl, setServerUrl] = useState<string>(getSavedServerUrl);
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [pingMs, setPingMs] = useState(0);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [currentRoom, setCurrentRoom] = useState<RoomSummary | null>(null);
  const [players, setPlayers] = useState<PlayerNetState[]>([]);
  const [killFeed, setKillFeed] = useState<KillFeedEntry[]>([]);
  const [localPlayerId, setLocalPlayerId] = useState('');
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [contextLost, setContextLost] = useState(false);
  // [PvP Móvil] Mostrar controles táctiles en móvil, APK horizontal o ventana estrecha
  const [isTouchMode, setIsTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches ||
      window.innerWidth <= 920
    );
  });
  const [debugSettings, setDebugSettings] = useState<DebugSettings>({
    dprScale: 1.0,
    shadowsEnabled: true,
    fogDistance: 245,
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

  // Refs for latest profile inside socket callbacks without re-initializing WebGL
  const playerNameRef = useRef(playerName);
  const vehicleRef = useRef(vehicle);
  playerNameRef.current = playerName;
  vehicleRef.current = vehicle;

  // Mount isolated Three.js engine & WebSocket client once
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new GameEngine(
      host,
      vehicleRef.current,
      (snap) => setHud(snap),
      () => setContextLost(true)
    );
    engineRef.current = engine;
    setDebugSettings(engine.getDebugSettings());

    const net = new NetworkClient(
      (msg: ServerMessage) => {
        engine.handleServerMessage(msg);

        if (msg.type === 'welcome') {
          setLocalPlayerId(msg.playerId);
          setRooms(msg.rooms);
        } else if (msg.type === 'room_list') {
          setRooms(msg.rooms);
        } else if (msg.type === 'room_error') {
          setRoomError(msg.message);
        } else if (msg.type === 'joined_room') {
          setRoomError(null);
          setCurrentRoom(msg.room);
          setPlayers(msg.players);
          setKillFeed(msg.killFeed);
          setShowRooms(false);
          setScreen('playing');
          engine.setLocalProfile(playerNameRef.current, vehicleRef.current);
          engine.setViewMode('playing');
        } else if (msg.type === 'state_snapshot') {
          setPlayers(msg.players);
        } else if (msg.type === 'kill_feed') {
          setKillFeed((prev) => [msg.entry, ...prev].slice(0, 6));
        }
      },
      (status, ping) => {
        setConnStatus(status);
        setPingMs(ping);
      }
    );
    netRef.current = net;
    engine.attachNetwork(net);

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowRooms(false);
        setScreen((cur) => {
          if (cur === 'playing') {
            engine.setViewMode('title');
            return 'paused';
          }
          if (cur === 'paused') {
            engine.setViewMode('playing');
            return 'playing';
          }
          return cur;
        });
      }
    };
    window.addEventListener('keydown', onEsc);

    return () => {
      window.removeEventListener('keydown', onEsc);
      net.dispose();
      engine.dispose();
      netRef.current = null;
      engineRef.current = null;
    };
  }, []);

  const handleNameChange = useCallback((next: string) => {
    setPlayerName(next);
    try {
      localStorage.setItem(STORAGE_NAME_KEY, next);
    } catch {
      // ignore
    }
    engineRef.current?.setLocalProfile(next, vehicleRef.current);
  }, []);

  const handleVehicleChange = useCallback((next: VehicleConfig) => {
    setVehicle(next);
    try {
      localStorage.setItem(STORAGE_VEHICLE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    engineRef.current?.setLocalProfile(playerNameRef.current, next);
  }, []);

  const handleQuickPlay = useCallback(() => {
    const net = netRef.current;
    engineRef.current?.sound.unlock();
    if (net && connStatus === 'connected') {
      const targetCode = rooms[0]?.code || 'SOL01';
      net.send({
        type: 'join_room',
        code: targetCode,
        playerName: playerNameRef.current,
        vehicle: vehicleRef.current,
      });
      return;
    }
    // Modo local inmediato (APK / sin servidor LAN): entra directo al 1v1 contra VEX [BOT]
    setRoomError(null);
    setCurrentRoom(null);
    setPlayers([]);
    setKillFeed([]);
    setShowRooms(false);
    setScreen('playing');
    engineRef.current?.setLocalProfile(playerNameRef.current, vehicleRef.current);
    engineRef.current?.setViewMode('playing');
    engineRef.current?.triggerRespawn();
  }, [rooms, connStatus]);

  const handleCreateRoom = useCallback((name: string, mode: GameModeId, maxPlayers: number) => {
    engineRef.current?.sound.unlock();
    netRef.current?.send({
      type: 'create_room',
      name,
      mode,
      maxPlayers,
      playerName: playerNameRef.current,
      vehicle: vehicleRef.current,
    });
  }, []);

  const handleJoinRoom = useCallback((code: string) => {
    engineRef.current?.sound.unlock();
    netRef.current?.send({
      type: 'join_room',
      code,
      playerName: playerNameRef.current,
      vehicle: vehicleRef.current,
    });
  }, []);

  const handleLeaveRoom = useCallback(() => {
    netRef.current?.send({ type: 'leave_room' });
    setCurrentRoom(null);
    setPlayers([]);
    setKillFeed([]);
    setScreen('title');
    engineRef.current?.setViewMode('title');
  }, []);

  const handleOpenGarage = useCallback(() => {
    setReturnScreen(currentRoom ? 'playing' : 'title');
    setScreen('garage');
    engineRef.current?.setViewMode('garage');
  }, [currentRoom]);

  const handleCloseGarage = useCallback(() => {
    const target = returnScreen === 'playing' && currentRoom ? 'playing' : 'title';
    setScreen(target);
    engineRef.current?.setViewMode(target);
  }, [returnScreen, currentRoom]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.sound.setMuted(next);
      return next;
    });
  }, []);

  const handleDebugChange = useCallback((partial: Partial<DebugSettings>) => {
    setDebugSettings((prev) => ({ ...prev, ...partial }));
    engineRef.current?.setDebugSettings(partial);
  }, []);

  const handleServerUrlSave = useCallback((url: string) => {
    setServerUrl(url);
    setRoomError(null);
    netRef.current?.setServerUrl(url);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e1522]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasHostRef} className="fixed inset-0 h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1220] p-6 text-center">
          <div className="max-w-sm space-y-3 rounded-xl border border-white/15 bg-[#121d33] p-6">
            <h2 className="font-display text-lg font-bold text-white">Contexto WebGL perdido</h2>
            <p className="text-xs text-slate-300">
              Tu GPU reinició el renderizador. Recarga la página para volver a la arena.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-[#ff6a1a] px-4 py-2 text-xs font-bold text-white"
            >
              Recargar
            </button>
          </div>
        </div>
      )}

      {/* Title Screen */}
      {screen === 'title' && (
        <TitleScreen
          playerName={playerName}
          onNameChange={handleNameChange}
          vehicle={vehicle}
          connStatus={connStatus}
          roomCount={rooms.length}
          muted={muted}
          onToggleMute={handleToggleMute}
          onQuickPlay={handleQuickPlay}
          onOpenRooms={() => {
            setRoomError(null);
            netRef.current?.send({ type: 'list_rooms' });
            setShowRooms(true);
          }}
          onOpenGarage={handleOpenGarage}
        />
      )}

      {/* Live 3D Garage */}
      {screen === 'garage' && (
        <GarageModal
          config={vehicle}
          onChange={handleVehicleChange}
          onClose={handleCloseGarage}
        />
      )}

      {/* Playing HUD */}
      {screen === 'playing' && (
        <>
          <GameHUD
            hud={hud}
            isTouchMode={isTouchMode}
            room={currentRoom}
            players={players}
            localPlayerId={localPlayerId}
            pingMs={pingMs}
            killFeed={killFeed}
            muted={muted}
            debugSettings={debugSettings}
            onDebugChange={handleDebugChange}
            onToggleMute={handleToggleMute}
            onOpenRooms={() => {
              setRoomError(null);
              netRef.current?.send({ type: 'list_rooms' });
              setShowRooms(true);
            }}
            onLeaveRoom={handleLeaveRoom}
            onRespawn={() => engineRef.current?.triggerRespawn()}
            onOpenPause={() => {
              engineRef.current?.setViewMode('title');
              setScreen('paused');
            }}
            onToggleOnFoot={() => engineRef.current?.toggleOnFoot()}
          />
          {/* [PvP Móvil] Joystick analógico 360° + giro libre derecho + botones separados */}
          <TouchControls
            visible={isTouchMode}
            adsActive={hud.adsActive}
            slideCooldownRatio={hud.slideCooldownRatio}
            ammo={hud.ammo}
            magSize={hud.magSize}
            reloading={hud.reloading}
            onTouchChange={(partial) => engineRef.current?.setTouchInput(partial)}
            onLook={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
            onToggleAds={() => engineRef.current?.toggleAds()}
            onSlide={() => engineRef.current?.triggerSlide()}
            onJump={() => engineRef.current?.triggerJump()}
            onReload={() => engineRef.current?.triggerReload()}
          />
        </>
      )}

      {/* Pause Modal */}
      {screen === 'paused' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#060b14]/65 p-4">
          <div className="w-full max-w-xs space-y-4 rounded-xl border border-white/15 bg-[#0e1728] p-6 text-center shadow-2xl">
            <h2 className="font-display text-2xl font-bold tracking-wide text-white">Pausa</h2>
            <div className="text-xs text-slate-400">
              {currentRoom?.name} · {currentRoom?.code}
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setScreen('playing');
                  engineRef.current?.setViewMode('playing');
                }}
                className="w-full rounded-lg bg-[#ff6a1a] py-2.5 text-sm font-bold text-white transition hover:bg-[#ff7d38]"
              >
                Reanudar
              </button>
              <button
                type="button"
                onClick={handleOpenGarage}
                className="w-full rounded-lg border border-white/15 bg-white/5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                Garaje
              </button>
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="w-full rounded-lg border border-white/15 bg-transparent py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-red-600/20 hover:text-red-200"
              >
                Salir de la Sala
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LAN Room Lobby Modal */}
      {showRooms && (
        <RoomLobbyModal
          rooms={rooms}
          currentRoomCode={currentRoom?.code ?? null}
          errorMessage={roomError}
          serverUrl={serverUrl}
          connStatus={connStatus}
          onServerUrlSave={handleServerUrlSave}
          onRefresh={() => netRef.current?.send({ type: 'list_rooms' })}
          onCreate={handleCreateRoom}
          onJoin={handleJoinRoom}
          onClose={() => setShowRooms(false)}
        />
      )}
    </div>
  );
}
