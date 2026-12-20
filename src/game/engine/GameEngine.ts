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
import type { ClientMessage } from '../../shared/protocol';
import { createProceduralTextures, type ProceduralTexturePack } from '../textures/ProceduralTextures';
import { createVehicleRig, type VehicleRig } from '../vehicles/VehicleFactory';
import { createPilotRig, type PilotRig, type PilotStance } from '../pilot/PilotFactory';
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
  // [PvP Feel] Nuevos estados expuestos al HUD y controles táctiles
  onFoot: boolean;
  stance: PilotStance;
  adsActive: boolean;
  slideCooldownRatio: number;
  // [PvP Móvil] Munición y recarga
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadRatio: number;
  botHp: number;
  botAlive: boolean;
}

export interface DebugSettings {
  dprScale: number;
  shadowsEnabled: boolean;
  fogDistance: number;
}

export interface TouchInputState {
  throttle: number; // -1..1
  steer: number; // -1..1
  moveX: number; // [PvP Móvil] Joystick analógico strafe (-1 izq .. +1 der)
  moveY: number; // [PvP Móvil] Joystick analógico avance (-1 atrás .. +1 adelante)
  drift: boolean;
  boost: boolean;
  fire: boolean;
  crouch: boolean;
  ads: boolean;
  jump: boolean;
}

interface RemoteActor {
  rig: VehicleRig;
  pilotRig: PilotRig;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  targetRoll: number;
  targetSteer: number;
  speed: number;
  boostActive: boolean;
  onFoot: boolean;
  stance: PilotStance;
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

// [PvP Móvil] Trazadora instantánea liviana (pool reutilizable)
interface TracerVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

// [PvP Móvil] Bot humanoide 1v1 en la arena
interface CombatBot {
  rig: PilotRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  stance: PilotStance;
  slideTimer: number;
  slideCooldown: number;
  strafeSign: number;
  strafeTimer: number;
  fireCooldown: number;
  weaponKick: number;
  hitFlash: number;
  coverMode: boolean;
  coverX: number;
  coverZ: number;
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
  return `${c.chassis}|${c.paintColor}|${c.accentColor}|${c.finish}|${c.spoiler}|${c.weapon}|${c.wheels}|${c.underglowColor}|${c.ninjaSuitColor ?? ''}|${c.ninjaBeltColor ?? ''}|${c.ninjaSkinColor ?? ''}|${c.ninjaBladeColor ?? ''}`;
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
  private net: { send: (msg: ClientMessage) => void } | null = null;
  private localPlayerId = '';
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onContextLost?: () => void;

  // Local vehicle (opcional estacionado) & [PvP Móvil] Piloto TPS activo SIEMPRE al inicio
  private localRig: VehicleRig;
  private localPilot: PilotRig;
  private onFoot = true;
  private parkedX = -7;
  private parkedY = 0;
  private parkedZ = 34;
  private parkedYaw = Math.PI * 0.85;
  private localConfig: VehicleConfig = { ...DEFAULT_VEHICLE_CONFIG };
  private localName = 'Driver';
  private px = 0;
  private py = 0;
  private pz = 34;
  private yaw = Math.PI;
  private camPitch = 0.04; // [PvP Móvil] Ángulo vertical libre al arrastrar en la mitad derecha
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
  private localRespawnTimer = 0;

  // [PvP Feel] Movimiento competitivo: Slide, anticipación de salto, flexión de rodillas, ADS y recoil
  private stance: PilotStance = 'stand';
  private slideTimer = 0;
  private slideCooldown = 0;
  private readonly slideCooldownMax = 0.55;
  private slideDirX = 0;
  private slideDirZ = 1;
  private prevCrouchHeld = false;
  private jumpPendingTimer = 0;
  private jumpAnticipation = 0;
  private landingFlex = 0;
  private airPeakY = 0;
  private prevJumpHeld = false;
  private adsToggle = false;
  private mouseAdsHeld = false;
  private adsBlend = 0;
  private weaponKick = 0;
  private camRecoilPitch = 0;
  private camRecoilYaw = 0;
  private camLandDip = 0;
  private camHeightOffset = 2.0;
  private camShoulderOffset = 0.65;
  private camBackOffset = 4.2;
  private aimDragX = 0;
  private aimDragY = 0;
  private isAimDragging = false;
  private lastPointerY = 0;

  // [PvP Móvil] Munición y recarga
  private magSize = 24;
  private ammo = 24;
  private reloadTimer = 0;
  private readonly reloadDuration = 1.05;
  private reloadBlend = 0;

  // Weapons & cooldowns
  private fireCooldown = 0;
  private mineCooldown = 0;
  private smokeTimer = 0;
  private netSendTimer = 0;
  private hudSendTimer = 0;
  private ramCooldowns = new Map<string, number>();

  // [PvP Móvil] Pool de trazadoras y bot humanoide 1v1
  private tracerGeo: THREE.BoxGeometry;
  private tracers: TracerVisual[] = [];
  private bot: CombatBot;

  // Camera state
  private titleAngle = 0.5;
  private garageAngle = 0.35;
  private garagePitch = 0.16;
  private garageFocus: 'ninja' | 'vehicle' = 'ninja';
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
  private touch: TouchInputState = {
    throttle: 0,
    steer: 0,
    moveX: 0,
    moveY: 0,
    drift: false,
    boost: false,
    fire: false,
    crouch: false,
    ads: false,
    jump: false,
  };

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

    // Local Player: SIEMPRE inicia a pie con arma lista (vehículo queda estacionado opcional)
    this.localRig = createVehicleRig(this.localConfig, this.textures.contactShadow, false);
    this.maxHp = CHASSIS_CATALOG[this.localConfig.chassis].maxHp;
    this.hp = this.maxHp;
    this.localRig.root.position.set(this.parkedX, this.parkedY, this.parkedZ);
    this.localRig.root.rotation.y = this.parkedYaw;
    this.localRig.root.visible = true;
    this.scene.add(this.localRig.root);

    this.localPilot = createPilotRig(this.localConfig, this.textures.contactShadow, false);
    this.localPilot.root.position.set(this.px, this.py, this.pz);
    this.localPilot.root.rotation.y = this.yaw;
    this.localPilot.root.visible = true;
    this.scene.add(this.localPilot.root);

    // [PvP Móvil] Geometría compartida de trazadoras rápidas
    this.tracerGeo = new THREE.BoxGeometry(0.065, 0.065, 1.0);

    // [PvP Móvil] Bot humanoide 1v1 activo frente al jugador (clan rival carmesí y oro)
    const botCfg: VehicleConfig = {
      ...DEFAULT_VEHICLE_CONFIG,
      paintColor: '#ef4444',
      accentColor: '#fbbf24',
      ninjaSuitColor: '#b91c1c',
      ninjaBeltColor: '#eab308',
      ninjaSkinColor: '#ffd1b3',
      ninjaBladeColor: '#fbbf24',
    };
    const botRig = createPilotRig(botCfg, this.textures.contactShadow, true);
    botRig.root.position.set(0, 0, 10);
    botRig.updateNameplate('VEX [BOT]', 100, 100, false);
    this.scene.add(botRig.root);
    this.bot = {
      rig: botRig,
      x: 0,
      y: 0,
      z: 10,
      vx: 0,
      vz: 0,
      yaw: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      respawnTimer: 0,
      stance: 'stand',
      slideTimer: 0,
      slideCooldown: 1.5,
      strafeSign: 1,
      strafeTimer: 1.2,
      fireCooldown: 0.9,
      weaponKick: 0,
      hitFlash: 0,
      coverMode: false,
      coverX: 0,
      coverZ: 0,
    };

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

