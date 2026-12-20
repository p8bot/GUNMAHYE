import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ARENA_HALF_SIZE,
  CHASSIS_CATALOG,
  DEFAULT_VEHICLE_CONFIG,
  WEAPON_CATALOG,
  type DroneNetState,
  type PickupNetState,
  type PlayerNetState,
  type ProjectileNetState,
  type ServerMessage,
  type VehicleConfig,
} from '../../shared/protocol';
import { SoundEngine } from '../audio/SoundEngine';
import { ParticlePool } from '../effects/ParticlePool';
import type { NetworkClient } from '../network/NetworkClient';
import { createProceduralTextures, type ProceduralTexturePack } from '../textures/ProceduralTextures';
import { createVehicleRig, type VehicleRig } from '../vehicles/VehicleFactory';
import { BOOST_PADS, BUILDING_COLLIDERS, sampleGroundHeight } from '../world/MapLayout';
import { buildWorld, type WorldRefs } from '../world/WorldBuilder';

export type EngineViewMode = 'title' | 'playing' | 'garage';

export interface RadarBlip {
  dx: number;
  dz: number;
  kind: 'enemy' | 'drone' | 'repair' | 'nitro' | 'overcharge';
}

export interface HudSnapshot {
  speedKmh: number;
  hp: number;
  maxHp: number;
  nitro: number;
  alive: boolean;
  respawnTimer: number;
  weaponCdRatio: number;
  mineCdRatio: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  hitmarker: number;
  kills: number;
  deaths: number;
  score: number;
  radar: RadarBlip[];
  boostActive: boolean;
}

export interface DebugSettings {
  dprScale: number;
  shadowsEnabled: boolean;
  fogDistance: number;
}

export interface TouchInputState {
  throttle: number; // -1..1
  steer: number; // -1..1
  drift: boolean;
  boost: boolean;
  fire: boolean;
}

interface RemoteActor {
  rig: VehicleRig;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  targetRoll: number;
  targetSteer: number;
  speed: number;
  boostActive: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  name: string;
  vehicleKey: string;
  hitFlash: number;
  wheelAngle: number;
}

interface DroneActor {
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  bodyMesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  nameSprite: THREE.Sprite;
  nameCanvas: HTMLCanvasElement;
  nameTex: THREE.CanvasTexture;
  lastKey: string;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  alive: boolean;
  hitFlash: number;
}

interface PickupActor {
  group: THREE.Group;
  inner: THREE.Mesh;
  baseY: number;
  active: boolean;
  type: PickupNetState['type'];
}

interface ProjectileVisual {
  mesh: THREE.Mesh;
  weapon: ProjectileNetState['weapon'];
}