  attachNetwork(net: { send: (msg: ClientMessage) => void } | null) {
    this.net = net;
  }

  setLocalProfile(name: string, config: VehicleConfig) {
    this.localName = name;
    const prevMax = this.maxHp;
    this.localConfig = { ...config };
    this.maxHp = CHASSIS_CATALOG[config.chassis].maxHp;
    this.hp = Math.min(this.maxHp, Math.round((this.hp / Math.max(1, prevMax)) * this.maxHp));
    this.localRig.setConfig(config);
    this.localPilot.updatePalette(config);
    this.net?.send({ type: 'update_profile', playerName: name, vehicle: config });
  }

  setViewMode(mode: EngineViewMode) {
    this.viewMode = mode;
    if (mode === 'playing') {
      this.sound.unlock();
      this.localRig.root.visible = this.alive;
      this.localPilot.root.visible = this.alive && this.onFoot;
    } else {
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.sound.updateEngine(0, false, false);
      if (mode === 'garage') {
        if (this.garageFocus === 'ninja') {
          this.localPilot.root.position.set(this.px, this.py, this.pz);
          this.localPilot.root.rotation.set(0, this.yaw, 0);
          this.localPilot.root.visible = true;
          this.localRig.root.visible = false;
        } else {
          this.localRig.root.position.set(this.px, this.py, this.pz);
          this.localRig.root.rotation.set(0, this.yaw, 0);
          this.localRig.root.visible = true;
          this.localPilot.root.visible = false;
        }
      }
    }
  }

  // [Ninja] Alterna el enfoque del Garaje entre el personaje ninja y el vehículo
  setGarageFocus(focus: 'ninja' | 'vehicle') {
    this.garageFocus = focus;
    if (this.viewMode === 'garage') {
      if (focus === 'ninja') {
        this.localPilot.root.position.set(this.px, this.py, this.pz);
        this.localPilot.root.rotation.set(0, this.yaw, 0);
        this.localPilot.root.visible = true;
        this.localRig.root.visible = false;
        this.garageAngle = 0.25;
      } else {
        this.localRig.root.position.set(this.px, this.py, this.pz);
        this.localRig.root.rotation.set(0, this.yaw, 0);
        this.localRig.root.visible = true;
        this.localPilot.root.visible = false;
        this.garageAngle = 0.65;
      }
    }
  }

  setTouchInput(next: Partial<TouchInputState>) {
    this.touch = { ...this.touch, ...next };
    if (next.fire !== undefined) this.sound.unlock();
  }

  // [PvP Móvil] Rotación libre de cámara TPS arrastrando en la mitad derecha de la pantalla
  addLookDelta(dx: number, dy: number) {
    if (this.viewMode !== 'playing') return;
    this.aimDragX += dx;
    this.aimDragY += dy;
  }

  // [PvP Móvil] Recarga manual o automática del cargador
  triggerReload() {
    if (this.viewMode !== 'playing' || !this.alive) return;
    if (this.reloadTimer > 0 || this.ammo >= this.magSize) return;
    this.reloadTimer = this.reloadDuration;
    this.sound.playReload();
  }

  // [PvP Feel] Acciones públicas invocables por teclado o HUD/táctil
  toggleOnFoot() {
    if (this.viewMode !== 'playing' || !this.alive) return;
    this.sound.unlock();
    this.stance = 'stand';
    this.slideTimer = 0;
    this.jumpPendingTimer = 0;
    if (!this.onFoot) {
      // Salir del vehículo estacionado hacia el lado izquierdo
      this.parkedX = this.px;
      this.parkedY = this.py;
      this.parkedZ = this.pz;
      this.parkedYaw = this.yaw;
      this.localRig.root.position.set(this.parkedX, this.parkedY, this.parkedZ);
      this.localRig.root.rotation.set(0, this.parkedYaw, 0);
      this.localRig.boostFlames.forEach((f) => (f.visible = false));
      const sideX = Math.cos(this.yaw);
      const sideZ = -Math.sin(this.yaw);
      this.px += sideX * 2.8;
      this.pz += sideZ * 2.8;
      this.vx *= 0.25;
      this.vz *= 0.25;
      this.onFoot = true;
      this.localPilot.root.visible = true;
    } else {
      // Volver al vehículo
      this.onFoot = false;
      this.localPilot.root.visible = false;
      this.localRig.root.visible = true;
      this.px = this.parkedX;
      this.py = this.parkedY;
      this.pz = this.parkedZ;
      this.yaw = this.parkedYaw;
      this.vx = 0;
      this.vz = 0;
    }
  }

  toggleAds() {
    if (this.viewMode !== 'playing') return;
    this.adsToggle = !this.adsToggle;
  }

  triggerSlide() {
    if (this.viewMode !== 'playing' || !this.alive) return;
    this.sound.unlock();
    this.attemptSlide(true);
  }

  triggerJump() {
    if (this.viewMode !== 'playing' || !this.alive) return;
    this.sound.unlock();
    this.attemptJump();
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
    this.camPitch = 0.04;
    this.hp = this.maxHp;
    this.nitro = 100;
    this.alive = true;
    this.localRespawnTimer = 0;
    this.ammo = this.magSize;
    this.reloadTimer = 0;
    // [PvP Móvil] Reaparecer siempre a pie con el arma lista
    this.onFoot = true;
    this.stance = 'stand';
    this.slideTimer = 0;
    this.localRig.root.position.set(this.parkedX, this.parkedY, this.parkedZ);
    this.localRig.root.rotation.set(0, this.parkedYaw, 0);
    this.localRig.root.visible = true;
    this.localPilot.root.visible = true;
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
        this.scene.remove(actor.pilotRig.root);
        actor.pilotRig.dispose();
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
        this.sound.playHitmarker(msg.killed);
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
      this.scene.remove(rm.pilotRig.root);
      rm.pilotRig.dispose();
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
        this.localPilot.root.visible = this.alive && this.onFoot && this.viewMode === 'playing';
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
          this.ammo = this.magSize;
          this.reloadTimer = 0;
          // [PvP Móvil] Reaparecer siempre a pie con arma lista
          this.onFoot = true;
          this.stance = 'stand';
          this.slideTimer = 0;
          this.localPilot.root.visible = true;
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
        const pilotRig = createPilotRig(p.vehicle, this.textures.contactShadow, true);
        pilotRig.root.visible = Boolean(p.onFoot);
        pilotRig.root.position.set(p.x, p.y, p.z);
        this.scene.add(pilotRig.root);
        actor = {
          rig,
          pilotRig,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          targetPitch: p.pitch,
          targetRoll: p.roll,
          targetSteer: p.steer,
          speed: p.speed,
          boostActive: p.boostActive,
          onFoot: Boolean(p.onFoot),
          stance: p.stance ?? 'stand',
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
          actor.pilotRig.updatePalette(p.vehicle);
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
        actor.onFoot = Boolean(p.onFoot);
        actor.stance = p.stance ?? 'stand';
        actor.alive = p.alive;
        actor.hp = p.hp;
        actor.maxHp = p.maxHp;
        actor.name = p.name;
      }
      actor.rig.updateNameplate(p.name, p.hp, p.maxHp, false);
      actor.pilotRig.updateNameplate(p.name, p.hp, p.maxHp, false);
    }

    for (const [id, rm] of this.remotes.entries()) {
      if (!seen.has(id)) {
        this.scene.remove(rm.rig.root);
        rm.rig.dispose();
        this.scene.remove(rm.pilotRig.root);
        rm.pilotRig.dispose();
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

  // [PvP Móvil] Spawnea una trazadora brillante instantánea entre dos puntos 3D
  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex = 0xfef08a, duration = 0.11) {
    const dist = from.distanceTo(to);
    if (dist < 0.1) return;
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.scale.set(1, 1, dist);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.tracers.push({ mesh, mat, life: duration, maxLife: duration });
    if (this.tracers.length > 28) {
      const old = this.tracers.shift()!;
      this.scene.remove(old.mesh);
      old.mat.dispose();
    }
  }

  // [PvP Móvil] Intersección rápida rayo vs cilindro (bot humanoide) y cajas de edificios
  private traceShot(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    let bestT = maxDist;
    let hitBot = false;

    // Cobertura / edificios
    for (const c of BUILDING_COLLIDERS) {
      const tMinX = dir.x !== 0 ? (c.minX - origin.x) / dir.x : -Infinity;
      const tMaxX = dir.x !== 0 ? (c.maxX - origin.x) / dir.x : Infinity;
      const tx1 = Math.min(tMinX, tMaxX);
      const tx2 = Math.max(tMinX, tMaxX);

      const tMinY = dir.y !== 0 ? (0 - origin.y) / dir.y : -Infinity;
      const tMaxY = dir.y !== 0 ? (c.maxY - origin.y) / dir.y : Infinity;
      const ty1 = Math.min(tMinY, tMaxY);
      const ty2 = Math.max(tMinY, tMaxY);

      const tMinZ = dir.z !== 0 ? (c.minZ - origin.z) / dir.z : -Infinity;
      const tMaxZ = dir.z !== 0 ? (c.maxZ - origin.z) / dir.z : Infinity;
      const tz1 = Math.min(tMinZ, tMaxZ);
      const tz2 = Math.max(tMinZ, tMaxZ);

      const tEnter = Math.max(tx1, ty1, tz1);
      const tExit = Math.min(tx2, ty2, tz2);
      if (tEnter > 0.2 && tEnter <= tExit && tEnter < bestT) {
        bestT = tEnter;
      }
    }

    // Suelo
    if (dir.y < -0.001) {
      const tGround = (0 - origin.y) / dir.y;
      if (tGround > 0.2 && tGround < bestT) {
        bestT = tGround;
      }
    }

    // Bot humanoide (cápsula vertical generosa para game feel móvil)
    if (this.bot.alive) {
      const bx = this.bot.x - origin.x;
      const bz = this.bot.z - origin.z;
      const horizLenSq = dir.x * dir.x + dir.z * dir.z;
      if (horizLenSq > 0.0001) {
        const tClosest = (bx * dir.x + bz * dir.z) / horizLenSq;
        if (tClosest > 0.4 && tClosest < bestT) {
          const hx = origin.x + dir.x * tClosest;
          const hy = origin.y + dir.y * tClosest;
          const hz = origin.z + dir.z * tClosest;
          const distXZ = Math.hypot(hx - this.bot.x, hz - this.bot.z);
          const maxH = this.bot.stance === 'slide' ? 1.15 : this.bot.stance === 'crouch' ? 1.45 : 2.15;
          if (distXZ < 0.92 && hy >= this.bot.y - 0.1 && hy <= this.bot.y + maxH) {
            bestT = tClosest;
            hitBot = true;
          }
        }
      }
    }

    return { dist: bestT, hitBot };
  }

  private firePrimary() {
    if (!this.alive || this.fireCooldown > 0 || this.reloadTimer > 0) return;
    if (this.ammo <= 0) {
      this.triggerReload();
      return;
    }

    const spec = WEAPON_CATALOG[this.localConfig.weapon];
    this.fireCooldown = Math.min(spec.cooldown, this.onFoot ? 0.14 : spec.cooldown);
    this.ammo = Math.max(0, this.ammo - 1);
    if (this.ammo === 0) {
      this.reloadTimer = this.reloadDuration;
    }

    if (this.onFoot) {
      this.localPilot.muzzlePoint.getWorldPosition(_v1);
      this.localPilot.triggerMuzzleFlash();
    } else {
      this.localRig.muzzlePoint.getWorldPosition(_v1);
    }

    // [PvP Móvil] Apuntado exacto al centro de la mira (cámara TPS) con dispersión mínima en ADS
    const camDir = _v2;
    this.camera.getWorldDirection(camDir);
    const spread = this.adsBlend > 0.5 ? 0.004 : 0.018;
    camDir.x += (Math.random() - 0.5) * spread;
    camDir.y += (Math.random() - 0.5) * spread * 0.7;
    camDir.z += (Math.random() - 0.5) * spread;
    camDir.normalize();

    const aimTarget = _v3.copy(this.camera.position).addScaledVector(camDir, 95);
    const rayDir = aimTarget.clone().sub(_v1).normalize();
    const trace = this.traceShot(this.camera.position, camDir, 95);
    const hitPoint = this.camera.position.clone().addScaledVector(camDir, trace.dist);

    this.sound.playShot(this.onFoot ? 'autocannon' : this.localConfig.weapon);
    this.particles.spawnSparks(_v1.x, _v1.y, _v1.z, 4, 0xfef08a);
    this.spawnTracer(_v1, hitPoint, this.adsBlend > 0.5 ? 0x7dd3fc : 0xfef08a, 0.1);

    if (trace.hitBot && this.bot.alive) {
      const headshot = hitPoint.y > this.bot.y + 1.45;
      const dmg = headshot ? 34 : 22;
      this.bot.hp -= dmg;
      this.bot.hitFlash = 1.0;
      this.hitmarker = this.bot.hp <= 0 ? 0.42 : 0.2;
      this.particles.spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, headshot ? 12 : 8, headshot ? 0xff4500 : 0xfbbf24);
      this.sound.playHitmarker(headshot);
      if (this.bot.hp <= 0) {
        this.bot.alive = false;
        this.bot.respawnTimer = 2.6;
        this.bot.rig.root.visible = false;
        this.kills += 1;
        this.score += 100;
        this.hitstopTimer = 0.04;
        this.cameraShake = Math.max(this.cameraShake, 0.45);
        this.particles.spawnExplosion(this.bot.x, this.bot.y + 1.0, this.bot.z, 5.5);
        this.sound.playExplosion(0.75);
        this.sound.playPickup(true);
      } else {
        this.bot.rig.updateNameplate('VEX [BOT]', Math.max(0, this.bot.hp), this.bot.maxHp, false);
      }
    } else if (trace.dist < 94) {
      // Chispas de impacto inmediatas en pared o suelo
      this.particles.spawnSparks(hitPoint.x, hitPoint.y, hitPoint.z, 5, 0xfde047);
    }

    // [PvP Feel] Retroceso visual (kickback) en arma/brazos/torreta + cámara amortiguada
    const recoilScale = this.localConfig.weapon === 'autocannon' ? 0.52 : this.localConfig.weapon === 'rockets' ? 0.9 : 1.05;
    const adsDamp = this.adsBlend > 0.5 ? 0.58 : 1.0;
    this.weaponKick = Math.min(1.0, this.weaponKick + recoilScale * 0.85);
    this.camRecoilPitch = Math.min(0.11, this.camRecoilPitch + 0.022 * recoilScale * adsDamp);
    this.camRecoilYaw += (Math.random() - 0.5) * 0.014 * recoilScale * adsDamp;
    this.cameraShake = Math.max(this.cameraShake, 0.05 * recoilScale);
    this.squashY = Math.min(this.squashY, 0.96);

    this.net?.send({
      type: 'fire',
      weapon: this.localConfig.weapon,
      x: _v1.x,
      y: _v1.y,
      z: _v1.z,
      dx: rayDir.x,
      dy: rayDir.y,
      dz: rayDir.z,
    });
  }