// Pre-allocated math helpers (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function vehicleKey(c: VehicleConfig): string {
  return `${c.chassis}|${c.paintColor}|${c.accentColor}|${c.finish}|${c.spoiler}|${c.weapon}|${c.wheels}|${c.underglowColor}`;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private fog: THREE.Fog;
  private textures: ProceduralTexturePack;
  private world: WorldRefs;
  private particles: ParticlePool;
  public readonly sound: SoundEngine;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;

  private isSoftwareGl: boolean;
  private frameId = 0;
  private destroyed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hitstopTimer = 0;

  // View & networking
  private viewMode: EngineViewMode = 'title';
  private net: NetworkClient | null = null;
  private localPlayerId = '';
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onContextLost?: () => void;

  // Local vehicle state
  private localRig: VehicleRig;
  private localConfig: VehicleConfig = { ...DEFAULT_VEHICLE_CONFIG };
  private localName = 'Driver';
  private px = 0;
  private py = 0;
  private pz = 34;
  private yaw = Math.PI;
  private pitch = 0;
  private roll = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private steer = 0;
  private speed = 0;
  private wheelAngle = 0;
  private grounded = true;
  private hp = 120;
  private maxHp = 120;
  private nitro = 100;
  private alive = true;
  private respawnTimer = 0;
  private kills = 0;
  private deaths = 0;
  private score = 0;
  private boostActive = false;
  private boostPadCooldown = 0;
  private hitFlash = 0;
  private squashY = 1;
  private cameraShake = 0;
  private hitmarker = 0;

  // Weapons & cooldowns
  private fireCooldown = 0;
  private mineCooldown = 0;
  private smokeTimer = 0;
  private netSendTimer = 0;
  private hudSendTimer = 0;
  private ramCooldowns = new Map<string, number>();

  // Camera state
  private titleAngle = 0.5;
  private garageAngle = 0.65;
  private garagePitch = 0.24;
  private isDraggingGarage = false;
  private lastPointerX = 0;

  // Remote & world entities
  private remotes = new Map<string, RemoteActor>();
  private drones = new Map<string, DroneActor>();
  private pickups = new Map<string, PickupActor>();
  private projectiles = new Map<string, ProjectileVisual>();
  private projGeos: Record<ProjectileNetState['weapon'], THREE.BufferGeometry>;
  private projMats: Record<ProjectileNetState['weapon'], THREE.Material>;

  // Inputs
  private keys = new Set<string>();
  private mouseFireHeld = false;
  private touch: TouchInputState = { throttle: 0, steer: 0, drift: false, boost: false, fire: false };

  // Debug & FPS tracking
  private debug: DebugSettings = { dprScale: 1.0, shadowsEnabled: true, fogDistance: 245 };
  private fpsFrames = 0;
  private fpsAccum = 0;
  private fpsValue = 60;

  // Bound event listeners
  private handleResizeBound: () => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleBlurBound: () => void;
  private handleMouseDownBound: (e: MouseEvent) => void;
  private handleMouseUpBound: () => void;
  private handleMouseMoveBound: (e: MouseEvent) => void;
  private handleContextMenuBound: (e: MouseEvent) => void;
  private handleContextLostBound: (e: Event) => void;

  constructor(
    container: HTMLElement,
    initialConfig: VehicleConfig,
    onHudUpdate: (snap: HudSnapshot) => void,
    onContextLost?: () => void
  ) {
    this.container = container;
    this.localConfig = { ...initialConfig };
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.debug.dprScale = this.isSoftwareGl ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.debug.shadowsEnabled = !this.isSoftwareGl;
    this.renderer.setPixelRatio(this.debug.dprScale);
    this.renderer.shadowMap.enabled = this.debug.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    // Scene & Horizon Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c8deee');
    this.fog = new THREE.Fog('#c8deee', 78, this.debug.fogDistance);
    this.scene.fog = this.fog;

    // Studio IBL Environment Map for crisp car paint & metallic rims
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.5, 700);
    this.camera.position.set(16, 12, 52);

    // Lighting: warm directional sunlight (1024x1024 soft shadows) + cool sky/warm ground hemisphere
    const hemi = new THREE.HemisphereLight('#b9dcff', '#7d7468', 0.95);
    hemi.position.set(0, 80, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 2.0);
    this.sunLight.position.set(54, 72, 42);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 210;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill opposite sun for crisp vehicle silhouettes
    const fillLight = new THREE.DirectionalLight('#8ec5f0', 0.55);
    fillLight.position.set(-48, 32, -40);
    this.scene.add(fillLight);

    // Procedural Textures + World
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.world = buildWorld(this.textures);
    this.scene.add(this.world.root);

    // Particle Pool
    this.particles = new ParticlePool();
    this.scene.add(this.particles.mesh);

    // Shared projectile geometries/materials
    this.projGeos = {
      autocannon: new THREE.BoxGeometry(0.18, 0.18, 1.15),
      rockets: new THREE.CylinderGeometry(0.18, 0.22, 1.25, 8).rotateX(Math.PI / 2),
      mortar: new THREE.SphereGeometry(0.38, 10, 8),
      mine: new THREE.CylinderGeometry(0.75, 0.92, 0.3, 10),
    };
    this.projMats = {
      autocannon: new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      rockets: new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff4500, emissiveIntensity: 1.4, roughness: 0.3 }),
      mortar: new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0xf97316, emissiveIntensity: 0.7, roughness: 0.4 }),
      mine: new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.1, roughness: 0.35 }),
    };

    // Audio
    this.sound = new SoundEngine();

    // Local Player Vehicle
    this.localRig = createVehicleRig(this.localConfig, this.textures.contactShadow, false);
    this.maxHp = CHASSIS_CATALOG[this.localConfig.chassis].maxHp;
    this.hp = this.maxHp;
    this.localRig.root.position.set(this.px, this.py, this.pz);
    this.localRig.root.rotation.y = this.yaw;
    this.scene.add(this.localRig.root);

    // Bind events
    this.handleResizeBound = this.onResize.bind(this);
    this.handleKeyDownBound = this.onKeyDown.bind(this);
    this.handleKeyUpBound = this.onKeyUp.bind(this);
    this.handleBlurBound = this.onBlur.bind(this);
    this.handleMouseDownBound = this.onMouseDown.bind(this);
    this.handleMouseUpBound = this.onMouseUp.bind(this);
    this.handleMouseMoveBound = this.onMouseMove.bind(this);
    this.handleContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.onContextLost?.();
    };

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('blur', this.handleBlurBound);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDownBound);
    window.addEventListener('mouseup', this.handleMouseUpBound);
    window.addEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenuBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  attachNetwork(net: NetworkClient) {
    this.net = net;
  }

  setLocalProfile(name: string, config: VehicleConfig) {
    this.localName = name;
    const prevMax = this.maxHp;
    this.localConfig = { ...config };
    this.maxHp = CHASSIS_CATALOG[config.chassis].maxHp;
    this.hp = Math.min(this.maxHp, Math.round((this.hp / Math.max(1, prevMax)) * this.maxHp));
    this.localRig.setConfig(config);
    this.net?.send({ type: 'update_profile', playerName: name, vehicle: config });
  }

  setViewMode(mode: EngineViewMode) {
    this.viewMode = mode;
    if (mode === 'playing') {
      this.sound.unlock();
    } else {
      this.mouseFireHeld = false;
      this.sound.updateEngine(0, false, false);
    }
  }

  setTouchInput(next: Partial<TouchInputState>) {
    this.touch = { ...this.touch, ...next };
    if (next.fire !== undefined) this.sound.unlock();
  }

  triggerMineDrop() {
    if (this.viewMode === 'playing' && this.alive && this.mineCooldown <= 0) {
      this.fireMine();
    }
  }

  triggerRespawn() {
    if (this.viewMode !== 'playing') return;
    if (this.net) {
      this.net.send({ type: 'request_respawn' });
    }
    this.px = 0;
    this.py = 0;
    this.pz = 34;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.speed = 0;
    this.yaw = Math.PI;
    this.hp = this.maxHp;
    this.nitro = 100;
    this.alive = true;
    this.localRig.root.visible = true;
  }

  setDebugSettings(partial: Partial<DebugSettings>) {
    this.debug = { ...this.debug, ...partial };
    if (partial.dprScale !== undefined) {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.max(0.5, Math.min(2, partial.dprScale)));
    }
    if (partial.shadowsEnabled !== undefined) {
      this.renderer.shadowMap.enabled = partial.shadowsEnabled;
      this.sunLight.castShadow = partial.shadowsEnabled;
      this.scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mat) => (mat.needsUpdate = true));
          else m.material.needsUpdate = true;
        }
      });
    }
    if (partial.fogDistance !== undefined) {
      this.fog.far = partial.fogDistance;
      this.fog.near = Math.max(25, partial.fogDistance * 0.28);
    }
  }

  getDebugSettings(): DebugSettings {
    return { ...this.debug };
  }

  handleServerMessage(msg: ServerMessage) {
    if (msg.type === 'welcome') {
      this.localPlayerId = msg.playerId;
      return;
    }

    if (msg.type === 'joined_room') {
      this.clearRoomEntities();
      this.syncPlayers(msg.players);
      this.syncPickups(msg.pickups);
      this.syncDrones(msg.drones);
      this.syncProjectiles(msg.projectiles);
      return;
    }

    if (msg.type === 'state_snapshot') {
      this.syncPlayers(msg.players);
      this.syncPickups(msg.pickups);
      this.syncDrones(msg.drones);
      this.syncProjectiles(msg.projectiles);
      return;
    }

    if (msg.type === 'player_left') {
      const actor = this.remotes.get(msg.playerId);
      if (actor) {
        this.scene.remove(actor.rig.root);
        actor.rig.dispose();
        this.remotes.delete(msg.playerId);
      }
      return;
    }

    if (msg.type === 'explosion') {
      this.particles.spawnExplosion(msg.x, msg.y, msg.z, msg.radius);
      const dist = Math.hypot(this.px - msg.x, this.pz - msg.z);
      if (dist < 65) {
        const fall = Math.max(0.15, 1 - dist / 65);
        this.cameraShake = Math.max(this.cameraShake, fall * (msg.cause === 'KO' ? 1.15 : 0.72));
        this.sound.playExplosion(fall);
        if (msg.cause === 'KO' && dist < 35) {
          this.hitstopTimer = 0.045;
        }
      }
      return;
    }

    if (msg.type === 'damage_event') {
      if (msg.attackerId === this.localPlayerId) {
        this.hitmarker = msg.killed ? 0.42 : 0.22;
        if (msg.killed) this.sound.playPickup(true);
      }
      if (msg.isDrone) {
        const dr = this.drones.get(msg.targetId);
        if (dr) {
          dr.hitFlash = 0.22;
          this.particles.spawnSparks(dr.targetX, dr.targetY, dr.targetZ, 7, 0x38bdf8);
        }
      } else if (msg.targetId === this.localPlayerId) {
        this.hitFlash = 0.26;
        this.cameraShake = Math.max(this.cameraShake, Math.min(0.9, 0.22 + msg.amount / 80));
        this.vx += msg.ix * 0.45;
        this.vy += msg.iy * 0.35;
        this.vz += msg.iz * 0.45;
        this.particles.spawnSparks(this.px, this.py + 1.0, this.pz, 8, 0xfbbf24);
        this.sound.playImpact(Math.min(1, msg.amount / 40));
      } else {
        const rm = this.remotes.get(msg.targetId);
        if (rm) {
          rm.hitFlash = 0.24;
          this.particles.spawnSparks(rm.targetX, rm.targetY + 1.0, rm.targetZ, 8, 0xfbbf24);
        }
      }
      return;
    }

    if (msg.type === 'pickup_event') {
      const pk = this.pickups.get(msg.pickupId);
      if (pk) {
        pk.active = false;
        pk.group.visible = false;
        this.particles.spawnSparks(pk.group.position.x, 1.2, pk.group.position.z, 10, 0x38bdf8);
      }
      if (msg.playerId === this.localPlayerId) {
        this.sound.playPickup(true);
        if (msg.pickupType === 'nitro') this.nitro = 100;
        if (msg.pickupType === 'repair') this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.45));
      }
    }
  }

  private clearRoomEntities() {
    for (const rm of this.remotes.values()) {
      this.scene.remove(rm.rig.root);
      rm.rig.dispose();
    }
    this.remotes.clear();

    for (const d of this.drones.values()) {
      this.scene.remove(d.group);
      d.nameTex.dispose();
    }
    this.drones.clear();

    for (const p of this.pickups.values()) {
      this.scene.remove(p.group);
    }
    this.pickups.clear();

    for (const pr of this.projectiles.values()) {
      this.scene.remove(pr.mesh);
    }
    this.projectiles.clear();
  }

  private syncPlayers(list: PlayerNetState[]) {
    const seen = new Set<string>();
    for (const p of list) {
      seen.add(p.id);
      if (p.id === this.localPlayerId) {
        const wasAlive = this.alive;
        this.hp = p.hp;
        this.maxHp = p.maxHp;
        this.alive = p.alive;
        this.respawnTimer = p.respawnTimer;
        this.kills = p.kills;
        this.deaths = p.deaths;
        this.score = p.score;
        this.localRig.root.visible = this.alive || this.viewMode !== 'playing';
        if (!wasAlive && p.alive) {
          this.px = p.x;
          this.py = p.y;
          this.pz = p.z;
          this.yaw = p.yaw;
          this.vx = 0;
          this.vy = 0;
          this.vz = 0;
          this.speed = 0;
          this.nitro = 100;
        }
        continue;
      }

      let actor = this.remotes.get(p.id);
      const vKey = vehicleKey(p.vehicle);
      if (!actor) {
        const rig = createVehicleRig(p.vehicle, this.textures.contactShadow, true);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        this.scene.add(rig.root);
        actor = {
          rig,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          targetPitch: p.pitch,
          targetRoll: p.roll,
          targetSteer: p.steer,
          speed: p.speed,
          boostActive: p.boostActive,
          alive: p.alive,
          hp: p.hp,
          maxHp: p.maxHp,
          name: p.name,
          vehicleKey: vKey,
          hitFlash: 0,
          wheelAngle: 0,
        };
        this.remotes.set(p.id, actor);
      } else {
        if (actor.vehicleKey !== vKey) {
          actor.rig.setConfig(p.vehicle);
          actor.vehicleKey = vKey;
        }
        actor.targetX = p.x;
        actor.targetY = p.y;
        actor.targetZ = p.z;
        actor.targetYaw = p.yaw;
        actor.targetPitch = p.pitch;
        actor.targetRoll = p.roll;
        actor.targetSteer = p.steer;
        actor.speed = p.speed;
        actor.boostActive = p.boostActive;
        actor.alive = p.alive;
        actor.hp = p.hp;
        actor.maxHp = p.maxHp;
        actor.name = p.name;
      }
      actor.rig.updateNameplate(p.name, p.hp, p.maxHp, false);
    }

    for (const [id, rm] of this.remotes.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(rm.rig.root);
        rm.rig.dispose();
        this.remotes.delete(id);
      }
    }
  }

  private createDroneActor(d: DroneNetState): DroneActor {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.28,
      metalness: 0.65,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
    });
    const bodyMesh = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 1), mat);
    bodyMesh.scale.set(1.15, 0.8, 1.35);
    bodyMesh.castShadow = true;
    group.add(bodyMesh);

    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.14, 8, 18),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.7 })
    );
    ringMesh.rotation.x = Math.PI / 2;
    group.add(ringMesh);

    // Contact shadow
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadow,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    sh.position.y = -1.1;
    group.add(sh);

    const nameCanvas = document.createElement('canvas');
    nameCanvas.width = 220;
    nameCanvas.height = 60;
    const nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const nameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthTest: false })
    );
    nameSprite.scale.set(2.6, 0.72, 1);
    nameSprite.position.y = 2.05;
    nameSprite.renderOrder = 9;
    group.add(nameSprite);

    group.position.set(d.x, d.y, d.z);
    this.scene.add(group);

    return {
      group,
      ringMesh,
      bodyMesh,
      mat,
      nameSprite,
      nameCanvas,
      nameTex,
      lastKey: '',
      targetX: d.x,
      targetY: d.y,
      targetZ: d.z,
      targetYaw: d.yaw,
      alive: d.alive,
      hitFlash: 0,
    };
  }

  private drawDroneLabel(d: DroneActor, label: string, hp: number, maxHp: number) {
    const key = `${label}|${hp}|${maxHp}`;
    if (key === d.lastKey) return;
    d.lastKey = key;
    const ctx = d.nameCanvas.getContext('2d')!;
    const w = d.nameCanvas.width;
    const h = d.nameCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(12, 22, 38, 0.8)';
    ctx.beginPath();
    ctx.roundRect(10, 6, w - 20, h - 12, 8);
    ctx.fill();
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText(label, w / 2, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(28, 36, w - 56, 8);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(28, 36, (w - 56) * Math.max(0, hp / Math.max(1, maxHp)), 8);
    d.nameTex.needsUpdate = true;
  }

  private syncDrones(list: DroneNetState[]) {
    for (const d of list) {
      let actor = this.drones.get(d.id);
      if (!actor) {
        actor = this.createDroneActor(d);
        this.drones.set(d.id, actor);
      }
      actor.targetX = d.x;
      actor.targetY = d.y;
      actor.targetZ = d.z;
      actor.targetYaw = d.yaw;
      actor.alive = d.alive;
      actor.group.visible = d.alive;
      this.drawDroneLabel(actor, d.label, d.hp, d.maxHp);
    }
  }

  private syncPickups(list: PickupNetState[]) {
    for (const pk of list) {
      let actor = this.pickups.get(pk.id);
      if (!actor) {
        const group = new THREE.Group();
        const col = pk.type === 'repair' ? 0x22c55e : pk.type === 'nitro' ? 0x38bdf8 : 0xf59e0b;
        const inner = new THREE.Mesh(
          pk.type === 'repair'
            ? new THREE.OctahedronGeometry(0.75, 0)
            : pk.type === 'nitro'
              ? new THREE.ConeGeometry(0.65, 1.35, 6)
              : new THREE.TorusKnotGeometry(0.45, 0.14, 24, 6),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.5 })
        );
        group.add(inner);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.95, 1.25, 24).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
        );
        ring.position.y = -0.9;
        group.add(ring);

        group.position.set(pk.x, 1.05, pk.z);
        this.scene.add(group);
        actor = { group, inner, baseY: 1.05, active: pk.active, type: pk.type };
        this.pickups.set(pk.id, actor);
      }
      actor.active = pk.active;
      actor.group.visible = pk.active;
    }
  }

  private syncProjectiles(list: ProjectileNetState[]) {
    const seen = new Set<string>();
    for (const pr of list) {
      seen.add(pr.id);
      let vis = this.projectiles.get(pr.id);
      if (!vis) {
        const mesh = new THREE.Mesh(this.projGeos[pr.weapon], this.projMats[pr.weapon]);
        this.scene.add(mesh);
        vis = { mesh, weapon: pr.weapon };
        this.projectiles.set(pr.id, vis);
      }
      vis.mesh.position.set(pr.x, pr.y, pr.z);
      if (pr.weapon !== 'mine') {
        _v1.set(pr.x + pr.vx, pr.y + pr.vy, pr.z + pr.vz);
        vis.mesh.lookAt(_v1);
        if (pr.weapon === 'rockets' && Math.random() < 0.6) {
          this.particles.spawnSmoke(pr.x, pr.y, pr.z, 0.35, 0xe2e8f0);
        }
      } else {
        vis.mesh.rotation.y += 0.08;
      }
    }

    for (const [id, vis] of this.projectiles.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(vis.mesh);
        this.projectiles.delete(id);
      }
    }
  }

  private firePrimary() {
    if (!this.alive || this.fireCooldown > 0) return;
    const spec = WEAPON_CATALOG[this.localConfig.weapon];
    this.fireCooldown = spec.cooldown;

    this.localRig.muzzlePoint.getWorldPosition(_v1);
    const dx = Math.sin(this.yaw);
    const dz = Math.cos(this.yaw);
    const dy = this.localConfig.weapon === 'mortar' ? 0.35 : 0.015;

    this.sound.playShot(this.localConfig.weapon);
    this.particles.spawnSparks(_v1.x, _v1.y, _v1.z, 3, 0xfde047);
    this.cameraShake = Math.max(this.cameraShake, this.localConfig.weapon === 'autocannon' ? 0.05 : 0.16);

    // Recoil squash
    this.squashY = 0.96;

    this.net?.send({
      type: 'fire',
      weapon: this.localConfig.weapon,
      x: _v1.x,
      y: _v1.y,
      z: _v1.z,
      dx,
      dy,
      dz,
    });
  }

  private fireMine() {
    if (!this.alive || this.mineCooldown > 0) return;
    this.mineCooldown = 2.0;
    this.sound.playShot('mine');
    this.net?.send({
      type: 'fire',
      weapon: 'mine',
      x: this.px,
      y: this.py + 0.35,
      z: this.pz,
      dx: 0,
      dy: 0,
      dz: 1,
    });
  }

  private stepPhysics(dt: number) {
    const stats = CHASSIS_CATALOG[this.localConfig.chassis];
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.mineCooldown = Math.max(0, this.mineCooldown - dt);
    this.boostPadCooldown = Math.max(0, this.boostPadCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    this.hitmarker = Math.max(0, this.hitmarker - dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.6);
    this.squashY = THREE.MathUtils.damp(this.squashY, 1, 14, dt);

    for (const [k, v] of this.ramCooldowns.entries()) {
      if (v - dt <= 0) this.ramCooldowns.delete(k);
      else this.ramCooldowns.set(k, v - dt);
    }

    if (this.viewMode !== 'playing' || !this.alive) {
      this.sound.updateEngine(0, false, false);
      this.boostActive = false;
      this.localRig.boostFlames.forEach((f) => (f.visible = false));
      return;
    }

    // Gather inputs
    let throttle = this.touch.throttle;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle -= 1;
    throttle = Math.max(-1, Math.min(1, throttle));

    let steerIn = this.touch.steer;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steerIn += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steerIn -= 1;
    steerIn = Math.max(-1, Math.min(1, steerIn));

    const drifting = this.keys.has('Space') || this.touch.drift;
    const wantBoost = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.boost) && this.nitro > 2;
    this.boostActive = wantBoost && (throttle >= 0 || Math.hypot(this.vx, this.vz) > 4);

    if (this.boostActive) {
      this.nitro = Math.max(0, this.nitro - 28 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 12 * dt);
    }

    // Fire continuous
    const wantFire = this.mouseFireHeld || this.keys.has('KeyF') || this.keys.has('KeyJ') || this.touch.fire;
    if (wantFire) {
      this.firePrimary();
    }

    // Smooth steering angle
    this.steer = THREE.MathUtils.damp(this.steer, steerIn, 10, dt);

    // Forward / right vectors
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // Project current horizontal velocity
    let forwardVel = this.vx * fwdX + this.vz * fwdZ;
    let lateralVel = this.vx * rightX + this.vz * rightZ;

    // Acceleration & Boost
    const boostMult = this.boostActive ? 1.48 : 1.0;
    const maxSpd = stats.maxSpeed * boostMult;
    if (this.grounded) {
      if (throttle > 0) {
        forwardVel += stats.accel * boostMult * throttle * dt;
      } else if (throttle < 0) {
        if (forwardVel > 2) forwardVel += stats.accel * 1.4 * throttle * dt;
        else forwardVel += stats.accel * 0.65 * throttle * dt;
      } else {
        forwardVel *= Math.exp(-2.4 * dt);
      }

      if (this.boostActive) {
        forwardVel += 22 * dt;
      }
      forwardVel = Math.max(-stats.maxSpeed * 0.45, Math.min(maxSpd, forwardVel));

      // Turn rate scales smoothly with velocity
      const speedTurnFactor = Math.min(1, Math.abs(forwardVel) / 7);
      const revSign = forwardVel >= -0.4 ? 1 : -1;
      const driftTurn = drifting ? 1.38 : 1.0;
      this.yaw += this.steer * stats.turnSpeed * driftTurn * speedTurnFactor * revSign * dt;

      // Lateral grip (drifting lets the tail swing smoothly!)
      const grip = drifting ? 2.1 : 8.8;
      lateralVel *= Math.exp(-grip * dt);

      // Drift tire smoke & sparks
      this.smokeTimer -= dt;
      if ((drifting && Math.abs(forwardVel) > 10 && Math.abs(this.steer) > 0.25) || (this.boostActive && Math.abs(forwardVel) > 14)) {
        if (this.smokeTimer <= 0) {
          this.smokeTimer = 0.045;
          const bx = this.px - fwdX * 1.75;
          const bz = this.pz - fwdZ * 1.75;
          this.particles.spawnSmoke(bx, this.py + 0.28, bz, drifting ? 0.58 : 0.4, drifting ? 0xdbe4ee : 0xfed7aa);
        }
      }
    } else {
      // Gentle air steering control
      this.yaw += this.steer * 0.9 * dt;
    }

    // Rebuild world velocity
    const nfx = Math.sin(this.yaw);
    const nfz = Math.cos(this.yaw);
    const nrx = Math.cos(this.yaw);
    const nrz = -Math.sin(this.yaw);
    this.vx = nfx * forwardVel + nrx * lateralVel;
    this.vz = nfz * forwardVel + nrz * lateralVel;

    // Integrate horizontal position
    const prevY = this.py;
    this.px += this.vx * dt;
    this.pz += this.vz * dt;

    // Sample ground / curved stunt ramps
    const ground = sampleGroundHeight(this.px, this.pz);
    const gravity = 30;

    if (this.grounded) {
      if (ground.height < prevY - 0.55 && Math.abs(forwardVel) > 12) {
        // Launch off ramp lip!
        this.grounded = false;
        this.vy = Math.max(5.5, Math.abs(forwardVel) * 0.34);
      } else {
        this.py = ground.height;
        this.vy = 0;
        const targetPitch = ground.onRamp ? -ground.slopePitch * 0.85 : 0;
        this.pitch = THREE.MathUtils.damp(this.pitch, targetPitch, 10, dt);
      }
    } else {
      this.vy -= gravity * dt;
      this.py += this.vy * dt;
      this.pitch = THREE.MathUtils.damp(this.pitch, THREE.MathUtils.clamp(-this.vy * 0.025, -0.35, 0.35), 6, dt);
      if (this.py <= ground.height) {
        this.py = ground.height;
        if (this.vy < -10) {
          this.squashY = 0.82;
          this.cameraShake = Math.max(this.cameraShake, Math.min(0.45, Math.abs(this.vy) * 0.02));
          this.sound.playImpact(0.4);
          this.particles.spawnSmoke(this.px, this.py + 0.2, this.pz, 0.65, 0xcbd5e1);
        }
        this.vy = 0;
        this.grounded = true;
      }
    }

    // Subtle body roll into turns
    const targetRoll = THREE.MathUtils.clamp(lateralVel * 0.02 + this.steer * Math.min(1, Math.abs(forwardVel) / 25) * -0.07, -0.14, 0.14);
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, 9, dt);

    // Building AABB collisions with sliding & spark bounce
    const carR = stats.radius;
    for (const c of BUILDING_COLLIDERS) {
      const closestX = Math.max(c.minX, Math.min(this.px, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(this.pz, c.maxZ));
      const dx = this.px - closestX;
      const dz = this.pz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < carR * carR && this.py < c.maxY) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        const pen = carR - dist;
        this.px += nx * pen;
        this.pz += nz * pen;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          this.vx -= nx * vn * 1.45;
          this.vz -= nz * vn * 1.45;
          if (Math.abs(vn) > 7) {
            this.particles.spawnSparks(closestX, this.py + 0.8, closestZ, 6, 0xfbbf24);
            this.sound.playImpact(Math.min(1, Math.abs(vn) / 28));
            this.cameraShake = Math.max(this.cameraShake, Math.min(0.45, Math.abs(vn) * 0.014));
          }
        }
      }
    }

    // Outer perimeter sea-wall bounds
    const wallLim = ARENA_HALF_SIZE - carR - 1.2;
    if (this.px > wallLim) {
      this.px = wallLim;
      if (this.vx > 0) this.vx *= -0.5;
    } else if (this.px < -wallLim) {
      this.px = -wallLim;
      if (this.vx < 0) this.vx *= -0.5;
    }
    if (this.pz > wallLim) {
      this.pz = wallLim;
      if (this.vz > 0) this.vz *= -0.5;
    } else if (this.pz < -wallLim) {
      this.pz = -wallLim;
      if (this.vz < 0) this.vz *= -0.5;
    }

    // Boost pads
    if (this.boostPadCooldown <= 0 && this.py < 0.8) {
      for (const bp of BOOST_PADS) {
        if (Math.abs(this.px - bp.x) < bp.w * 0.65 && Math.abs(this.pz - bp.z) < bp.l * 0.55) {
          this.vx += bp.dirX * 26;
          this.vz += bp.dirZ * 26;
          this.nitro = Math.min(100, this.nitro + 35);
          this.boostPadCooldown = 0.85;
          this.cameraShake = Math.max(this.cameraShake, 0.35);
          this.sound.playPickup(true);
          this.particles.spawnSparks(this.px, 0.4, this.pz, 10, 0x38bdf8);
          break;
        }
      }
    }

    // Pickup claims
    for (const [pid, pk] of this.pickups.entries()) {
      if (!pk.active) continue;
      if (Math.hypot(this.px - pk.group.position.x, this.pz - pk.group.position.z) < 3.4) {
        pk.active = false;
        pk.group.visible = false;
        this.net?.send({ type: 'pickup_claim', pickupId: pid });
      }
    }

    // Ramming collisions vs remote players
    for (const [id, rm] of this.remotes.entries()) {
      if (!rm.alive) continue;
      const dx = this.px - rm.targetX;
      const dz = this.pz - rm.targetZ;
      const dist = Math.hypot(dx, dz);
      const minD = carR + 2.05;
      if (dist < minD && Math.abs(this.py - rm.targetY) < 2.2) {
        const nx = dist > 0.01 ? dx / dist : 1;
        const nz = dist > 0.01 ? dz / dist : 0;
        const push = (minD - dist) * 0.6;
        this.px += nx * push;
        this.pz += nz * push;
        const impactSpd = Math.hypot(this.vx, this.vz);
        if (impactSpd > 8 && !this.ramCooldowns.has(id)) {
          this.ramCooldowns.set(id, 0.45);
          const dmg = Math.min(58, Math.round(impactSpd * 1.15 * stats.mass));
          this.net?.send({
            type: 'ram_hit',
            targetId: id,
            isDrone: false,
            damage: dmg,
            ix: -nx * 14,
            iy: 4,
            iz: -nz * 14,
          });
          this.vx += nx * 8;
          this.vz += nz * 8;
          this.particles.spawnSparks((this.px + rm.targetX) * 0.5, this.py + 1.0, (this.pz + rm.targetZ) * 0.5, 12, 0xfbbf24);
          this.cameraShake = Math.max(this.cameraShake, 0.5);
          this.sound.playImpact(0.8);
        }
      }
    }

    // Ramming vs Target Drones
    for (const [did, dr] of this.drones.entries()) {
      if (!dr.alive) continue;
      const dx = this.px - dr.targetX;
      const dz = this.pz - dr.targetZ;
      const dist = Math.hypot(dx, dz);
      if (dist < carR + 1.55) {
        const impactSpd = Math.hypot(this.vx, this.vz);
        if (impactSpd > 5 && !this.ramCooldowns.has(did)) {
          this.ramCooldowns.set(did, 0.4);
          this.net?.send({
            type: 'ram_hit',
            targetId: did,
            isDrone: true,
            damage: Math.max(18, Math.round(impactSpd * 1.4)),
            ix: 0,
            iy: 0,
            iz: 0,
          });
          this.sound.playImpact(0.65);
          this.cameraShake = Math.max(this.cameraShake, 0.3);
        }
      }
    }

    this.speed = Math.hypot(this.vx, this.vz);
    this.wheelAngle += forwardVel * dt * 2.1;

    // Update engine synth
    this.sound.updateEngine(this.speed / stats.maxSpeed, this.boostActive, true);

    // Sync local rig visual transform
    this.localRig.root.position.set(this.px, this.py, this.pz);
    this.localRig.root.rotation.order = 'YXZ';
    this.localRig.root.rotation.set(this.pitch, this.yaw, this.roll);
    this.localRig.bodyGroup.scale.set(1 + (1 - this.squashY) * 0.25, this.squashY, 1 + (1 - this.squashY) * 0.12);
    this.localRig.setHitFlash(this.hitFlash);

    for (const p of this.localRig.frontPivots) p.rotation.y = this.steer * 0.42;
    for (const w of this.localRig.wheels) w.rotation.x = this.wheelAngle;
    for (const f of this.localRig.boostFlames) {
      f.visible = this.boostActive;
      if (this.boostActive) {
        const flicker = 0.8 + Math.random() * 0.65;
        f.scale.set(1, 1, flicker);
      }
    }

    // Keep shadow frustum locked smoothly around player car for razor-sharp shadows
    this.sunLight.position.set(this.px + 54, 72, this.pz + 42);
    this.sunLight.target.position.set(this.px, 0, this.pz);

    // Send state to server @ 20Hz
    this.netSendTimer -= dt;
    if (this.netSendTimer <= 0) {
      this.netSendTimer = 0.05;
      this.net?.send({
        type: 'player_state',
        x: this.px,
        y: this.py,
        z: this.pz,
        yaw: this.yaw,
        pitch: this.pitch,
        roll: this.roll,
        vx: this.vx,
        vy: this.vy,
        vz: this.vz,
        steer: this.steer,
        speed: this.speed,
        nitro: this.nitro,
        boostActive: this.boostActive,
      });
    }
  }

  private updateEntities(dt: number) {
    // Interpolate remote players
    for (const rm of this.remotes.values()) {
      rm.rig.root.visible = rm.alive;
      if (!rm.alive) continue;
      rm.rig.root.position.x = THREE.MathUtils.damp(rm.rig.root.position.x, rm.targetX, 12, dt);
      rm.rig.root.position.y = THREE.MathUtils.damp(rm.rig.root.position.y, rm.targetY, 12, dt);
      rm.rig.root.position.z = THREE.MathUtils.damp(rm.rig.root.position.z, rm.targetZ, 12, dt);
      rm.rig.root.rotation.order = 'YXZ';
      rm.rig.root.rotation.y = dampAngle(rm.rig.root.rotation.y, rm.targetYaw, 12, dt);
      rm.rig.root.rotation.x = THREE.MathUtils.damp(rm.rig.root.rotation.x, rm.targetPitch, 10, dt);
      rm.rig.root.rotation.z = THREE.MathUtils.damp(rm.rig.root.rotation.z, rm.targetRoll, 10, dt);

      rm.wheelAngle += rm.speed * dt * 2.0;
      for (const p of rm.rig.frontPivots) p.rotation.y = rm.targetSteer * 0.42;
      for (const w of rm.rig.wheels) w.rotation.x = rm.wheelAngle;
      for (const f of rm.rig.boostFlames) {
        f.visible = rm.boostActive;
        if (rm.boostActive) f.scale.set(1, 1, 0.8 + Math.random() * 0.55);
      }
      rm.hitFlash = Math.max(0, rm.hitFlash - dt * 2.5);
      rm.rig.setHitFlash(rm.hitFlash);
    }

    // Interpolate orbiting target drones
    for (const dr of this.drones.values()) {
      if (!dr.alive) continue;
      dr.group.position.x = THREE.MathUtils.damp(dr.group.position.x, dr.targetX, 10, dt);
      dr.group.position.y = THREE.MathUtils.damp(dr.group.position.y, dr.targetY, 10, dt);
      dr.group.position.z = THREE.MathUtils.damp(dr.group.position.z, dr.targetZ, 10, dt);
      dr.group.rotation.y = dampAngle(dr.group.rotation.y, dr.targetYaw, 8, dt);
      dr.ringMesh.rotation.z += dt * 2.4;
      dr.hitFlash = Math.max(0, dr.hitFlash - dt * 3);
      dr.mat.emissive.setHex(dr.hitFlash > 0.05 ? 0xffffff : 0x0284c7);
      dr.mat.emissiveIntensity = 0.35 + dr.hitFlash * 2.5;
    }

    // Spin & bob pickups
    for (const pk of this.pickups.values()) {
      if (!pk.active) continue;
      pk.inner.rotation.y += dt * 2.2;
      pk.group.position.y = pk.baseY + Math.sin(this.elapsed * 3.1 + pk.group.position.x) * 0.22;
    }
  }

  private updateCamera(dt: number) {
    if (this.viewMode === 'title') {
      this.titleAngle += dt * 0.14;
      const dist = 34;
      _camDesired.set(Math.sin(this.titleAngle) * dist, 12.5 + Math.sin(this.titleAngle * 0.7) * 2.0, Math.cos(this.titleAngle) * dist + 14);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-3.5 * dt));
      _camTarget.set(0, 2.5, 10);
      this.camera.lookAt(_camTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.viewMode === 'garage') {
      if (!this.isDraggingGarage) this.garageAngle += dt * 0.32;
      const dist = 7.4;
      const cy = this.py + 1.15 + Math.sin(this.garagePitch) * dist;
      _camDesired.set(
        this.px + Math.sin(this.garageAngle) * Math.cos(this.garagePitch) * dist,
        cy,
        this.pz + Math.cos(this.garageAngle) * Math.cos(this.garagePitch) * dist
      );
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 7, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 7, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 7, dt);
      _camTarget.set(this.px, this.py + 1.15, this.pz);
      this.camera.lookAt(_camTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 48, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Playing third-person chase camera with smooth damping + dynamic FOV
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const backDist = this.boostActive ? 11.4 : 10.2;
    const height = 4.65;

    _camDesired.set(this.px - fwdX * backDist, Math.max(2.2, this.py + height), this.pz - fwdZ * backDist);
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 8.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 6.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 8.5, dt);

    // Subtle decaying camera shake
    let sx = 0;
    let sy = 0;
    if (this.cameraShake > 0.005) {
      sx = (Math.random() - 0.5) * this.cameraShake * 1.1;
      sy = (Math.random() - 0.5) * this.cameraShake * 0.9;
    }

    _camTarget.set(this.px + fwdX * 5.2 + sx, this.py + 1.85 + sy, this.pz + fwdZ * 5.2);
    this.camera.lookAt(_camTarget);

    const targetFov = 64 + Math.min(12, this.speed * 0.22) + (this.boostActive ? 4.5 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private pushHudSnapshot(dt: number) {
    this.hudSendTimer -= dt;
    if (this.hudSendTimer > 0) return;
    this.hudSendTimer = 0.085; // ~12Hz React updates

    const radar: RadarBlip[] = [];
    const range = 95;
    for (const rm of this.remotes.values()) {
      if (!rm.alive) continue;
      const dx = (rm.targetX - this.px) / range;
      const dz = (rm.targetZ - this.pz) / range;
      if (Math.hypot(dx, dz) <= 1.0) radar.push({ dx, dz, kind: 'enemy' });
    }
    for (const dr of this.drones.values()) {
      if (!dr.alive) continue;
      const dx = (dr.targetX - this.px) / range;
      const dz = (dr.targetZ - this.pz) / range;
      if (Math.hypot(dx, dz) <= 1.0) radar.push({ dx, dz, kind: 'drone' });
    }
    for (const pk of this.pickups.values()) {
      if (!pk.active) continue;
      const dx = (pk.group.position.x - this.px) / range;
      const dz = (pk.group.position.z - this.pz) / range;
      if (Math.hypot(dx, dz) <= 1.0) {
        radar.push({ dx, dz, kind: pk.type });
      }
    }

    const spec = WEAPON_CATALOG[this.localConfig.weapon];
    this.onHudUpdate({
      speedKmh: Math.round(this.speed * 3.6),
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      nitro: Math.round(this.nitro),
      alive: this.alive,
      respawnTimer: this.respawnTimer,
      weaponCdRatio: Math.max(0, Math.min(1, this.fireCooldown / spec.cooldown)),
      mineCdRatio: Math.max(0, Math.min(1, this.mineCooldown / 2.0)),
      fps: this.fpsValue,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      hitmarker: this.hitmarker,
      kills: this.kills,
      deaths: this.deaths,
      score: this.score,
      radar,
      boostActive: this.boostActive,
    });
  }

  private tick() {
    if (this.destroyed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.fpsFrames += 1;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.45) {
      this.fpsValue = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.renderer.render(this.scene, this.camera);
      this.scheduleNextFrame();
      return;
    }

    this.elapsed += dt;
    this.stepPhysics(dt);
    this.updateEntities(dt);
    this.particles.update(dt);
    this.updateCamera(dt);
    this.pushHudSnapshot(dt);

    // Subtle boost pad emissive animation
    const pulse = 0.6 + Math.sin(this.elapsed * 5.0) * 0.25;
    for (const bm of this.world.boostMeshes) {
      (bm.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private scheduleNextFrame() {
    if (this.destroyed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.destroyed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(() => this.tick(), 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private onKeyDown(e: KeyboardEvent) {
    // Allow typing inside inputs/modals without triggering vehicle controls
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (this.viewMode === 'playing') {
      this.sound.unlock();
      if (e.code === 'KeyE' && !e.repeat) this.fireMine();
      if (e.code === 'KeyR' && !e.repeat) this.triggerRespawn();
    }
    this.keys.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private onBlur() {
    this.keys.clear();
    this.mouseFireHeld = false;
    this.isDraggingGarage = false;
    this.touch = { throttle: 0, steer: 0, drift: false, boost: false, fire: false };
  }

  private onMouseDown(e: MouseEvent) {
    if (this.viewMode === 'garage') {
      this.isDraggingGarage = true;
      this.lastPointerX = e.clientX;
      return;
    }
    if (this.viewMode === 'playing') {
      this.sound.unlock();
      if (e.button === 0) this.mouseFireHeld = true;
      if (e.button === 2) this.fireMine();
    }
  }

  private onMouseUp() {
    this.mouseFireHeld = false;
    this.isDraggingGarage = false;
  }

  private onMouseMove(e: MouseEvent) {
    if (this.viewMode === 'garage' && this.isDraggingGarage) {
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.garageAngle -= dx * 0.01;
    }
  }

  dispose() {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('blur', this.handleBlurBound);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDownBound);
    window.removeEventListener('mouseup', this.handleMouseUpBound);
    window.removeEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenuBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);

    this.clearRoomEntities();
    this.localRig.dispose();
    this.world.dispose();
    this.particles.dispose();
    this.textures.dispose();
    this.sound.dispose();
    Object.values(this.projGeos).forEach((g) => g.dispose());
    Object.values(this.projMats).forEach((m) => m.dispose());
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