  // [PvP Móvil] Impulso de Slide más rápido y enérgico en dirección actual del movimiento
  private attemptSlide(allowFromTouch = false) {
    if (!this.grounded || this.slideCooldown > 0 || this.slideTimer > 0) return;
    const minSpeed = this.onFoot ? 3.5 : 10;
    if (this.speed < minSpeed && !allowFromTouch) return;

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const len = Math.max(0.01, Math.hypot(this.vx, this.vz));
    if (this.speed > 2.2) {
      this.slideDirX = this.vx / len;
      this.slideDirZ = this.vz / len;
    } else {
      this.slideDirX = fx;
      this.slideDirZ = fz;
    }

    const impulse = this.onFoot ? 26.5 : 13;
    this.vx = this.slideDirX * Math.max(this.speed + impulse * 0.45, impulse);
    this.vz = this.slideDirZ * Math.max(this.speed + impulse * 0.45, impulse);
    this.slideTimer = this.onFoot ? 0.54 : 0.42;
    this.slideCooldown = this.slideCooldownMax;
    this.stance = 'slide';
    this.sound.playSlide();
    this.particles.spawnSmoke(this.px, this.py + 0.18, this.pz, 0.6, 0xdbe4ee);
  }

  // [PvP Feel] Salto con leve anticipación antes del despegue
  private attemptJump() {
    if (!this.grounded || this.jumpPendingTimer > 0) return;
    this.jumpPendingTimer = 0.075; // ligera anticipación al despegar
    this.jumpAnticipation = 1.0;
    if (this.slideTimer > 0) {
      // Jump-cancel fuera del slide para fluidez competitiva
      this.slideTimer = 0;
      this.stance = 'stand';
    }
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
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    this.hitmarker = Math.max(0, this.hitmarker - dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.6);

    // [PvP Feel] Amortiguación de retroceso, flexión de aterrizaje y transición ADS
    this.squashY = THREE.MathUtils.damp(this.squashY, 1, 14, dt);
    this.weaponKick = THREE.MathUtils.damp(this.weaponKick, 0, 14, dt);
    this.camRecoilPitch = THREE.MathUtils.damp(this.camRecoilPitch, 0, 11, dt);
    this.camRecoilYaw = THREE.MathUtils.damp(this.camRecoilYaw, 0, 11, dt);
    this.jumpAnticipation = THREE.MathUtils.damp(this.jumpAnticipation, 0, 16, dt);
    this.landingFlex = THREE.MathUtils.damp(this.landingFlex, 0, 10, dt);
    this.camLandDip = THREE.MathUtils.damp(this.camLandDip, 0, 9.5, dt);

    const adsHeld = this.adsToggle || this.mouseAdsHeld || this.touch.ads;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, adsHeld ? 1 : 0, 12, dt);

    for (const [k, v] of this.ramCooldowns.entries()) {
      if (v - dt <= 0) this.ramCooldowns.delete(k);
      else this.ramCooldowns.set(k, v - dt);
    }

    // [PvP Móvil] Progreso de recarga y respawn local tras baja del bot
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammo = this.magSize;
      }
    }
    this.reloadBlend = THREE.MathUtils.damp(this.reloadBlend, this.reloadTimer > 0 ? 1 : 0, 14, dt);

    if (this.localRespawnTimer > 0) {
      this.localRespawnTimer -= dt;
      this.respawnTimer = Math.max(0, this.localRespawnTimer);
      if (this.localRespawnTimer <= 0) {
        this.triggerRespawn();
      }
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

    const crouchHeld = this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.touch.crouch;
    const crouchJustPressed = crouchHeld && !this.prevCrouchHeld;
    this.prevCrouchHeld = crouchHeld;

    const jumpHeld = this.onFoot
      ? this.keys.has('Space') || this.touch.jump
      : this.keys.has('KeyV') || this.touch.jump;
    const jumpJustPressed = jumpHeld && !this.prevJumpHeld;
    this.prevJumpHeld = jumpHeld;

    if (jumpJustPressed) {
      this.attemptJump();
    }

    if (crouchJustPressed) {
      this.attemptSlide(false);
    }

    // Ejecutar impulso de salto tras la breve anticipación
    if (this.jumpPendingTimer > 0) {
      this.jumpPendingTimer -= dt;
      if (this.jumpPendingTimer <= 0 && this.grounded) {
        this.grounded = false;
        this.vy = this.onFoot ? 12.6 : 11.2;
        this.airPeakY = this.py;
        this.squashY = 1.1; // leve estiramiento al despegar
        this.sound.playJump();
      }
    }

    // Slide activo y estado crouch
    if (this.slideTimer > 0) {
      this.slideTimer -= dt;
      this.stance = 'slide';
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.05;
        this.particles.spawnSmoke(this.px, this.py + 0.16, this.pz, 0.36, 0xe2e8f0);
      }
      if (this.slideTimer <= 0) {
        this.stance = crouchHeld ? 'crouch' : 'stand';
      }
    } else {
      this.stance = crouchHeld && this.grounded ? 'crouch' : 'stand';
    }

    // Sensibilidad de mira libre (arrastre en mitad derecha o ratón) reducida en ADS
    const adsSensMult = THREE.MathUtils.lerp(1.0, 0.45, this.adsBlend);
    if (this.aimDragX !== 0 || this.aimDragY !== 0) {
      this.yaw -= this.aimDragX * 0.0052 * adsSensMult;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch - this.aimDragY * 0.004 * adsSensMult,
        -0.48,
        0.58
      );
      this.aimDragX = 0;
      this.aimDragY = 0;
    }

    // Fire continuous
    const wantFire = this.mouseFireHeld || this.keys.has('KeyF') || this.keys.has('KeyJ') || this.touch.fire;
    if (wantFire) {
      this.firePrimary();
    }

    // [PvP Móvil] Movimiento 360° real relativo a la cámara (joystick virtual + WASD strafe)
    if (this.onFoot) {
      this.boostActive = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.boost) && this.stance === 'stand';
      this.nitro = Math.min(100, this.nitro + 14 * dt);

      const moveSpeedBase = this.stance === 'crouch' ? 8.8 : this.boostActive ? 19.2 : 14.8;
      const adsMoveMult = THREE.MathUtils.lerp(1.0, 0.72, this.adsBlend);
      const maxFootSpd = moveSpeedBase * adsMoveMult;

      // Combinar joystick analógico (moveX/moveY) con teclado WASD
      let moveForward = throttle + this.touch.moveY;
      let moveStrafe = -steerIn + this.touch.moveX; // -1 izq, +1 der
      const mag = Math.hypot(moveForward, moveStrafe);
      if (mag > 1) {
        moveForward /= mag;
        moveStrafe /= mag;
      }

      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const rightX = -Math.cos(this.yaw);
      const rightZ = Math.sin(this.yaw);

      if (this.slideTimer > 0) {
        // Durante el slide mantiene fuerte impulso y decae suave
        this.vx *= Math.exp(-1.95 * dt);
        this.vz *= Math.exp(-1.95 * dt);
      } else {
        const targetVx = (fwdX * moveForward + rightX * moveStrafe) * maxFootSpd;
        const targetVz = (fwdZ * moveForward + rightZ * moveStrafe) * maxFootSpd;
        const accelLambda = this.grounded ? (mag > 0.05 ? 16.5 : 18.0) : 5.2;
        this.vx = THREE.MathUtils.damp(this.vx, targetVx, accelLambda, dt);
        this.vz = THREE.MathUtils.damp(this.vz, targetVz, accelLambda, dt);
      }

      const prevY = this.py;
      this.px += this.vx * dt;
      this.pz += this.vz * dt;
      const ground = sampleGroundHeight(this.px, this.pz);

      if (this.grounded) {
        if (ground.height < prevY - 0.55) {
          this.grounded = false;
          this.airPeakY = this.py;
        } else {
          this.py = ground.height;
          this.vy = 0;
        }
      } else {
        this.vy -= 29 * dt;
        this.py += this.vy * dt;
        if (this.py > this.airPeakY) this.airPeakY = this.py;
        if (this.py <= ground.height) {
          const fallHeight = Math.max(0, this.airPeakY - ground.height);
          const impact = THREE.MathUtils.clamp((Math.abs(this.vy) + fallHeight * 1.6) / 24, 0.12, 1.0);
          this.landingFlex = impact;
          this.camLandDip = impact * 0.65;
          this.particles.spawnSmoke(this.px, ground.height + 0.15, this.pz, 0.35 + impact * 0.3, 0xdbe4ee);
          this.sound.playImpact(impact * 0.35);
          this.py = ground.height;
          this.vy = 0;
          this.grounded = true;
        }
      }

      this.speed = Math.hypot(this.vx, this.vz);
      this.sound.updateEngine(0, false, false);
      this.applyArenaCollisions(0.65);

      // Animar piloto articulado local
      this.localPilot.root.position.set(this.px, this.py, this.pz);
      this.localPilot.root.rotation.order = 'YXZ';
      this.localPilot.root.rotation.set(0, this.yaw, 0);
      this.localPilot.root.visible = true;
      this.localPilot.animate({
        dt,
        speed: this.speed,
        grounded: this.grounded,
        vy: this.vy,
        stance: this.stance,
        adsBlend: this.adsBlend,
        weaponKick: this.weaponKick,
        jumpAnticipation: this.jumpAnticipation,
        landingFlex: this.landingFlex,
        strafeRatio: moveStrafe,
        hitFlash: this.hitFlash,
        reloadBlend: this.reloadBlend,
      });

      this.sunLight.position.set(this.px + 54, 72, this.pz + 42);
      this.sunLight.target.position.set(this.px, 0, this.pz);
      this.sendNetState(dt);
      return;
    }

    // ---- MODO VEHÍCULO (con inercia suave, power-slide, salto con flexión y kickback de torreta) ----
    const drifting = this.keys.has('Space') || this.touch.drift;
    const wantBoost = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.boost) && this.nitro > 2;
    this.boostActive = wantBoost && (throttle >= 0 || Math.hypot(this.vx, this.vz) > 4);

    if (this.boostActive) {
      this.nitro = Math.max(0, this.nitro - 28 * dt);
    } else {
      this.nitro = Math.min(100, this.nitro + 12 * dt);
    }

    // Smooth steering angle with ADS precision reduction
    this.steer = THREE.MathUtils.damp(this.steer, steerIn * adsSensMult, 12, dt);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let forwardVel = this.vx * fwdX + this.vz * fwdZ;
    let lateralVel = this.vx * rightX + this.vz * rightZ;

    // [PvP Feel] Inercia suave al acelerar, frenar y cambiar dirección
    const boostMult = this.boostActive ? 1.48 : 1.0;
    const maxSpd = stats.maxSpeed * boostMult * THREE.MathUtils.lerp(1.0, 0.78, this.adsBlend);
    if (this.grounded) {
      const targetFwd =
        throttle > 0 ? throttle * maxSpd : throttle < 0 ? throttle * stats.maxSpeed * 0.45 : 0;
      const changingDir = throttle !== 0 && Math.sign(throttle) !== Math.sign(forwardVel) && Math.abs(forwardVel) > 2;
      const fwdLambda = throttle === 0 ? 2.4 : changingDir ? 5.8 : (stats.accel / 20) * (this.boostActive ? 1.35 : 1.0);
      forwardVel = THREE.MathUtils.damp(forwardVel, targetFwd, fwdLambda, dt);
      if (this.boostActive) forwardVel = Math.min(maxSpd, forwardVel + 14 * dt);

      const speedTurnFactor = Math.min(1, Math.abs(forwardVel) / 6.5);
      const revSign = forwardVel >= -0.4 ? 1 : -1;
      const driftTurn = drifting || this.stance === 'slide' ? 1.4 : 1.0;
      this.yaw += this.steer * stats.turnSpeed * driftTurn * speedTurnFactor * revSign * dt;

      const grip = this.stance === 'slide' ? 1.9 : drifting ? 2.2 : 9.4;
      lateralVel *= Math.exp(-grip * dt);

      this.smokeTimer -= dt;
      if (((drifting || this.stance === 'slide') && Math.abs(forwardVel) > 10 && Math.abs(this.steer) > 0.2) || (this.boostActive && Math.abs(forwardVel) > 14)) {
        if (this.smokeTimer <= 0) {
          this.smokeTimer = 0.045;
          const bx = this.px - fwdX * 1.75;
          const bz = this.pz - fwdZ * 1.75;
          this.particles.spawnSmoke(bx, this.py + 0.28, bz, drifting ? 0.58 : 0.4, drifting ? 0xdbe4ee : 0xfed7aa);
        }
      }
    } else {
      this.yaw += this.steer * 0.95 * dt;
    }

    const nfx = Math.sin(this.yaw);
    const nfz = Math.cos(this.yaw);
    const nrx = Math.cos(this.yaw);
    const nrz = -Math.sin(this.yaw);
    this.vx = nfx * forwardVel + nrx * lateralVel;
    this.vz = nfz * forwardVel + nrz * lateralVel;

    const prevY = this.py;
    this.px += this.vx * dt;
    this.pz += this.vz * dt;

    const ground = sampleGroundHeight(this.px, this.pz);
    const gravity = 30;

    if (this.grounded) {
      if (ground.height < prevY - 0.55 && Math.abs(forwardVel) > 12) {
        this.grounded = false;
        this.airPeakY = this.py;
        this.vy = Math.max(5.5, Math.abs(forwardVel) * 0.34);
      } else {
        this.py = ground.height;
        this.vy = 0;
        const slidePitch = this.stance === 'slide' ? 0.06 : 0;
        const targetPitch = (ground.onRamp ? -ground.slopePitch * 0.85 : 0) + slidePitch;
        this.pitch = THREE.MathUtils.damp(this.pitch, targetPitch, 10, dt);
      }
    } else {
      this.vy -= gravity * dt;
      this.py += this.vy * dt;
      if (this.py > this.airPeakY) this.airPeakY = this.py;
      this.pitch = THREE.MathUtils.damp(this.pitch, THREE.MathUtils.clamp(-this.vy * 0.025, -0.35, 0.35), 6, dt);
      if (this.py <= ground.height) {
        this.py = ground.height;
        const fallHeight = Math.max(0, this.airPeakY - ground.height);
        const impact = THREE.MathUtils.clamp((Math.abs(this.vy) + fallHeight * 1.4) / 26, 0, 1);
        if (impact > 0.25) {
          this.squashY = 1 - impact * 0.2;
          this.landingFlex = impact;
          this.camLandDip = impact * 0.55;
          this.cameraShake = Math.max(this.cameraShake, impact * 0.42);
          this.sound.playImpact(impact * 0.48);
          this.particles.spawnSmoke(this.px, this.py + 0.2, this.pz, 0.55 + impact * 0.3, 0xcbd5e1);
        }
        this.vy = 0;
        this.grounded = true;
      }
    }

    const targetRoll = THREE.MathUtils.clamp(lateralVel * 0.02 + this.steer * Math.min(1, Math.abs(forwardVel) / 25) * -0.07, -0.14, 0.14);
    this.roll = THREE.MathUtils.damp(this.roll, targetRoll, 9, dt);

    const carR = stats.radius;
    this.applyArenaCollisions(carR);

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

    this.sound.updateEngine(this.speed / stats.maxSpeed, this.boostActive, true);

    // Sync local rig visual transform + [PvP Feel] suspensión baja en slide/anticipación + kickback torreta
    const crouchDrop = this.stance === 'slide' ? 0.16 : this.stance === 'crouch' ? 0.1 : 0;
    const totalSquash = THREE.MathUtils.clamp(
      this.squashY - this.jumpAnticipation * 0.08 - crouchDrop,
      0.72,
      1.12
    );
    this.localRig.root.position.set(this.px, this.py, this.pz);
    this.localRig.root.rotation.order = 'YXZ';
    this.localRig.root.rotation.set(this.pitch, this.yaw, this.roll);
    this.localRig.bodyGroup.scale.set(1 + (1 - totalSquash) * 0.25, totalSquash, 1 + (1 - totalSquash) * 0.12);
    this.localRig.weaponTurret.position.z =
      (this.localConfig.chassis === 'titan' ? 0.15 : -0.18) - this.weaponKick * 0.24;
    this.localRig.weaponTurret.rotation.x = -this.weaponKick * 0.16;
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

    this.sunLight.position.set(this.px + 54, 72, this.pz + 42);
    this.sunLight.target.position.set(this.px, 0, this.pz);

    this.sendNetState(dt);
  }

  private applyArenaCollisions(radius: number) {
    for (const c of BUILDING_COLLIDERS) {
      const closestX = Math.max(c.minX, Math.min(this.px, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(this.pz, c.maxZ));
      const dx = this.px - closestX;
      const dz = this.pz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius && this.py < c.maxY) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        const pen = radius - dist;
        this.px += nx * pen;
        this.pz += nz * pen;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          this.vx -= nx * vn * 1.45;
          this.vz -= nz * vn * 1.45;
          if (Math.abs(vn) > 7 && !this.onFoot) {
            this.particles.spawnSparks(closestX, this.py + 0.8, closestZ, 6, 0xfbbf24);
            this.sound.playImpact(Math.min(1, Math.abs(vn) / 28));
            this.cameraShake = Math.max(this.cameraShake, Math.min(0.45, Math.abs(vn) * 0.014));
          }
        }
      }
    }

    const wallLim = ARENA_HALF_SIZE - radius - 1.2;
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

    // Pickup claims
    for (const [pid, pk] of this.pickups.entries()) {
      if (!pk.active) continue;
      if (Math.hypot(this.px - pk.group.position.x, this.pz - pk.group.position.z) < 3.4) {
        pk.active = false;
        pk.group.visible = false;
        this.net?.send({ type: 'pickup_claim', pickupId: pid });
      }
    }
  }

  private sendNetState(dt: number) {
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
        onFoot: this.onFoot,
        stance: this.stance,
      });
    }
  }

  private updateEntities(dt: number) {
    // Interpolate remote players (vehículo o piloto articulado con animaciones sincronizadas)
    for (const rm of this.remotes.values()) {
      rm.rig.root.visible = rm.alive && !rm.onFoot;
      rm.pilotRig.root.visible = rm.alive && rm.onFoot;
      if (!rm.alive) continue;

      if (rm.onFoot) {
        rm.pilotRig.root.position.x = THREE.MathUtils.damp(rm.pilotRig.root.position.x, rm.targetX, 12, dt);
        rm.pilotRig.root.position.y = THREE.MathUtils.damp(rm.pilotRig.root.position.y, rm.targetY, 12, dt);
        rm.pilotRig.root.position.z = THREE.MathUtils.damp(rm.pilotRig.root.position.z, rm.targetZ, 12, dt);
        rm.pilotRig.root.rotation.y = dampAngle(rm.pilotRig.root.rotation.y, rm.targetYaw, 12, dt);
        rm.hitFlash = Math.max(0, rm.hitFlash - dt * 2.5);
        rm.pilotRig.animate({
          dt,
          speed: rm.speed,
          grounded: rm.targetY < 0.35,
          vy: 0,
          stance: rm.stance,
          adsBlend: 0,
          weaponKick: 0,
          jumpAnticipation: 0,
          landingFlex: 0,
          strafeRatio: rm.targetSteer,
          hitFlash: rm.hitFlash,
        });
        continue;
      }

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

    // [PvP Móvil] Actualizar trazadoras instantáneas
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.mat.opacity = Math.max(0, (tr.life / tr.maxLife) * 0.95);
      }
    }

    // [PvP Móvil] IA del bot humanoide 1v1 (se mueve, cubre, desliza y dispara)
    this.updateCombatBot(dt);
  }

  private updateCombatBot(dt: number) {
    const b = this.bot;
    b.hitFlash = Math.max(0, b.hitFlash - dt * 3.2);
    b.weaponKick = THREE.MathUtils.damp(b.weaponKick, 0, 14, dt);
    b.slideCooldown = Math.max(0, b.slideCooldown - dt);

    if (!b.alive) {
      b.respawnTimer -= dt;
      if (b.respawnTimer <= 0) {
        // Reaparecer en un flanco visible lejos del jugador
        const angle = Math.random() * Math.PI * 2;
        b.x = THREE.MathUtils.clamp(this.px + Math.cos(angle) * 24, -ARENA_HALF_SIZE + 14, ARENA_HALF_SIZE - 14);
        b.z = THREE.MathUtils.clamp(this.pz + Math.sin(angle) * 24, -ARENA_HALF_SIZE + 14, ARENA_HALF_SIZE - 14);
        b.y = sampleGroundHeight(b.x, b.z).height;
        b.vx = 0;
        b.vz = 0;
        b.hp = b.maxHp;
        b.alive = true;
        b.stance = 'stand';
        b.coverMode = false;
        b.fireCooldown = 1.1;
        b.rig.root.visible = true;
        b.rig.updateNameplate('VEX [BOT]', b.hp, b.maxHp, false);
      }
      return;
    }

    if (this.viewMode !== 'playing') {
      b.rig.root.position.set(b.x, b.y, b.z);
      b.rig.animate({
        dt,
        speed: 0,
        grounded: true,
        vy: 0,
        stance: 'stand',
        adsBlend: 0.4,
        weaponKick: 0,
        jumpAnticipation: 0,
        landingFlex: 0,
        strafeRatio: 0,
        hitFlash: 0,
      });
      return;
    }

    const toPx = this.px - b.x;
    const toPz = this.pz - b.z;
    const dist = Math.hypot(toPx, toPz) || 0.01;
    const desiredYaw = Math.atan2(toPx, toPz);
    b.yaw = dampAngle(b.yaw, desiredYaw, 8.5, dt);

    // Cambiar de dirección de strafe periódicamente
    b.strafeTimer -= dt;
    if (b.strafeTimer <= 0) {
      b.strafeTimer = 0.85 + Math.random() * 1.1;
      b.strafeSign = Math.random() < 0.5 ? -1 : 1;
      if (b.slideCooldown <= 0 && dist < 28 && dist > 6 && Math.random() < 0.48) {
        b.slideTimer = 0.48;
        b.slideCooldown = 3.2;
        const sx = -toPz / dist;
        const sz = toPx / dist;
        b.vx = sx * b.strafeSign * 21;
        b.vz = sz * b.strafeSign * 21;
        b.stance = 'slide';
        this.particles.spawnSmoke(b.x, b.y + 0.16, b.z, 0.45, 0xdbe4ee);
      }
    }

    // Buscar cobertura cercana cuando baja la vida
    if (b.hp < 45 && !b.coverMode && BUILDING_COLLIDERS.length > 0) {
      let best = BUILDING_COLLIDERS[0];
      let bestD = Infinity;
      for (const c of BUILDING_COLLIDERS) {
        const cx = (c.minX + c.maxX) * 0.5;
        const cz = (c.minZ + c.maxZ) * 0.5;
        const d = Math.hypot(cx - b.x, cz - b.z);
        if (d < bestD && d > 4) {
          bestD = d;
          best = c;
        }
      }
      const cx = (best.minX + best.maxX) * 0.5;
      const cz = (best.minZ + best.maxZ) * 0.5;
      const awayX = cx - this.px;
      const awayZ = cz - this.pz;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      b.coverX = cx + (awayX / awayLen) * ((best.maxX - best.minX) * 0.5 + 2.2);
      b.coverZ = cz + (awayZ / awayLen) * ((best.maxZ - best.minZ) * 0.5 + 2.2);
      b.coverMode = true;
    } else if (b.hp >= 65) {
      b.coverMode = false;
    }

    if (b.slideTimer > 0) {
      b.slideTimer -= dt;
      b.vx *= Math.exp(-2.2 * dt);
      b.vz *= Math.exp(-2.2 * dt);
      b.stance = 'slide';
    } else {
      let moveX = 0;
      let moveZ = 0;
      if (b.coverMode) {
        const dx = b.coverX - b.x;
        const dz = b.coverZ - b.z;
        const cd = Math.hypot(dx, dz) || 1;
        if (cd > 2.2) {
          moveX = dx / cd;
          moveZ = dz / cd;
          b.stance = 'stand';
        } else {
          b.stance = 'crouch';
        }
      } else {
        const nx = toPx / dist;
        const nz = toPz / dist;
        const sx = -nz * b.strafeSign;
        const sz = nx * b.strafeSign;
        const radial = dist > 20 ? 0.85 : dist < 9 ? -0.65 : 0;
        moveX = nx * radial + sx * 0.9;
        moveZ = nz * radial + sz * 0.9;
        const mLen = Math.hypot(moveX, moveZ) || 1;
        moveX /= mLen;
        moveZ /= mLen;
        b.stance = 'stand';
      }
      const botSpd = b.coverMode ? 12.2 : 10.4;
      b.vx = THREE.MathUtils.damp(b.vx, moveX * botSpd, 10, dt);
      b.vz = THREE.MathUtils.damp(b.vz, moveZ * botSpd, 10, dt);
    }

    b.x += b.vx * dt;
    b.z += b.vz * dt;
    // Colisiones simples con edificios y bordes
    for (const c of BUILDING_COLLIDERS) {
      const closestX = Math.max(c.minX, Math.min(b.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(b.z, c.maxZ));
      const dx = b.x - closestX;
      const dz = b.z - closestZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < 0.85 * 0.85) {
        const d = Math.sqrt(dSq) || 0.001;
        b.x += (dx / d) * (0.85 - d);
        b.z += (dz / d) * (0.85 - d);
        b.strafeSign *= -1;
      }
    }
    const lim = ARENA_HALF_SIZE - 2.5;
    b.x = THREE.MathUtils.clamp(b.x, -lim, lim);
    b.z = THREE.MathUtils.clamp(b.z, -lim, lim);
    b.y = sampleGroundHeight(b.x, b.z).height;

    // Disparo del bot con trazadora visible y precisión justa
    b.fireCooldown -= dt;
    if (this.alive && b.fireCooldown <= 0 && dist < 44) {
      b.fireCooldown = 0.58 + Math.random() * 0.48;
      b.rig.muzzlePoint.getWorldPosition(_v1);
      b.rig.triggerMuzzleFlash();
      b.weaponKick = 0.85;
      this.sound.playDistantShot(dist);

      const miss = (Math.random() - 0.5) * (this.stance === 'slide' ? 2.6 : 1.55);
      const targetPt = _v2.set(this.px + miss, this.py + (this.stance === 'slide' ? 0.85 : 1.25), this.pz + miss * 0.8);
      this.spawnTracer(_v1, targetPt, 0xff5a36, 0.13);

      // Probabilidad justa de impacto cuando el jugador no se desliza ni cubre
      const hitChance = this.stance === 'slide' ? 0.18 : 0.36;
      if (Math.random() < hitChance && dist < 36) {
        const botDmg = 6;
        this.hp = Math.max(0, this.hp - botDmg);
        this.hitFlash = 0.25;
        this.cameraShake = Math.max(this.cameraShake, 0.14);
        this.particles.spawnSparks(this.px, this.py + 1.1, this.pz, 4, 0xff6a1a);
        this.sound.playImpact(0.24);
        if (this.hp <= 0) {
          this.alive = false;
          this.deaths += 1;
          this.localRespawnTimer = 1.9;
          this.respawnTimer = 1.9;
          this.particles.spawnExplosion(this.px, this.py + 1.0, this.pz, 5.0);
          this.sound.playExplosion(0.65);
        }
      }
    }

    b.rig.root.position.set(b.x, b.y, b.z);
    b.rig.root.rotation.y = b.yaw;
    b.rig.animate({
      dt,
      speed: Math.hypot(b.vx, b.vz),
      grounded: true,
      vy: 0,
      stance: b.stance,
      adsBlend: 0.75,
      weaponKick: b.weaponKick,
      jumpAnticipation: 0,
      landingFlex: 0,
      strafeRatio: b.strafeSign * 0.65,
      hitFlash: b.hitFlash,
    });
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
      if (!this.isDraggingGarage) this.garageAngle += dt * 0.35;
      const isNinja = this.garageFocus === 'ninja';
      const dist = isNinja ? 3.9 : 7.4;
      const lookY = this.py + (isNinja ? 1.05 : 1.15);
      const cy = lookY + Math.sin(this.garagePitch) * dist;
      const baseAngle = isNinja ? this.yaw + this.garageAngle : this.garageAngle;
      if (isNinja) {
        this.localPilot.animate({
          dt,
          speed: 0,
          grounded: true,
          vy: 0,
          stance: 'stand',
          adsBlend: 0,
          weaponKick: 0,
          jumpAnticipation: 0,
          landingFlex: 0,
          strafeRatio: 0,
          hitFlash: 0,
          reloadBlend: 0,
        });
      }
      _camDesired.set(
        this.px + Math.sin(baseAngle) * Math.cos(this.garagePitch) * dist,
        cy,
        this.pz + Math.cos(baseAngle) * Math.cos(this.garagePitch) * dist
      );
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 7, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 7, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 7, dt);
      _camTarget.set(this.px, lookY, this.pz);
      this.camera.lookAt(_camTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, isNinja ? 44 : 48, 6, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // [PvP Móvil] Cámara TPS centrada y libre en yaw + pitch (arrastre táctil en mitad derecha),
    // hombro derecho en ADS, descenso suave en crouch/slide y retroceso amortiguado.
    const effYaw = this.yaw + this.camRecoilYaw;
    const effPitch = THREE.MathUtils.clamp(this.camPitch + this.camRecoilPitch, -0.48, 0.62);
    const cosP = Math.cos(effPitch);
    const fwdX = Math.sin(effYaw) * cosP;
    const fwdY = Math.sin(effPitch);
    const fwdZ = Math.cos(effYaw) * cosP;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const targetBack = this.onFoot
      ? THREE.MathUtils.lerp(4.4, 2.35, this.adsBlend)
      : THREE.MathUtils.lerp(this.boostActive ? 11.4 : 10.2, 6.2, this.adsBlend);
    const targetShoulder = this.onFoot
      ? THREE.MathUtils.lerp(0.58, 0.88, this.adsBlend)
      : THREE.MathUtils.lerp(0.0, 1.35, this.adsBlend);
    const stanceDrop = this.stance === 'slide' ? -0.9 : this.stance === 'crouch' ? -0.52 : 0;
    const baseHeight = this.onFoot ? THREE.MathUtils.lerp(2.15, 1.7, this.adsBlend) : THREE.MathUtils.lerp(4.65, 2.95, this.adsBlend);
    const targetHeight = baseHeight + stanceDrop * (this.onFoot ? 0.72 : 0.45) - this.camLandDip - this.jumpAnticipation * 0.14;

    this.camBackOffset = THREE.MathUtils.damp(this.camBackOffset, targetBack, 12, dt);
    this.camShoulderOffset = THREE.MathUtils.damp(this.camShoulderOffset, targetShoulder, 13, dt);
    this.camHeightOffset = THREE.MathUtils.damp(this.camHeightOffset, targetHeight, 11.5, dt);

    _camDesired.set(
      this.px - fwdX * this.camBackOffset - rightX * this.camShoulderOffset,
      Math.max(0.85, this.py + this.camHeightOffset - fwdY * this.camBackOffset * 0.75),
      this.pz - fwdZ * this.camBackOffset - rightZ * this.camShoulderOffset
    );
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, 16, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, 15, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, 16, dt);

    let sx = 0;
    let sy = 0;
    if (this.cameraShake > 0.005) {
      sx = (Math.random() - 0.5) * this.cameraShake * 0.7;
      sy = (Math.random() - 0.5) * this.cameraShake * 0.6;
    }

    const lookHeight = this.onFoot
      ? 1.55 + stanceDrop * 0.55 - this.camLandDip * 0.45
      : 1.85 + stanceDrop * 0.25 - this.camLandDip * 0.35;
    _camTarget.set(
      this.px + fwdX * 14 - rightX * this.camShoulderOffset + sx,
      this.py + lookHeight + fwdY * 14 + sy,
      this.pz + fwdZ * 14 - rightZ * this.camShoulderOffset
    );
    this.camera.lookAt(_camTarget);

    const speedFov = this.onFoot ? Math.min(7, this.speed * 0.32) : Math.min(11, this.speed * 0.2);
    const adsFov = this.onFoot ? 44 : 50;
    const targetFov = THREE.MathUtils.lerp(66 + speedFov + (this.boostActive && !this.onFoot ? 4.5 : 0), adsFov, this.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 11, dt);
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
    if (this.bot.alive) {
      const dx = (this.bot.x - this.px) / range;
      const dz = (this.bot.z - this.pz) / range;
      if (Math.hypot(dx, dz) <= 1.0) radar.push({ dx, dz, kind: 'enemy' });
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
      onFoot: this.onFoot,
      stance: this.stance,
      adsActive: this.adsBlend > 0.35,
      slideCooldownRatio: Math.max(0, Math.min(1, this.slideCooldown / this.slideCooldownMax)),
      ammo: this.ammo,
      magSize: this.magSize,
      reloading: this.reloadTimer > 0,
      reloadRatio: this.reloadTimer > 0 ? Math.max(0, Math.min(1, 1 - this.reloadTimer / this.reloadDuration)) : 1,
      botHp: Math.max(0, Math.round(this.bot.hp)),
      botAlive: this.bot.alive,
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
      if (e.code === 'KeyR' && !e.repeat) this.triggerReload();
      if (e.code === 'KeyG' && !e.repeat) this.toggleOnFoot();
      if (e.code === 'KeyQ' && !e.repeat) this.toggleAds();
    }
    this.keys.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private onBlur() {
    this.keys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.isAimDragging = false;
    this.isDraggingGarage = false;
    this.touch = {
      throttle: 0,
      steer: 0,
      moveX: 0,
      moveY: 0,
      drift: false,
      boost: false,
      fire: false,
      crouch: false,
      ads: false,
      jump: false,
    };
  }

  private onMouseDown(e: MouseEvent) {
    if (this.viewMode === 'garage') {
      this.isDraggingGarage = true;
      this.lastPointerX = e.clientX;
      return;
    }
    if (this.viewMode === 'playing') {
      this.sound.unlock();
      if (e.button === 0) {
        this.mouseFireHeld = true;
        this.isAimDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
      if (e.button === 2) {
        this.mouseAdsHeld = true;
        this.isAimDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    }
  }

  private onMouseUp(e?: MouseEvent) {
    if (!e || e.button === 0) this.mouseFireHeld = false;
    if (!e || e.button === 2) this.mouseAdsHeld = false;
    this.isAimDragging = this.mouseFireHeld || this.mouseAdsHeld;
    this.isDraggingGarage = false;
  }

  private onMouseMove(e: MouseEvent) {
    if (this.viewMode === 'garage' && this.isDraggingGarage) {
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.garageAngle -= dx * 0.01;
      return;
    }
    if (this.viewMode === 'playing' && this.isAimDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.aimDragX += dx;
      this.aimDragY += dy;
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
    for (const tr of this.tracers) {
      this.scene.remove(tr.mesh);
      tr.mat.dispose();
    }
    this.tracers = [];
    this.tracerGeo.dispose();
    this.bot.rig.dispose();
    this.localRig.dispose();
    this.localPilot.dispose();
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
