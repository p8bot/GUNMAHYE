/**
 * PlaygroundEngine.ts
 * Motor WebGL (Three.js) limpio centrado en locomoción TPS PvP, combate con colisión real
 * de balas contra muros/coberturas/rampas, escopeta de 7 perdigones y bots de práctica en vivo.
 *
 * Bloques modificados en esta iteración:
 * - Colisión unificada de balas (`weaponSystem.ts`): raycast ordenado contra WORLD_COLLIDERS + RAMPS + bots,
 *   trazadoras recortadas exactamente a `hit.point`, chispas + marcas de impacto (ImpactDecalPool) y
 *   corrección anti-disparo desde atrás de paredes para la cámara TPS.
 * - Arma seleccionable (Carabina / Escopeta / Subfusil) con cargador, recarga, dispersión ADS y retroceso por arma.
 * - BotManager (`botSystem.ts`) en tiempo real controlado desde el Menú de Pausa (`roomConfig`).
 * - Pull-in de cámara TPS cuando un muro queda entre el personaje y la cámara.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from '../audio/SoundEngine';
import { AuraTrailPool, type AuraConfig } from '../effects/auraTrail';
import { BlazeKillEffectPool } from '../effects/blazeKillEffect';
import { ParticlePool } from '../effects/ParticlePool';
import { createProceduralTextures, type ProceduralTexturePack } from '../textures/ProceduralTextures';
import { GRAPHICS_PRESETS, type GraphicsSettings } from './settingsStore';
import {
  ACTIVE_MAP,
  clearGlbMapCollisionData,
  GLB_FLOOR_MIN_Y,
  loadActiveMap,
  setGlbMapCollisionData,
  type MapId,
} from '../world/MapLayout';
import type { LoadedGlbMap } from '../world/glbMapLoader';
import { buildWorld, type WorldRefs } from '../world/WorldBuilder';
import type { PlayerNetState } from '../../shared/protocol';
import { createAnimRig, type AnimRig, type AnimRigColors } from './animRig';
import { AnimStateMachine } from './animStateMachine';
import { BotManager, MAX_PRACTICE_BOTS, type BotBehavior } from './botSystem';
import { applyCharacterAnimState, computeLocalMoveAxes } from './characterAnimController';
import type { LoadedChibiGltf } from './chibiGltfLoader';
import { createDlqZealotInstance, loadDlqZealotTemplate, type DlqZealotInstance } from './dlqZealotWeapon';
import { FirstPersonViewmodel } from './fpViewmodel';
import { GrappleAbility, type GrappleConfig } from './grappleAbility';
import { createKrmBlazeInstance, loadKrmBlazeTemplate, type KrmBlazeInstance } from './krmBlazeWeapon';
import {
  DEFAULT_MOVEMENT_TUNING,
  MovementController,
  type LocomotionIntentState,
  type MovementTuning,
} from './movementController';
import {
  computeDamageAtDistance,
  fireWeaponRaycasts,
  ImpactDecalPool,
  PLAYER_WEAPONS,
  raycastUnified,
  WEAPON_ORDER,
  type BotHitboxTarget,
  type PlayerWeaponId,
} from './weaponSystem';

export type HitmarkerKind = 'none' | 'body' | 'head' | 'kill';
export type AppScreenMode = 'menu' | 'hud_editor' | 'playing' | 'paused';

export interface PlaygroundHudSnapshot {
  fps: number;
  state: LocomotionIntentState;
  speedMs: number;
  grounded: boolean;
  adsActive: boolean;
  sniperScoped: boolean;
  slideCooldownRatio: number;
  hitmarker: number;
  hitmarkerKind: HitmarkerKind;
  weaponId: PlayerWeaponId;
  ammo: number;
  magSize: number;
  reloading: boolean;
  reloadRatio: number;
  kills: number;
  botCount: number;
  botBehavior: BotBehavior;
  showHitboxes: boolean;
  paused: boolean;
  mode: AppScreenMode;
  mapId: MapId;
  grappleEnabled: boolean;
  grappleActive: boolean;
  grappleInRange: boolean;
  grappleCooldownRatio: number;
  grappleCooldownLeft: number;
  grappleIsLedge: boolean;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  spawnProtected: boolean;
  damageDirAngle: number;
  damageDirFlash: number;
  customMapName: string | null;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  radarEnemies: Array<{ x: number; y: number; z: number; kind: 'player' | 'bot' }>;
}

export interface PvpHitEvent {
  targetId: string;
  damage: number;
  headshot: boolean;
  weaponId: PlayerWeaponId;
  ix: number;
  iy: number;
  iz: number;
  fromX: number;
  fromY: number;
  fromZ: number;
}

interface OverheadBar {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  lastKey: string;
  dispose: () => void;
}

function createOverheadBar(): OverheadBar {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 68;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.85, 0.49, 1);
  sprite.position.set(0, 2.38, 0);
  sprite.renderOrder = 20;

  return {
    sprite,
    canvas,
    ctx,
    tex,
    lastKey: '',
    dispose() {
      tex.dispose();
      mat.dispose();
    },
  };
}

function drawOverheadBar(
  bar: OverheadBar,
  name: string,
  hp: number,
  maxHp: number,
  spawnProtected: boolean,
  disconnecting: boolean
) {
  const ratio = Math.max(0, Math.min(1, maxHp > 0 ? hp / maxHp : 0));
  const hpInt = Math.round(hp);
  const key = `${name}|${hpInt}|${maxHp}|${spawnProtected ? 1 : 0}|${disconnecting ? 1 : 0}`;
  if (bar.lastKey === key) return;
  bar.lastKey = key;

  const { ctx, canvas, tex } = bar;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Fondo semitransparente discreto para legibilidad
  ctx.fillStyle = disconnecting ? 'rgba(30, 41, 59, 0.85)' : 'rgba(8, 14, 24, 0.72)';
  ctx.beginPath();
  ctx.roundRect(14, 6, 228, 54, 12);
  ctx.fill();

  // Nombre + estado
  ctx.font = 'bold 21px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = disconnecting
    ? `${name} · ...`
    : spawnProtected
      ? `⛨ ${name}`
      : name;
  ctx.fillStyle = disconnecting ? '#94a3b8' : spawnProtected ? '#7dd3fc' : '#f8fafc';
  ctx.fillText(label.slice(0, 18), 128, 24);

  // Pista de vida
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(26, 40, 204, 12, 6);
  ctx.fill();

  // Color dinámico según vida restante
  const fillCol = disconnecting
    ? '#64748b'
    : ratio > 0.55
      ? '#22c55e'
      : ratio > 0.28
        ? '#f59e0b'
        : '#ef4444';
  if (ratio > 0) {
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    ctx.roundRect(26, 40, Math.max(8, 204 * ratio), 12, 6);
    ctx.fill();
  }

  tex.needsUpdate = true;
}

export interface PlaygroundTouchInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  sprint: boolean;
  fire: boolean;
  slideHeld: boolean;
  ads: boolean;
}

interface Tracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

const _camDesired = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camPivot = new THREE.Vector3();
const _camHeadCenter = new THREE.Vector3();
const _camPullDir = new THREE.Vector3();
const _muzzlePos = new THREE.Vector3();
const _grappleHandPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _spatialVec = new THREE.Vector3();
const _worldUpAxis = new THREE.Vector3(0, 1, 0);
const _remoteCableDir = new THREE.Vector3();
const _remoteMidPt = new THREE.Vector3();
const _remoteQAlign = new THREE.Quaternion();
const _remoteHandPos = new THREE.Vector3();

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

export class PlaygroundEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private textures: ProceduralTexturePack;
  private world: WorldRefs;
  private particles: ParticlePool;
  private auraTrail: AuraTrailPool;
  private blazeKillFx: BlazeKillEffectPool;
  private impactDecals: ImpactDecalPool;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  public readonly sound: SoundEngine;

  // Arquitectura modular
  private movement = new MovementController();
  private animSM = new AnimStateMachine();
  private rig: AnimRig;
  private bots: BotManager;
  private grapple: GrappleAbility;
  private currentMapId: MapId = 'rooftops';

  // Estado explícito de pantalla: SIEMPRE arranca en 'menu' (nunca directo en combate)
  private tuning: MovementTuning = { ...DEFAULT_MOVEMENT_TUNING };
  private graphics: GraphicsSettings = { ...GRAPHICS_PRESETS.medium };
  private shadowsEnabled = true;
  private auraPreviewActive = false;
  private mode: AppScreenMode = 'menu';
  private paused = true;
  private lookSensitivity = 1.0;
  private menuOrbitAngle = 0.42;
  private menuFocusCharacter = false;
  private customGltf: LoadedChibiGltf | null = null;
  private krmBlaze: KrmBlazeInstance | null = null;
  private dlqZealot: DlqZealotInstance | null = null;
  private krmTemplate: THREE.Group | null = null;
  private dlqTemplate: THREE.Group | null = null;
  private fpViewmodel: FirstPersonViewmodel;
  private lastLookDx = 0;
  private lastLookDy = 0;
  private customGlbMap: LoadedGlbMap | null = null;
  private pendingRemoteSkins = new Map<string, LoadedChibiGltf>();
  private onPvpHit: ((ev: PvpHitEvent) => void) | null = null;
  private remoteCableGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6, 1);
  private remoteAnchorGeo = new THREE.OctahedronGeometry(0.16, 0);
  private remoteRigs = new Map<
    string,
    {
      rig: AnimRig;
      animSM: AnimStateMachine;
      bar: OverheadBar;
      auraTrail: AuraTrailPool;
      dlqInst: DlqZealotInstance | null;
      krmInst: KrmBlazeInstance | null;
      grappleCable: THREE.Mesh;
      grappleCableMat: THREE.MeshBasicMaterial;
      grappleAnchorMesh: THREE.Mesh;
      grappleAnchorMat: THREE.MeshBasicMaterial;
      grappleTarget: THREE.Vector3;
      hasGrappleAnchor: boolean;
      grappleElapsed: number;
      prevSliding: boolean;
      prevGrounded: boolean;
      customSkin: LoadedChibiGltf | null;
      name: string;
      hp: number;
      maxHp: number;
      alive: boolean;
      spawnProtected: boolean;
      disconnecting: boolean;
      targetX: number;
      targetY: number;
      targetZ: number;
      targetVx: number;
      targetVy: number;
      targetVz: number;
      targetYaw: number;
      targetPitch: number;
      curYaw: number;
      moveYaw: number;
      animState: LocomotionIntentState;
      weaponId: PlayerWeaponId;
      isGrounded: boolean;
      isAiming: boolean;
      isReloading: boolean;
      isGrappling: boolean;
      lastFirePulse: number;
      recoilImpulse: number;
      packetAge: number;
      stride: number;
    }
  >();

  // Estado propio de combate PvP (vida, respawn y protección breve)
  private selfHp = 100;
  private selfMaxHp = 100;
  private selfAlive = true;
  private selfRespawnTimer = 0;
  private spawnProtectTimer = 0;
  private damageDirAngle = 0;
  private damageDirFlash = 0;
  private lastServerHp = 100;
  private lastServerAlive = true;

  // Sistema de armas
  private weaponId: PlayerWeaponId = 'rifle';
  private ammoByWeapon: Record<PlayerWeaponId, number> = {
    rifle: PLAYER_WEAPONS.rifle.magSize,
    shotgun: PLAYER_WEAPONS.shotgun.magSize,
    smg: PLAYER_WEAPONS.smg.magSize,
  };
  private reloadTimer = 0;
  private fireCooldown = 0;
  private firePulse = 0;
  private kills = 0;
  private lastMoveState: LocomotionIntentState = 'idle';
  private lastGrounded = true;
  private lastSlideCooldownRatio = 0;

  // Estado de cámara y overlays
  private aimYaw = Math.PI;
  private aimPitch = 0.05;
  private camBack = 4.35;
  private camShoulder = 0.62;
  private camHeight = 2.0;
  private camRoll = 0;
  private camLandDip = 0;
  private camBobPhase = 0;
  private camShake = 0;
  private fovKick = 0;
  private adsBlend = 0;
  private adsToggle = false;
  private mouseAdsHeld = false;
  private mouseFireHeld = false;
  private isDragging = false;
  private lastX = 0;
  private lastY = 0;

  // Capas aditivas Hit / Recoil
  private recoilImpulse = 0;
  private recoilPitch = 0;
  private hitImpulse = 0;
  private hitFlash = 0;
  private hitmarker = 0;
  private hitmarkerKind: HitmarkerKind = 'none';
  private dustTimer = 0;

  // Pool reutilizable de trazadoras (zero-GC en ráfagas SMG/Escopeta)
  private tracerGeo = new THREE.BoxGeometry(1.0, 1.0, 1.0);
  private tracerPool: Tracer[] = [];
  private tracers: Tracer[] = [];

  // Entradas y buffers
  private keys = new Set<string>();
  private queuedJump = false;
  private queuedSlide = false;
  private prevSlideHeld = false;
  private touch: PlaygroundTouchInput = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    fire: false,
    slideHeld: false,
    ads: false,
  };

  // Loop & stats
  private onHud: (s: PlaygroundHudSnapshot) => void;
  private frameId = 0;
  private destroyed = false;
  private isSoftwareGl: boolean;
  private lastTime = performance.now();
  private fpsFrames = 0;
  private fpsAccum = 0;
  private fpsValue = 60;
  private hudTimer = 0;

  // Bound listeners
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseUpBound: (e: MouseEvent) => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onWheelBound: (e: WheelEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;

  constructor(container: HTMLElement, onHud: (snap: PlaygroundHudSnapshot) => void) {
    this.container = container;
    this.onHud = onHud;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.shadowsEnabled = !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c8deee');
    this.scene.fog = new THREE.Fog('#c8deee', 75, 240);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;

    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(this.tuning.baseFov, aspect, 0.08, 680);
    this.fpViewmodel = new FirstPersonViewmodel(this.camera);
    this.scene.add(this.camera);

    // Iluminación ligera: hemisférica + sol 1024x1024 suave
    this.hemiLight = new THREE.HemisphereLight('#c4e2ff', '#7d7468', 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d6', 2.0);
    this.sunLight.position.set(48, 68, 38);
    this.sunLight.castShadow = this.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 190;
    const d = 52;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight('#8ec5f0', 0.55);
    rim.position.set(-40, 28, -36);
    this.scene.add(rim);

    // Arena + coberturas sólidas + marcas de impacto ligeras (inicia en Azoteas)
    const startMap = loadActiveMap(this.currentMapId);
    this.applyMapTheme(startMap);
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildWorld(this.textures, startMap);
    this.scene.add(this.world.root);

    this.particles = new ParticlePool();
    this.scene.add(this.particles.mesh);

    this.auraTrail = new AuraTrailPool(this.scene, '#22d3ee');
    this.blazeKillFx = new BlazeKillEffectPool(this.scene);

    this.impactDecals = new ImpactDecalPool();
    this.scene.add(this.impactDecals.mesh);

    this.sound = new SoundEngine();

    // Personaje articulado (Chibi Ninja personalizable) + habilidad táctica de Gancho independiente
    this.rig = createAnimRig(this.textures.contactShadow);
    this.rig.setWeaponStyle(this.weaponId);
    this.grapple = new GrappleAbility(this.scene);
    this.movement.resetAt(startMap.playerSpawn.x, startMap.playerSpawn.y, startMap.playerSpawn.z, startMap.playerSpawn.yaw);
    this.aimYaw = startMap.playerSpawn.yaw;
    this.rig.root.position.set(this.movement.x, this.movement.y, this.movement.z);
    this.scene.add(this.rig.root);

    // Cargar en segundo plano la skin Glorious Blaze KRM de la escopeta
    void loadKrmBlazeTemplate()
      .then((tpl) => {
        if (this.destroyed) return;
        this.krmTemplate = tpl;
        const inst = createKrmBlazeInstance(tpl);
        this.krmBlaze = inst;
        this.rig.attachKrmBlaze(inst);
        this.fpViewmodel.setKrmTemplate(tpl);
        this.bots.setKrmTemplate(tpl);
        for (const entry of this.remoteRigs.values()) {
          if (!entry.krmInst) {
            entry.krmInst = createKrmBlazeInstance(tpl);
            entry.rig.attachKrmBlaze(entry.krmInst);
          }
        }
      })
      .catch((err) => {
        console.warn('No se pudo cargar glorious_blaze_krm.glb:', err);
      });

    // Cargar en segundo plano la skin DL Q33 - Zealot del Sniper
    void loadDlqZealotTemplate()
      .then((tpl) => {
        if (this.destroyed) return;
        this.dlqTemplate = tpl;
        const inst = createDlqZealotInstance(tpl, true);
        this.dlqZealot = inst;
        this.rig.attachDlqZealot(inst);
        this.fpViewmodel.setDlqTemplate(tpl);
        this.bots.setDlqTemplate(tpl);
        for (const entry of this.remoteRigs.values()) {
          if (!entry.dlqInst) {
            entry.dlqInst = createDlqZealotInstance(tpl, false);
            entry.rig.attachDlqZealot(entry.dlqInst);
          }
        }
      })
      .catch((err) => {
        console.warn('No se pudo cargar dl_q33_-_zealot.glb:', err);
      });

    // Bots de práctica (inicia con 2 bots en modo strafe listos para probar armas, coberturas y gancho)
    this.bots = new BotManager(this.scene, this.textures.contactShadow);
    this.bots.setBehavior('strafe');
    this.bots.setCount(2, this.movement.x, this.movement.z);

    // Listeners
    this.onResizeBound = this.onResize.bind(this);
    this.onKeyDownBound = this.onKeyDown.bind(this);
    this.onKeyUpBound = this.onKeyUp.bind(this);
    this.onBlurBound = this.onBlur.bind(this);
    this.onMouseDownBound = this.onMouseDown.bind(this);
    this.onMouseUpBound = this.onMouseUp.bind(this);
    this.onMouseMoveBound = this.onMouseMove.bind(this);
    this.onWheelBound = this.onWheel.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('wheel', this.onWheelBound, { passive: true });
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNext();
  }

  // ---- Controles públicos de Tuning / Pausa / Bots / Armas ----

  public setTuning(partial: Partial<MovementTuning>) {
    this.tuning = { ...this.tuning, ...partial };
  }

  public setShadows(enabled: boolean) {
    this.graphics = { ...this.graphics, shadows: enabled };
    this.shadowsEnabled = enabled;
    this.renderer.shadowMap.enabled = enabled;
    this.sunLight.castShadow = enabled;
  }

  public applyGraphics(next: GraphicsSettings) {
    this.graphics = { ...next };
    // Escala de resolución dinámica
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const effDpr = this.isSoftwareGl ? 1 : Math.max(0.5, Math.min(2.0, baseDpr * next.resolutionScale));
    this.renderer.setPixelRatio(effDpr);
    this.renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      Math.max(1, this.container.clientHeight || window.innerHeight)
    );

    // Sombras y resolución de shadow map
    this.shadowsEnabled = next.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.sunLight.castShadow = this.shadowsEnabled;
    const mapRes = next.preset === 'low' ? 512 : next.preset === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.x !== mapRes) {
      this.sunLight.shadow.mapSize.set(mapRes, mapRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    // Calidad de texturas (anisotropía)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const targetAniso =
      next.textureQuality === 'low' ? 1 : next.textureQuality === 'medium' ? Math.min(4, maxAniso) : maxAniso;
    for (const val of Object.values(this.textures)) {
      if (val instanceof THREE.Texture) {
        val.anisotropy = targetAniso;
        val.needsUpdate = true;
      }
    }

    // Post-procesado / Tone mapping
    if (next.postProcessing) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.06;
    } else {
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.0;
    }

    // Distancia de dibujado y niebla sincronizada
    this.camera.far = Math.max(140, next.drawDistance + 120);
    this.camera.updateProjectionMatrix();
    const def = loadActiveMap(this.currentMapId);
    this.applyMapTheme(def);

    // Partículas y estelas
    this.auraTrail.setParticlesEnabled(next.particles);
    for (const entry of this.remoteRigs.values()) {
      entry.auraTrail.setParticlesEnabled(next.particles);
    }
    this.particles.mesh.visible = next.particles;
  }

  private applyMapTheme(def: typeof ACTIVE_MAP) {
    this.scene.background = new THREE.Color(def.theme.fogColor);
    const farCap = Math.min(def.theme.fogFar, this.graphics.drawDistance);
    const nearCap = Math.min(def.theme.fogNear, farCap * 0.42);
    this.scene.fog = new THREE.Fog(def.theme.fogColor, nearCap, farCap);
    this.hemiLight.color.set(def.theme.hemiSky);
    this.hemiLight.groundColor.set(def.theme.hemiGround);
    this.sunLight.color.set(def.theme.sunColor);
    this.sunLight.intensity = def.theme.sunIntensity;
  }

  public setMap(mapId: MapId) {
    if (this.currentMapId === mapId) return;
    this.currentMapId = mapId;

    // 1. Cancelar cualquier gancho/cuerda activa para evitar anclajes fantasma
    this.grapple.cancel();
    this.grapple.resetCooldown();

    // 2. Limpiar entradas/estados transitorios de combate sin tocar HUD, audio, sensibilidad ni personaje
    this.queuedJump = false;
    this.queuedSlide = false;
    this.prevSlideHeld = false;
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.adsToggle = false;
    this.adsBlend = 0;
    this.touch = { moveX: 0, moveY: 0, sprint: false, fire: false, slideHeld: false, ads: false };
    this.fovKick = 0;
    this.camRoll = 0;
    this.camLandDip = 0;
    this.camShake = 0;
    this.recoilImpulse = 0;
    this.recoilPitch = 0;
    this.hitImpulse = 0;
    this.hitFlash = 0;
    this.hitmarker = 0;
    this.hitmarkerKind = 'none';
    this.lastMoveState = 'idle';

    // 3. Cargar nuevos colisionadores unificados (worldColliders) y tema visual (salir de mapa GLB si existía)
    if (this.customGlbMap) {
      this.scene.remove(this.customGlbMap.root);
      this.customGlbMap.dispose();
      this.customGlbMap = null;
    }
    clearGlbMapCollisionData();
    const def = loadActiveMap(mapId);
    this.applyMapTheme(def);

    // 4. Recargar solo geometría de la arena y limpiar marcas/trazadoras viejas
    this.scene.remove(this.world.root);
    this.world.dispose();
    this.world = buildWorld(this.textures, def);
    this.world.root.visible = true;
    this.scene.add(this.world.root);
    this.world.root.updateMatrixWorld(true);
    this.impactDecals.clear();
    this.auraTrail.clear();
    for (const t of this.tracers) {
      t.mesh.visible = false;
      this.tracerPool.push(t);
    }
    this.tracers = [];

    // 5. Reposicionar jugador y bots en spawns despejados del nuevo mapa
    // NOTA: rig.root.rotation debe quedar siempre en (0,0,0); el yaw lo aplica lowerBodyPivot en animRig.
    this.movement.resetAt(def.playerSpawn.x, def.playerSpawn.y, def.playerSpawn.z, def.playerSpawn.yaw);
    this.aimYaw = def.playerSpawn.yaw;
    this.aimPitch = 0.04;
    this.rig.root.position.set(this.movement.x, this.movement.y, this.movement.z);
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.setHeadVisible(true);
    this.bots.resetAll(this.movement.x, this.movement.z);

    // 6. Reubicar cámara detrás del nuevo spawn con la misma base (+sin, +cos) que movementController
    this.snapCameraBehindSpawn();

    this.emitHud();
  }

  private snapCameraBehindSpawn() {
    const fwdX = Math.sin(this.aimYaw);
    const fwdZ = Math.cos(this.aimYaw);
    const rightX = -Math.cos(this.aimYaw);
    const rightZ = Math.sin(this.aimYaw);
    this.camera.position.set(
      this.movement.x - fwdX * this.camBack + rightX * this.camShoulder,
      this.movement.y + this.camHeight,
      this.movement.z - fwdZ * this.camBack + rightZ * this.camShoulder
    );
    this.camera.lookAt(
      this.movement.x + fwdX * 14 + rightX * this.camShoulder,
      this.movement.y + 1.48,
      this.movement.z + fwdZ * 14 + rightZ * this.camShoulder
    );
  }

  public setGrappleConfig(partial: Partial<GrappleConfig>) {
    this.grapple.setConfig(partial);
    this.emitHud();
  }

  public setOnPvpHit(cb: ((ev: PvpHitEvent) => void) | null) {
    this.onPvpHit = cb;
  }

  public setCustomGlbMap(map: LoadedGlbMap | null) {
    this.grapple.cancel();
    this.grapple.resetCooldown();
    this.impactDecals.clear();
    for (const t of this.tracers) {
      t.mesh.visible = false;
      this.tracerPool.push(t);
    }
    this.tracers = [];

    if (this.customGlbMap && this.customGlbMap !== map) {
      this.scene.remove(this.customGlbMap.root);
      this.customGlbMap.dispose();
    }
    this.customGlbMap = map;

    if (map) {
      this.world.root.visible = false;
      this.scene.add(map.root);
      map.root.updateMatrixWorld(true);
      setGlbMapCollisionData(
        map.collisionMeshes,
        map.obstacleBoxes,
        map.halfSize,
        map.floorMinY,
        map.spawns
      );
      const sp = map.spawns[0] ?? { x: 0, y: 0.2, z: 0, yaw: Math.PI };
      this.movement.resetAt(sp.x, sp.y, sp.z, sp.yaw);
      this.aimYaw = sp.yaw;
      this.aimPitch = 0.04;
      this.rig.root.position.set(this.movement.x, this.movement.y, this.movement.z);
      this.rig.root.rotation.set(0, 0, 0);
      this.bots.resetAll(this.movement.x, this.movement.z);
      this.spawnProtectTimer = 1.8;
      this.snapCameraBehindSpawn();
    } else {
      clearGlbMapCollisionData();
      this.world.root.visible = true;
      const def = loadActiveMap(this.currentMapId);
      this.movement.resetAt(def.playerSpawn.x, def.playerSpawn.y, def.playerSpawn.z, def.playerSpawn.yaw);
      this.aimYaw = def.playerSpawn.yaw;
      this.aimPitch = 0.04;
      this.bots.resetAll(this.movement.x, this.movement.z);
      this.snapCameraBehindSpawn();
    }
    this.emitHud();
  }

  public applyRemoteDamage(
    amount: number,
    fromX: number | undefined,
    fromY: number | undefined,
    fromZ: number | undefined,
    killed: boolean
  ) {
    if (!this.selfAlive || this.spawnProtectTimer > 0) return;
    this.selfHp = Math.max(0, this.selfHp - Math.max(0, amount));
    this.hitImpulse = Math.max(this.hitImpulse, 0.85);
    this.hitFlash = Math.max(this.hitFlash, 0.9);
    this.camShake = Math.max(this.camShake, killed ? 0.42 : 0.25);
    this.sound.playPlayerHurt();
    this.particles.spawnSparks(this.movement.x, this.movement.y + 1.1, this.movement.z, 6, 0xff4757);

    // Calcular dirección relativa del atacante para el arco indicador de daño
    if (typeof fromX === 'number' && typeof fromZ === 'number') {
      const dx = fromX - this.movement.x;
      const dz = fromZ - this.movement.z;
      const angleToAttacker = Math.atan2(dx, dz);
      let rel = angleToAttacker - this.aimYaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      // 0 rad = frente (arriba del HUD), +PI/2 = derecha, -PI/2 = izquierda
      this.damageDirAngle = -rel;
      this.damageDirFlash = 1.0;
    }

    if (killed || this.selfHp <= 0) {
      this.selfAlive = false;
      this.selfHp = 0;
      this.selfRespawnTimer = 2.5;
      this.grapple.cancel();
      this.particles.spawnExplosion(this.movement.x, this.movement.y + 1.0, this.movement.z, 2.2);
      this.sound.playExplosion(0.75);
      this.rig.root.visible = false;
    }
    this.emitHud();
  }

  public syncSelfFromServer(hp: number, maxHp: number, alive: boolean, spawnProtected?: boolean) {
    this.selfMaxHp = maxHp || 100;
    const serverRespawned = !this.lastServerAlive && alive;
    const serverHpDropped = hp < this.lastServerHp;
    const serverDied = this.lastServerAlive && !alive;
    this.lastServerHp = hp;
    this.lastServerAlive = alive;

    if (serverRespawned) {
      this.selfAlive = true;
      this.selfHp = hp;
      this.selfRespawnTimer = 0;
      this.spawnProtectTimer = 1.8;
      this.rig.root.visible = true;
      this.resetPosition();
    } else if (serverDied) {
      this.selfAlive = false;
      this.selfHp = 0;
      this.selfRespawnTimer = 2.5;
      this.rig.root.visible = false;
    } else if (serverHpDropped && this.selfAlive) {
      this.selfHp = Math.min(this.selfHp, hp);
    }

    if (spawnProtected && this.spawnProtectTimer < 0.25 && serverRespawned) {
      this.spawnProtectTimer = 1.8;
    }
  }

  public setRemoteCustomSkin(playerId: string, model: LoadedChibiGltf | null) {
    const entry = this.remoteRigs.get(playerId);
    if (!entry) {
      if (model) this.pendingRemoteSkins.set(playerId, model);
      return;
    }
    if (entry.customSkin && entry.customSkin !== model) {
      entry.rig.attachCustomGltf(null);
      entry.customSkin.dispose();
    }
    entry.customSkin = model;
    entry.rig.attachCustomGltf(model);
  }

  public markRemoteDisconnecting(playerId: string, disconnecting: boolean) {
    const entry = this.remoteRigs.get(playerId);
    if (!entry) return;
    entry.disconnecting = disconnecting;
    drawOverheadBar(entry.bar, entry.name, entry.hp, entry.maxHp, entry.spawnProtected, disconnecting);
    entry.rig.setOpacity(disconnecting ? 0.38 : entry.spawnProtected ? 0.58 : 1);
  }

  public removeRemotePlayerWithFx(playerId: string, playDissolve = true) {
    const entry = this.remoteRigs.get(playerId);
    if (!entry) return;
    if (playDissolve) {
      const p = entry.rig.root.position;
      this.particles.spawnSparks(p.x, p.y + 1.0, p.z, 18, 0x38bdf8);
      this.particles.spawnSmoke(p.x, p.y + 0.9, p.z, 1.35, 0x94a3b8);
      const pan = this.computeSpatialPan(p.x, p.y, p.z);
      this.sound.playDisconnect(pan);
    }
    entry.bar.dispose();
    entry.auraTrail.dispose();
    this.scene.remove(entry.grappleCable, entry.grappleAnchorMesh);
    entry.grappleCableMat.dispose();
    entry.grappleAnchorMat.dispose();
    if (entry.dlqInst) {
      entry.rig.attachDlqZealot(null);
      entry.dlqInst.dispose();
    }
    if (entry.krmInst) {
      entry.rig.attachKrmBlaze(null);
      entry.krmInst.dispose();
    }
    if (entry.customSkin) {
      entry.rig.attachCustomGltf(null);
      entry.customSkin.dispose();
    }
    this.scene.remove(entry.rig.root);
    entry.rig.dispose();
    this.remoteRigs.delete(playerId);
  }

  private computeSpatialPan(wx: number, wy: number, wz: number): number {
    this.camera.getWorldDirection(_camDir);
    _camRight.crossVectors(_camDir, _worldUpAxis);
    if (_camRight.lengthSq() < 1e-5) return 0;
    _camRight.normalize();
    _spatialVec.set(wx - this.camera.position.x, wy - this.camera.position.y, wz - this.camera.position.z);
    const dist = _spatialVec.length();
    if (dist < 0.1) return 0;
    _spatialVec.divideScalar(dist);
    return THREE.MathUtils.clamp(_spatialVec.dot(_camRight), -1, 1);
  }

  public triggerGrapple() {
    if (this.paused) return;
    this.sound.unlock();
    this.camera.getWorldDirection(_camDir);
    const res = this.grapple.tryTrigger(
      this.camera.position,
      _camDir,
      this.movement.x,
      this.movement.y,
      this.movement.z
    );
    if (res === 'fired') {
      this.sound.playGrappleFire();
      this.fovKick = Math.max(this.fovKick, 10.5);
      this.particles.spawnSparks(this.movement.x, this.movement.y + 1.0, this.movement.z, 5, 0x38bdf8);
    } else if (res === 'released') {
      this.sound.playGrappleRelease();
    }
    this.emitHud();
  }

  public setMode(nextMode: AppScreenMode) {
    const prevMode = this.mode;
    this.mode = nextMode;
    this.paused = nextMode !== 'playing';
    if (this.paused) {
      this.grapple.cancel();
      this.mouseFireHeld = false;
      this.mouseAdsHeld = false;
      this.isDragging = false;
      this.touch = { moveX: 0, moveY: 0, sprint: false, fire: false, slideHeld: false, ads: false };
    } else if (prevMode === 'menu') {
      // Al salir del menú principal al combate, ubicar cámara directo detrás de la espalda (sin atravesar la cabeza)
      this.rig.root.rotation.set(0, 0, 0);
      this.rig.setHeadVisible(true);
      this.snapCameraBehindSpawn();
    }
    this.emitHud();
  }

  public setPaused(paused: boolean) {
    this.setMode(paused ? 'paused' : 'playing');
  }

  public togglePause() {
    if (this.mode === 'playing') this.setMode('paused');
    else if (this.mode === 'paused') this.setMode('playing');
  }

  public setLookSensitivity(sens: number) {
    this.lookSensitivity = Math.max(0.4, Math.min(2.0, sens));
  }

  public setRigColors(colors: Partial<AnimRigColors>) {
    this.rig.setColors(colors);
  }

  public setAuraColor(hex: string) {
    this.auraTrail.setColor(hex);
  }

  public setAuraConfig(partial: Partial<AuraConfig>) {
    this.auraTrail.setConfig(partial);
  }

  public setAuraPreview(active: boolean) {
    this.auraPreviewActive = active;
    if (!active && this.mode === 'menu') {
      this.auraTrail.clear();
    }
  }

  public setGrappleColor(hex: string) {
    this.grapple.setColor(hex);
    this.rig.setGrappleColor(hex);
  }

  public clearAdsToggle() {
    this.adsToggle = false;
    this.touch.ads = false;
  }

  public setCustomGltf(model: LoadedChibiGltf | null) {
    if (this.customGltf && this.customGltf !== model) {
      this.rig.attachCustomGltf(null);
      this.customGltf.dispose();
    }
    this.customGltf = model;
    this.rig.attachCustomGltf(model);
  }

  public setMenuFocusCharacter(focused: boolean) {
    this.menuFocusCharacter = focused;
    if (focused) this.menuOrbitAngle = 0.12;
  }

  public orbitMenu(dx: number) {
    this.menuOrbitAngle -= dx * 0.011;
  }

  public getLocalNetSnapshot() {
    const gAim = this.grapple.getAimInfo();
    return {
      x: this.movement.x,
      y: this.movement.y,
      z: this.movement.z,
      yaw: this.aimYaw,
      pitch: this.aimPitch,
      vx: this.movement.vx,
      vy: this.movement.vy,
      vz: this.movement.vz,
      speed: Math.hypot(this.movement.vx, this.movement.vz),
      stance: (this.lastMoveState === 'slide' ? 'slide' : 'stand') as 'stand' | 'crouch' | 'slide',
      animState: this.lastMoveState,
      weaponId: this.weaponId,
      isGrounded: this.lastGrounded,
      isAiming: this.adsBlend > 0.35,
      isReloading: this.reloadTimer > 0,
      isGrappling: gAim.active,
      grappleAx: gAim.active ? gAim.anchor.x : undefined,
      grappleAy: gAim.active ? gAim.anchor.y : undefined,
      grappleAz: gAim.active ? gAim.anchor.z : undefined,
      firePulse: this.firePulse,
    };
  }

  public syncRemotePlayers(players: PlayerNetState[], localId: string) {
    const aliveIds = new Set<string>();
    for (const p of players) {
      if (p.id === localId) continue;
      aliveIds.add(p.id);
      const nextWeapon: PlayerWeaponId =
        p.weaponId === 'shotgun' || p.weaponId === 'smg' || p.weaponId === 'rifle' ? p.weaponId : 'rifle';
      const nextState: LocomotionIntentState =
        p.animState ?? (p.stance === 'slide' ? 'slide' : Math.hypot(p.vx, p.vz) > 8.4 ? 'sprint' : Math.hypot(p.vx, p.vz) > 0.35 ? 'walk' : 'idle');

      const remoteAuraColor = p.vehicle?.auraColor || p.vehicle?.ninjaBeltColor || '#22d3ee';
      const remoteGrappleColor = p.vehicle?.grappleColor || '#38bdf8';

      let entry = this.remoteRigs.get(p.id);
      if (!entry) {
        const rig = createAnimRig(this.textures.contactShadow, {
          suit: p.vehicle?.ninjaSuitColor || '#1e3a8a',
          belt: p.vehicle?.ninjaBeltColor || '#38bdf8',
          skin: p.vehicle?.ninjaSkinColor || '#cf956f',
          blade: p.vehicle?.ninjaBladeColor || '#cbd5e1',
          hair: p.vehicle?.ninjaHairColor || '#c8c5bf',
          mask: p.vehicle?.ninjaMaskColor || '#2e3338',
          eye: p.vehicle?.ninjaEyeColor || '#2d96d6',
        });
        rig.setGrappleColor(remoteGrappleColor);
        rig.setWeaponStyle(nextWeapon);
        let dlqInst: DlqZealotInstance | null = null;
        let krmInst: KrmBlazeInstance | null = null;
        if (this.dlqTemplate) {
          dlqInst = createDlqZealotInstance(this.dlqTemplate, false);
          rig.attachDlqZealot(dlqInst);
        }
        if (this.krmTemplate) {
          krmInst = createKrmBlazeInstance(this.krmTemplate);
          rig.attachKrmBlaze(krmInst);
        }
        rig.root.position.set(p.x, p.y, p.z);
        const bar = createOverheadBar();
        rig.root.add(bar.sprite);
        this.scene.add(rig.root);

        const auraTrail = new AuraTrailPool(this.scene, remoteAuraColor);
        auraTrail.setConfig({
          color: remoteAuraColor,
          intensity: p.vehicle?.auraIntensity ?? 1.0,
          thickness: p.vehicle?.auraThickness ?? 1.0,
          onSlide: p.vehicle?.auraOnSlide ?? true,
          onJump: p.vehicle?.auraOnJump ?? true,
        });
        auraTrail.setParticlesEnabled(this.graphics.particles);
        const grappleCableMat = new THREE.MeshBasicMaterial({ color: remoteGrappleColor });
        const grappleCable = new THREE.Mesh(this.remoteCableGeo, grappleCableMat);
        grappleCable.visible = false;
        grappleCable.frustumCulled = false;
        const grappleAnchorMat = new THREE.MeshBasicMaterial({ color: remoteGrappleColor });
        const grappleAnchorMesh = new THREE.Mesh(this.remoteAnchorGeo, grappleAnchorMat);
        grappleAnchorMesh.visible = false;
        this.scene.add(grappleCable, grappleAnchorMesh);

        const pendingSkin = this.pendingRemoteSkins.get(p.id) ?? null;
        if (pendingSkin) {
          this.pendingRemoteSkins.delete(p.id);
          rig.attachCustomGltf(pendingSkin);
        }
        entry = {
          rig,
          animSM: new AnimStateMachine(),
          bar,
          auraTrail,
          dlqInst,
          krmInst,
          grappleCable,
          grappleCableMat,
          grappleAnchorMesh,
          grappleAnchorMat,
          grappleTarget: new THREE.Vector3(),
          hasGrappleAnchor: false,
          grappleElapsed: 0,
          prevSliding: false,
          prevGrounded: true,
          customSkin: pendingSkin,
          name: p.name || 'Ninja',
          hp: p.hp ?? 100,
          maxHp: p.maxHp ?? 100,
          alive: p.alive,
          spawnProtected: Boolean(p.spawnProtected),
          disconnecting: Boolean(p.disconnecting),
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetVx: p.vx,
          targetVy: p.vy,
          targetVz: p.vz,
          targetYaw: p.yaw,
          targetPitch: p.pitch ?? 0,
          curYaw: p.yaw,
          moveYaw: p.yaw,
          animState: nextState,
          weaponId: nextWeapon,
          isGrounded: p.isGrounded ?? true,
          isAiming: Boolean(p.isAiming),
          isReloading: Boolean(p.isReloading),
          isGrappling: Boolean(p.isGrappling),
          lastFirePulse: p.firePulse ?? 0,
          recoilImpulse: 0,
          packetAge: 0,
          stride: 0,
        };
        drawOverheadBar(bar, entry.name, entry.hp, entry.maxHp, entry.spawnProtected, entry.disconnecting);
        this.remoteRigs.set(p.id, entry);
      } else {
        entry.rig.setColors({
          suit: p.vehicle?.ninjaSuitColor,
          belt: p.vehicle?.ninjaBeltColor,
          skin: p.vehicle?.ninjaSkinColor,
          blade: p.vehicle?.ninjaBladeColor,
          hair: p.vehicle?.ninjaHairColor,
          mask: p.vehicle?.ninjaMaskColor,
          eye: p.vehicle?.ninjaEyeColor,
        });
        entry.auraTrail.setConfig({
          color: remoteAuraColor,
          intensity: p.vehicle?.auraIntensity ?? 1.0,
          thickness: p.vehicle?.auraThickness ?? 1.0,
          onSlide: p.vehicle?.auraOnSlide ?? true,
          onJump: p.vehicle?.auraOnJump ?? true,
        });
        entry.rig.setGrappleColor(remoteGrappleColor);
        entry.grappleCableMat.color.set(remoteGrappleColor);
        entry.grappleAnchorMat.color.set(remoteGrappleColor).lerp(new THREE.Color('#ffffff'), 0.35);
        entry.rig.setWeaponStyle(nextWeapon);
        // Detectar pulso de disparo para reproducir recoil + fogonazo + audio espacial en remoto
        const fp = p.firePulse ?? entry.lastFirePulse;
        if (fp > entry.lastFirePulse) {
          entry.lastFirePulse = fp;
          entry.recoilImpulse = 0.85;
          entry.rig.triggerMuzzleFlash(nextWeapon === 'shotgun' ? 1.45 : nextWeapon === 'smg' ? 0.8 : 0.95);
          const dist = entry.rig.root.position.distanceTo(this.camera.position);
          const pan = this.computeSpatialPan(entry.rig.root.position.x, entry.rig.root.position.y, entry.rig.root.position.z);
          this.sound.playDistantShot(dist, pan);
        }
      }
      entry.name = p.name || entry.name;
      entry.hp = p.hp ?? entry.hp;
      entry.maxHp = p.maxHp ?? entry.maxHp;
      entry.alive = p.alive;
      entry.spawnProtected = Boolean(p.spawnProtected);
      entry.disconnecting = Boolean(p.disconnecting);
      entry.targetX = p.x;
      entry.targetY = p.y;
      entry.targetZ = p.z;
      entry.targetVx = p.vx;
      entry.targetVy = p.vy;
      entry.targetVz = p.vz;
      entry.targetYaw = p.yaw;
      entry.targetPitch = p.pitch ?? 0;
      entry.animState = nextState;
      entry.weaponId = nextWeapon;
      entry.isGrounded = p.isGrounded ?? (nextState !== 'jump' && nextState !== 'fall' && nextState !== 'mantle');
      entry.isAiming = Boolean(p.isAiming);
      entry.isReloading = Boolean(p.isReloading);
      const nextGrappling = Boolean(p.isGrappling);
      if (nextGrappling && !entry.isGrappling) {
        entry.grappleElapsed = 0;
      }
      entry.isGrappling = nextGrappling;
      if (
        nextGrappling &&
        typeof p.grappleAx === 'number' &&
        typeof p.grappleAy === 'number' &&
        typeof p.grappleAz === 'number'
      ) {
        entry.grappleTarget.set(p.grappleAx, p.grappleAy, p.grappleAz);
        entry.hasGrappleAnchor = true;
      } else if (!nextGrappling) {
        entry.hasGrappleAnchor = false;
      }
      entry.packetAge = 0;
      entry.rig.root.visible = p.alive;
      entry.bar.sprite.visible = p.alive;
      if (!p.alive) {
        entry.grappleCable.visible = false;
        entry.grappleAnchorMesh.visible = false;
      }
      entry.rig.setOpacity(entry.disconnecting ? 0.38 : entry.spawnProtected ? 0.58 : 1);
      drawOverheadBar(entry.bar, entry.name, entry.hp, entry.maxHp, entry.spawnProtected, entry.disconnecting);
    }

    for (const id of Array.from(this.remoteRigs.keys())) {
      if (!aliveIds.has(id)) {
        this.removeRemotePlayerWithFx(id, true);
      }
    }
  }

  public selectWeapon(id: PlayerWeaponId) {
    if (this.weaponId === id) return;
    this.weaponId = id;
    this.reloadTimer = 0;
    this.fireCooldown = Math.max(this.fireCooldown * 0.4, 0.12);
    this.rig.setWeaponStyle(id);
    this.sound.unlock();
    this.sound.playPickup(true);
    this.emitHud();
  }

  public triggerReload() {
    const spec = PLAYER_WEAPONS[this.weaponId];
    if (this.reloadTimer > 0) return;
    if (this.ammoByWeapon[this.weaponId] >= spec.magSize) return;
    this.sound.unlock();
    this.reloadTimer = spec.reloadTime;
    this.sound.playReload();
    this.emitHud();
  }

  public setBotCount(nextCount: number) {
    const clamped = Math.max(0, Math.min(MAX_PRACTICE_BOTS, nextCount));
    this.bots.setCount(clamped, this.movement.x, this.movement.z);
    this.emitHud();
  }

  public addBot() {
    this.setBotCount(this.bots.count + 1);
  }

  public removeBot() {
    this.setBotCount(this.bots.count - 1);
  }

  public setBotBehavior(behavior: BotBehavior) {
    this.bots.setBehavior(behavior);
    this.emitHud();
  }

  public setShowBotHitboxes(show: boolean) {
    this.bots.setShowHitboxes(show);
    this.emitHud();
  }

  public healBots() {
    this.bots.healAll();
    this.sound.unlock();
    this.sound.playPickup(true);
    this.emitHud();
  }

  public resetBots() {
    this.bots.resetAll(this.movement.x, this.movement.z);
    this.impactDecals.clear();
    this.emitHud();
  }

  public setTouchInput(partial: Partial<PlaygroundTouchInput>) {
    if (this.paused) return;
    this.touch = { ...this.touch, ...partial };
    if (partial.fire) this.sound.unlock();
  }

  public addLookDelta(dx: number, dy: number) {
    if (this.mode !== 'playing') return;
    const sens = THREE.MathUtils.lerp(1.0, 0.45, this.adsBlend) * this.lookSensitivity;
    this.aimYaw -= dx * 0.0052 * sens;
    this.aimPitch = THREE.MathUtils.clamp(this.aimPitch - dy * 0.004 * sens, -0.52, 0.56);
    this.lastLookDx = dx;
    this.lastLookDy = dy;
  }

  public triggerJump() {
    if (this.paused) return;
    this.sound.unlock();
    // Si está enganchado, soltar en el aire conserva el impulso + pequeño salto extra
    if (this.grapple.isActive) {
      this.grapple.release();
      this.movement.vy = Math.max(this.movement.vy, 9.2);
      this.sound.playGrappleRelease();
      this.sound.playJump();
      this.fovKick = Math.max(this.fovKick, 8.5);
      return;
    }
    this.queuedJump = true;
  }

  public triggerSlide() {
    if (this.paused) return;
    this.sound.unlock();
    this.queuedSlide = true;
  }

  public toggleAds() {
    if (this.paused) return;
    this.adsToggle = !this.adsToggle;
  }

  public triggerHitTest() {
    this.sound.unlock();
    this.hitImpulse = 1.0;
    this.hitFlash = 1.0;
    this.camShake = Math.max(this.camShake, 0.32);
    this.particles.spawnSparks(this.movement.x, this.movement.y + 1.1, this.movement.z, 8, 0xff6a1a);
    this.sound.playImpact(0.7);
  }

  public resetPosition() {
    this.grapple.cancel();
    this.movement.resetAt(
      ACTIVE_MAP.playerSpawn.x,
      ACTIVE_MAP.playerSpawn.y,
      ACTIVE_MAP.playerSpawn.z,
      ACTIVE_MAP.playerSpawn.yaw
    );
    this.aimYaw = ACTIVE_MAP.playerSpawn.yaw;
    this.aimPitch = 0.05;
    this.camRoll = 0;
    this.camLandDip = 0;
    this.fovKick = 0;
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.setHeadVisible(true);
    this.snapCameraBehindSpawn();
  }

  // ---- Disparo con raycast unificado contra paredes, coberturas, rampas y bots ----

  private fireShot() {
    if (this.paused || !this.selfAlive || this.fireCooldown > 0 || this.reloadTimer > 0) return;

    const spec = PLAYER_WEAPONS[this.weaponId];
    const curAmmo = this.ammoByWeapon[this.weaponId];
    if (curAmmo <= 0) {
      this.triggerReload();
      return;
    }

    this.ammoByWeapon[this.weaponId] = curAmmo - 1;
    this.fireCooldown = spec.cooldown;
    this.firePulse += 1;

    // Asegura matriz actualizada de la boca del arma antes de proyectar el rayo
    this.rig.root.updateMatrixWorld(true);
    this.rig.triggerMuzzleFlash(this.weaponId === 'shotgun' ? 1.65 : this.weaponId === 'smg' ? 0.85 : 1.0);
    this.fpViewmodel.triggerShot(this.weaponId);
    this.rig.muzzlePoint.getWorldPosition(_muzzlePos);
    this.camera.getWorldDirection(_camDir);

    // FFA real: incluir bots + TODOS los jugadores remotos vivos (sin fuego amigo ni equipos)
    const botTargets: BotHitboxTarget[] = [...this.bots.getTargets()];
    for (const [playerId, entry] of this.remoteRigs.entries()) {
      if (!entry.alive || entry.disconnecting) continue;
      botTargets.push({
        id: `plr:${playerId}`,
        x: entry.rig.root.position.x,
        y: entry.rig.root.position.y,
        z: entry.rig.root.position.z,
        bodyRadius: 0.44,
        bodyHeight: 1.04,
        headCenterY: 1.42,
        headRadius: 0.48,
        alive: true,
      });
    }
    const hits = fireWeaponRaycasts(spec, this.camera.position, _camDir, _muzzlePos, this.adsBlend, botTargets);

    this.particles.spawnSparks(
      _muzzlePos.x,
      _muzzlePos.y,
      _muzzlePos.z,
      this.weaponId === 'shotgun' ? 7 : 3,
      spec.tracerColor
    );

    const tracerColor = this.adsBlend > 0.5 ? spec.tracerColorAds : spec.tracerColor;
    let hitAnyBody = false;
    let hitAnyHead = false;
    let hitAnyKill = false;
    const damageByBot = new Map<string, number>();
    const damageByPlayer = new Map<string, { dmg: number; head: boolean; ix: number; iy: number; iz: number }>();

    for (const h of hits) {
      // Trazadora dibujada ESTRICTAMENTE hasta `hit.point` (o `maxRange` si apuntó al cielo)
      this.spawnTracer(_muzzlePos, h.point, tracerColor, spec.tracerThickness, spec.tracerLife);

      if (!h.hit) continue;

      if (h.kind === 'bot_body' || h.kind === 'bot_head') {
        const isHead = h.kind === 'bot_head';
        const dmg = computeDamageAtDistance(spec, h.distance, isHead);
        if (h.botId) {
          if (h.botId.startsWith('plr:')) {
            const targetId = h.botId.slice(4);
            const entry = this.remoteRigs.get(targetId);
            if (entry && !entry.spawnProtected) {
              const prev = damageByPlayer.get(targetId) ?? {
                dmg: 0,
                head: false,
                ix: h.point.x,
                iy: h.point.y,
                iz: h.point.z,
              };
              damageByPlayer.set(targetId, {
                dmg: prev.dmg + dmg,
                head: prev.head || isHead,
                ix: h.point.x,
                iy: h.point.y,
                iz: h.point.z,
              });
              this.particles.spawnSparks(h.point.x, h.point.y, h.point.z, isHead ? 7 : 5, isHead ? 0xfde047 : 0xff4757);
              if (isHead) hitAnyHead = true;
              else hitAnyBody = true;
            }
          } else {
            damageByBot.set(h.botId, (damageByBot.get(h.botId) ?? 0) + dmg);
            this.particles.spawnSparks(h.point.x, h.point.y, h.point.z, isHead ? 6 : 4, isHead ? 0xfde047 : 0xff6a1a);
            if (isHead) hitAnyHead = true;
            else hitAnyBody = true;
          }
        }
      } else {
        // Muro, caja de cobertura, barrera Jersey, rampa, malla GLB o suelo: detiene bala, chispas y marca
        this.particles.spawnSparks(h.point.x, h.point.y, h.point.z, this.weaponId === 'shotgun' ? 3 : 5, 0xfbbf24);
        this.impactDecals.stamp(h.point, h.normal, this.weaponId === 'shotgun' ? 0.78 : 1.0);
      }
    }

    // Enviar impactos PvP reales al servidor LAN / host P2P (acumulando perdigones de escopeta)
    damageByPlayer.forEach((info, targetId) => {
      const entry = this.remoteRigs.get(targetId);
      if (entry) {
        entry.recoilImpulse = Math.max(entry.recoilImpulse, 0.45);
        if (entry.hp - info.dmg <= 0) {
          hitAnyKill = true;
          this.kills += 1;
          const tx = entry.rig.root.position.x;
          const ty = entry.rig.root.position.y;
          const tz = entry.rig.root.position.z;
          if (this.weaponId === 'shotgun') {
            this.blazeKillFx.spawn(tx, ty, tz);
            this.particles.spawnSparks(tx, ty + 1.1, tz, 18, 0xfde047);
            this.particles.spawnSparks(tx, ty + 0.8, tz, 14, 0xff5a12);
            this.sound.playBlazeKill(this.computeSpatialPan(tx, ty, tz));
          } else {
            this.particles.spawnExplosion(tx, ty + 1.0, tz, 2.2);
            this.sound.playImpact(1.0);
          }
        }
      }
      this.onPvpHit?.({
        targetId,
        damage: Math.min(200, info.dmg),
        headshot: info.head,
        weaponId: this.weaponId,
        ix: info.ix,
        iy: info.iy,
        iz: info.iz,
        fromX: this.movement.x,
        fromY: this.movement.y + 1.2,
        fromZ: this.movement.z,
      });
    });

    // Aplicar daño acumulado en bots de práctica
    damageByBot.forEach((totalDmg, botId) => {
      const res = this.bots.applyDamage(botId, totalDmg);
      if (res.killed) {
        hitAnyKill = true;
        this.kills += 1;
        if (this.weaponId === 'shotgun') {
          const groundY = res.y - 1.05;
          this.blazeKillFx.spawn(res.x, groundY, res.z);
          this.particles.spawnSparks(res.x, groundY + 1.1, res.z, 18, 0xfde047);
          this.particles.spawnSparks(res.x, groundY + 0.8, res.z, 14, 0xff5a12);
          this.sound.playBlazeKill(this.computeSpatialPan(res.x, groundY, res.z));
        } else {
          this.particles.spawnExplosion(res.x, res.y, res.z, 2.2);
          this.sound.playImpact(1.0);
        }
      }
    });

    if (hitAnyKill) {
      this.hitmarker = 0.28;
      this.hitmarkerKind = 'kill';
      this.sound.playHitmarker('kill');
    } else if (hitAnyHead) {
      this.hitmarker = 0.22;
      this.hitmarkerKind = 'head';
      this.sound.playHitmarker('head');
    } else if (hitAnyBody) {
      this.hitmarker = 0.16;
      this.hitmarkerKind = 'body';
      this.sound.playHitmarker('body');
    }

    // Audio y retroceso visual contundente por arma (sin cortar locomoción base)
    const soundKind = this.weaponId === 'rifle' ? 'autocannon' : this.weaponId;
    this.sound.playShot(soundKind);
    const adsRecoilScale = this.adsBlend > 0.5 ? 0.68 : 1.0;
    this.recoilImpulse = Math.min(1.0, this.recoilImpulse + spec.recoilKick);
    this.recoilPitch = Math.min(0.14, this.recoilPitch + spec.recoilPitch * adsRecoilScale);
    this.camShake = Math.max(this.camShake, spec.camShake * adsRecoilScale);
    if (this.weaponId === 'shotgun') {
      this.fovKick = Math.max(this.fovKick, 4.2);
    } else if (this.weaponId === 'rifle') {
      this.fovKick = Math.max(this.fovKick, 3.6);
    }

    // Auto-recarga limpia cuando se vacía el cargador
    if (this.ammoByWeapon[this.weaponId] <= 0) {
      this.reloadTimer = spec.reloadTime;
      this.sound.playReload();
    }
    this.emitHud();
  }

  private spawnTracer(
    from: THREE.Vector3,
    to: THREE.Vector3,
    colorHex: number,
    thickness = 0.055,
    maxLife = 0.095
  ) {
    if (!this.graphics.particles) return;
    const dist = from.distanceTo(to);
    if (dist < 0.18) return;
    let tracer = this.tracerPool.pop();
    if (!tracer) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.96 });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      this.scene.add(mesh);
      tracer = { mesh, mat, life: maxLife, maxLife };
    }
    tracer.mat.color.setHex(colorHex);
    tracer.mat.opacity = 0.96;
    tracer.life = maxLife;
    tracer.maxLife = maxLife;
    tracer.mesh.position.copy(from).add(to).multiplyScalar(0.5);
    tracer.mesh.scale.set(thickness, thickness, dist);
    tracer.mesh.lookAt(to);
    tracer.mesh.visible = true;
    this.tracers.push(tracer);
    const maxActive = this.graphics.preset === 'low' ? 18 : 40;
    if (this.tracers.length > maxActive) {
      const old = this.tracers.shift()!;
      old.mesh.visible = false;
      this.tracerPool.push(old);
    }
  }

  private emitHud() {
    const spec = PLAYER_WEAPONS[this.weaponId];
    const gState = this.grapple.getHudState();
    this.onHud({
      fps: this.fpsValue,
      state: this.lastMoveState,
      speedMs: Number(Math.hypot(this.movement.vx, this.movement.vz).toFixed(1)),
      grounded: this.movement.grounded,
      adsActive: this.adsBlend > 0.35,
      sniperScoped: this.weaponId === 'rifle' && this.adsBlend > 0.72,
      slideCooldownRatio: this.lastSlideCooldownRatio,
      hitmarker: this.hitmarker,
      hitmarkerKind: this.hitmarkerKind,
      weaponId: this.weaponId,
      ammo: this.ammoByWeapon[this.weaponId],
      magSize: spec.magSize,
      reloading: this.reloadTimer > 0,
      reloadRatio: this.reloadTimer > 0 ? THREE.MathUtils.clamp(1 - this.reloadTimer / spec.reloadTime, 0, 1) : 0,
      kills: this.kills,
      botCount: this.bots.count,
      botBehavior: this.bots.currentBehavior,
      showHitboxes: this.bots.hitboxesVisible,
      paused: this.paused,
      mode: this.mode,
      mapId: this.currentMapId,
      grappleEnabled: gState.enabled,
      grappleActive: gState.active,
      grappleInRange: gState.inRange,
      grappleCooldownRatio: gState.cooldownRatio,
      grappleCooldownLeft: gState.cooldownLeft,
      grappleIsLedge: gState.isLedgeTarget,
      hp: Math.round(this.selfHp),
      maxHp: this.selfMaxHp,
      alive: this.selfAlive,
      respawnTimer: Number(this.selfRespawnTimer.toFixed(1)),
      spawnProtected: this.spawnProtectTimer > 0,
      damageDirAngle: this.damageDirAngle,
      damageDirFlash: this.damageDirFlash,
      customMapName: this.customGlbMap?.name ?? null,
      playerX: this.movement.x,
      playerY: this.movement.y,
      playerZ: this.movement.z,
      playerYaw: this.aimYaw,
      radarEnemies: this.collectRadarEnemies(),
    });
  }

  private collectRadarEnemies(): Array<{ x: number; y: number; z: number; kind: 'player' | 'bot' }> {
    const out: Array<{ x: number; y: number; z: number; kind: 'player' | 'bot' }> = [];
    for (const b of this.bots.getRadarPositions()) {
      out.push({ x: b.x, y: b.y, z: b.z, kind: 'bot' });
    }
    for (const entry of this.remoteRigs.values()) {
      if (!entry.alive || entry.disconnecting) continue;
      const p = entry.rig.root.position;
      out.push({ x: p.x, y: p.y, z: p.z, kind: 'player' });
    }
    return out;
  }

  private tick() {
    if (this.destroyed) return;
    const now = performance.now();
    // FPS cap real para ahorrar batería/temperatura en móviles gama media
    if (!this.isSoftwareGl && this.graphics.fpsCap < 120) {
      const minFrameMs = 1000 / this.graphics.fpsCap - 1.5;
      if (now - this.lastTime < minFrameMs) {
        this.scheduleNext();
        return;
      }
    }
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

    // Interpolar jugadores remotos LAN/P2P usando el MISMO controlador unificado que el jugador local
    for (const entry of this.remoteRigs.values()) {
      entry.packetAge += dt;
      // Predicción breve (dead reckoning) con decaimiento suave si un paquete llega tarde
      const predT = Math.min(entry.packetAge, 0.2);
      const decay = entry.packetAge > 0.35 ? Math.exp(-(entry.packetAge - 0.35) * 4.5) : 1.0;
      const effVx = entry.targetVx * decay;
      const effVy = entry.targetVy * decay;
      const effVz = entry.targetVz * decay;

      const rx = entry.rig.root.position.x;
      const ry = entry.rig.root.position.y;
      const rz = entry.rig.root.position.z;
      const nx = THREE.MathUtils.damp(rx, entry.targetX + effVx * predT, 13, dt);
      const ny = THREE.MathUtils.damp(ry, entry.targetY + effVy * predT, 13, dt);
      const nz = THREE.MathUtils.damp(rz, entry.targetZ + effVz * predT, 13, dt);

      const spd = Math.hypot(effVx, effVz);
      let yawDiff = entry.targetYaw - entry.curYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      entry.curYaw += yawDiff * (1 - Math.exp(-14 * dt));

      const desiredMoveYaw = spd > 0.4 ? Math.atan2(effVx, effVz) : entry.curYaw;
      let mDiff = desiredMoveYaw - entry.moveYaw;
      while (mDiff > Math.PI) mDiff -= Math.PI * 2;
      while (mDiff < -Math.PI) mDiff += Math.PI * 2;
      entry.moveYaw += mDiff * (1 - Math.exp(-12 * dt));

      if (spd > 0.35 && entry.isGrounded && entry.animState !== 'slide') {
        entry.stride += dt * (3.6 + spd * 0.78);
      }
      entry.recoilImpulse = THREE.MathUtils.damp(entry.recoilImpulse, 0, 15, dt);

      // Culling de distancia para ahorrar CPU/GPU en dispositivos de gama media
      const distSqToCam =
        (nx - this.camera.position.x) * (nx - this.camera.position.x) +
        (nz - this.camera.position.z) * (nz - this.camera.position.z);
      const maxRenderDist = Math.max(85, this.graphics.drawDistance * 0.92);
      if (distSqToCam > maxRenderDist * maxRenderDist) {
        entry.rig.root.position.set(nx, ny, nz);
        entry.rig.root.visible = false;
        entry.grappleCable.visible = false;
        entry.grappleAnchorMesh.visible = false;
        entry.auraTrail.clear();
        continue;
      }

      const axes = computeLocalMoveAxes(effVx, effVz, entry.curYaw, this.tuning.sprintSpeed);
      // Si el paquete está muy atrasado (>0.65s) y la velocidad ya decayó, pasa suavemente a idle
      const effectiveState: LocomotionIntentState =
        entry.packetAge > 0.65 && spd < 0.35 ? 'idle' : entry.animState;

      if (entry.isGrappling) entry.grappleElapsed += dt;
      else entry.grappleElapsed = 0;

      applyCharacterAnimState(dt, entry.rig, entry.animSM, {
        x: nx,
        y: ny,
        z: nz,
        vx: effVx,
        vy: effVy,
        vz: effVz,
        moveSpeed: spd,
        strafeX: axes.strafeX,
        forwardZ: axes.forwardZ,
        moveYaw: entry.moveYaw,
        aimYaw: entry.curYaw,
        aimPitch: entry.targetPitch,
        isGrounded: entry.isGrounded,
        isSliding: effectiveState === 'slide',
        isMantling: effectiveState === 'mantle',
        isGrappling: entry.isGrappling,
        grappleTargetWorld: entry.isGrappling && entry.hasGrappleAnchor ? entry.grappleTarget : null,
        grappleElapsed: entry.grappleElapsed,
        isAiming: entry.isAiming,
        isReloading: entry.isReloading,
        weaponId: entry.weaponId,
        stateOverride: effectiveState,
        strideCycle: entry.stride,
        recoilImpulse: entry.recoilImpulse,
      });

      // Cuerda 3D del gancho visible en jugadores remotos con su color personalizado
      if (entry.alive && entry.isGrappling && entry.hasGrappleAnchor) {
        entry.rig.root.updateMatrixWorld(true);
        entry.rig.grapplePoint.getWorldPosition(_remoteHandPos);
        _remoteCableDir.subVectors(entry.grappleTarget, _remoteHandPos);
        const cLen = Math.max(0.1, _remoteCableDir.length());
        const ext = Math.min(1, entry.grappleElapsed / 0.085);
        const drawnLen = Math.max(0.15, cLen * ext);
        _remoteCableDir.divideScalar(cLen);
        _remoteMidPt.copy(_remoteHandPos).addScaledVector(_remoteCableDir, drawnLen * 0.5);
        entry.grappleCable.position.copy(_remoteMidPt);
        entry.grappleCable.scale.set(1.15, drawnLen, 1.15);
        _remoteQAlign.setFromUnitVectors(_worldUpAxis, _remoteCableDir);
        entry.grappleCable.quaternion.copy(_remoteQAlign);
        entry.grappleCable.visible = true;
        entry.grappleAnchorMesh.position.copy(entry.grappleTarget);
        entry.grappleAnchorMesh.visible = true;
      } else {
        entry.grappleCable.visible = false;
        entry.grappleAnchorMesh.visible = false;
      }

      // Estela / aura luminosa visible también en jugadores remotos cuando se deslizan o saltan
      const isRemoteSlide = effectiveState === 'slide';
      if (entry.alive) {
        if (isRemoteSlide && !entry.prevSliding) {
          entry.auraTrail.burst(nx, ny, nz, 'slide');
        }
        if (!entry.isGrounded && entry.prevGrounded) {
          entry.auraTrail.burst(nx, ny, nz, 'jump');
        }
      }
      entry.prevSliding = isRemoteSlide;
      entry.prevGrounded = entry.isGrounded;
      entry.auraTrail.update(
        dt,
        nx,
        ny,
        nz,
        effVx,
        effVy,
        effVz,
        entry.alive ? (isRemoteSlide ? 'slide' : !entry.isGrounded ? 'jump' : null) : null,
        this.camera.quaternion
      );
    }

    // Modo Menú Principal / Lobby: órbita cinematográfica suave alrededor del personaje (sin combate)
    if (this.mode === 'menu') {
      if (!this.menuFocusCharacter) {
        this.menuOrbitAngle += dt * 0.22;
      }
      this.rig.root.visible = true;
      this.rig.setHeadVisible(true);
      if (this.auraPreviewActive || this.menuFocusCharacter) {
        this.auraTrail.update(
          dt,
          this.movement.x,
          this.movement.y,
          this.movement.z,
          0,
          0,
          0,
          'preview',
          this.camera.quaternion
        );
      } else {
        this.auraTrail.clear();
      }
      applyCharacterAnimState(dt, this.rig, this.animSM, {
        x: this.movement.x,
        y: this.movement.y,
        z: this.movement.z,
        vx: 0,
        vy: 0,
        vz: 0,
        moveSpeed: 0,
        strafeX: 0,
        forwardZ: 0,
        moveYaw: Math.PI,
        aimYaw: Math.PI,
        aimPitch: 0,
        isGrounded: true,
        isSliding: false,
        isMantling: false,
        isGrappling: false,
        isAiming: this.menuFocusCharacter,
        isReloading: false,
        weaponId: this.weaponId,
        adsBlend: this.menuFocusCharacter ? 0.35 : 0.05,
      });

      const radius = this.menuFocusCharacter ? 3.15 : 5.4;
      const height = this.menuFocusCharacter ? 1.55 : 2.35;
      const offsetX = this.menuFocusCharacter ? 0 : -1.1;
      const targetX = this.movement.x + offsetX;
      const targetY = this.movement.y + (this.menuFocusCharacter ? 1.05 : 1.15);
      const targetZ = this.movement.z;

      const desiredX = this.movement.x + Math.sin(this.menuOrbitAngle + Math.PI) * radius;
      const desiredZ = this.movement.z + Math.cos(this.menuOrbitAngle + Math.PI) * radius;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, desiredX, 6, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.movement.y + height, 6, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, desiredZ, 6, dt);
      this.camera.lookAt(targetX, targetY, targetZ);

      this.sunLight.position.set(this.movement.x + 48, 68, this.movement.z + 38);
      this.sunLight.target.position.set(this.movement.x, this.movement.y, this.movement.z);
      this.renderer.render(this.scene, this.camera);
      this.scheduleNext();
      return;
    }

    // Si está en pausa o editando HUD, congelamos física/IA pero seguimos renderizando en vivo
    if (this.mode !== 'playing') {
      this.renderer.render(this.scene, this.camera);
      this.scheduleNext();
      return;
    }

    // Timers de protección al aparecer, indicador direccional de daño y respawn local
    if (this.spawnProtectTimer > 0) {
      this.spawnProtectTimer = Math.max(0, this.spawnProtectTimer - dt);
    }
    this.rig.setOpacity(this.spawnProtectTimer > 0 ? 0.58 : 1.0);
    if (this.damageDirFlash > 0) {
      this.damageDirFlash = Math.max(0, this.damageDirFlash - dt * 1.4);
    }
    if (!this.selfAlive) {
      this.selfRespawnTimer = Math.max(0, this.selfRespawnTimer - dt);
      if (this.selfRespawnTimer <= 0) {
        this.selfAlive = true;
        this.selfHp = this.selfMaxHp;
        this.spawnProtectTimer = 1.8;
        this.rig.root.visible = true;
        if (this.customGlbMap && this.customGlbMap.spawns.length > 0) {
          const sp = this.customGlbMap.spawns[Math.floor(Math.random() * this.customGlbMap.spawns.length)];
          this.movement.resetAt(sp.x, sp.y, sp.z, sp.yaw);
          this.aimYaw = sp.yaw;
          this.snapCameraBehindSpawn();
        } else {
          this.resetPosition();
        }
      }
      this.particles.update(dt);
      this.emitHud();
      this.renderer.render(this.scene, this.camera);
      this.scheduleNext();
      return;
    }

    // Inputs combinados (teclado + táctil)
    let moveX = this.touch.moveX;
    let moveY = this.touch.moveY;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY -= 1;

    const slideHeld = this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.touch.slideHeld;
    const slidePressed = this.queuedSlide || (slideHeld && !this.prevSlideHeld);
    this.prevSlideHeld = slideHeld;
    this.queuedSlide = false;

    const jumpPressed = this.queuedJump;
    this.queuedJump = false;

    const sprint =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touch.sprint ||
      Math.hypot(this.touch.moveX, this.touch.moveY) > 0.85;

    // 0. Actualizar gancho táctico (probe continuo + tirón físico + cuerda 3D desde mano libre)
    this.rig.root.updateMatrixWorld(true);
    this.rig.grapplePoint.getWorldPosition(_grappleHandPos);
    this.camera.getWorldDirection(_camDir);
    this.grapple.probe(
      this.camera.position,
      _camDir,
      this.movement.x,
      this.movement.y,
      this.movement.z,
      this.mode === 'playing'
    );
    const grappleStep = this.grapple.step(
      dt,
      _grappleHandPos,
      this.movement.x,
      this.movement.y,
      this.movement.z
    );
    if (grappleStep.finished) {
      if (grappleStep.mantleLedge) {
        this.movement.startMantle(grappleStep.mantleLedge);
        this.sound.playMantle();
      } else {
        this.movement.vy = Math.max(this.movement.vy, grappleStep.vy);
        this.sound.playGrappleRelease();
      }
    }

    // 1. MovementController (física, colisiones contra WORLD_COLLIDERS, techos, mantle, buffers)
    const moveSnap = this.movement.step(
      dt,
      {
        moveX,
        moveY,
        sprint,
        jumpPressed,
        slidePressed,
        slideHeld,
        aimYaw: this.aimYaw,
        aimPitch: this.aimPitch,
        grapplePulling: grappleStep.pulling,
        grappleVx: grappleStep.vx,
        grappleVy: grappleStep.vy,
        grappleVz: grappleStep.vz,
      },
      this.tuning
    );

    // Rescate automático si el jugador cae fuera de los límites de un mapa `.glb`
    if (this.customGlbMap && moveSnap.y < GLB_FLOOR_MIN_Y) {
      const sp = this.customGlbMap.spawns[0] ?? { x: 0, y: 0.2, z: 0, yaw: Math.PI };
      this.grapple.cancel();
      this.movement.resetAt(sp.x, sp.y, sp.z, sp.yaw);
      this.aimYaw = sp.yaw;
      this.snapCameraBehindSpawn();
    }

    this.lastMoveState = moveSnap.state;
    this.lastSlideCooldownRatio = moveSnap.slideCooldownRatio;

    if (moveSnap.justStartedMantle) {
      this.sound.playMantle();
    }
    if (moveSnap.justStartedSlide) {
      this.sound.playSlide();
      this.fovKick = Math.max(this.fovKick, 9.5);
      this.particles.spawnSmoke(moveSnap.x, moveSnap.y + 0.14, moveSnap.z, 0.65, 0xdce5f0);
      this.auraTrail.burst(moveSnap.x, moveSnap.y, moveSnap.z, 'slide');
    }
    if (moveSnap.justJumped) {
      this.sound.playJump();
      if (moveSnap.isSlideJumpBoosted) {
        this.fovKick = Math.max(this.fovKick, 11.5);
      }
      this.particles.spawnSmoke(moveSnap.x, moveSnap.y + 0.12, moveSnap.z, 0.38, 0xe2e8f0);
      this.auraTrail.burst(moveSnap.x, moveSnap.y, moveSnap.z, 'jump');
    }
    if (moveSnap.justLanded) {
      this.camLandDip = Math.max(this.camLandDip, 0.22 + moveSnap.landingImpact * 0.52);
      this.sound.playImpact(moveSnap.landingImpact * 0.42);
      this.particles.spawnSmoke(moveSnap.x, moveSnap.y + 0.12, moveSnap.z, 0.38 + moveSnap.landingImpact * 0.36, 0xd8e1eb);
    }
    if (moveSnap.slideActive) {
      this.dustTimer -= dt;
      if (this.dustTimer <= 0) {
        this.dustTimer = 0.042;
        this.particles.spawnSmoke(moveSnap.x, moveSnap.y + 0.12, moveSnap.z, 0.42, 0xdbe4ee);
      }
    }

    // Recarga y timers de arma
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammoByWeapon[this.weaponId] = PLAYER_WEAPONS[this.weaponId].magSize;
      }
    }

    // Overlays aditivos (ADS, Hit, Recoil, Gancho)
    const adsWant = this.adsToggle || this.mouseAdsHeld || this.touch.ads;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, adsWant ? 1 : 0, 12, dt);
    this.recoilImpulse = THREE.MathUtils.damp(this.recoilImpulse, 0, this.weaponId === 'shotgun' ? 10 : 16, dt);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, this.weaponId === 'shotgun' ? 8.5 : 13, dt);
    this.hitImpulse = THREE.MathUtils.damp(this.hitImpulse, 0, 12, dt);
    this.hitFlash = THREE.MathUtils.damp(this.hitFlash, 0, 10, dt);
    this.camLandDip = THREE.MathUtils.damp(this.camLandDip, 0, 10, dt);
    this.camShake = THREE.MathUtils.damp(this.camShake, 0, 14, dt);
    const grappleFovTarget = grappleStep.pulling ? 9.0 : 0;
    this.fovKick = THREE.MathUtils.damp(this.fovKick, grappleFovTarget, grappleStep.pulling ? 9 : 6.5, dt);
    this.hitmarker = Math.max(0, this.hitmarker - dt);
    if (this.hitmarker <= 0) this.hitmarkerKind = 'none';
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    if ((this.mouseFireHeld || this.keys.has('KeyF') || this.touch.fire) && !moveSnap.mantleActive) {
      this.fireShot();
    }

    // 2. Controlador unificado de animaciones (mismo módulo para jugador, bots y jugadores remotos)
    this.lastGrounded = moveSnap.grounded;
    const grappleAim = this.grapple.getAimInfo();
    applyCharacterAnimState(dt, this.rig, this.animSM, {
      x: moveSnap.x,
      y: moveSnap.y,
      z: moveSnap.z,
      vx: moveSnap.vx,
      vy: moveSnap.vy,
      vz: moveSnap.vz,
      moveSpeed: moveSnap.horizSpeed,
      strafeX: moveSnap.localMoveX,
      forwardZ: moveSnap.localMoveZ,
      moveYaw: moveSnap.moveYaw,
      aimYaw: moveSnap.aimYaw,
      aimPitch: moveSnap.aimPitch,
      isGrounded: moveSnap.grounded,
      isSliding: moveSnap.slideActive,
      isMantling: moveSnap.mantleActive,
      isGrappling: grappleStep.pulling,
      grappleTargetWorld: grappleAim.active ? grappleAim.anchor : null,
      grappleElapsed: grappleAim.elapsed,
      isAiming: this.adsBlend > 0.35,
      isReloading: this.reloadTimer > 0,
      weaponId: this.weaponId,
      stateOverride: moveSnap.state,
      onRamp: moveSnap.onRamp,
      slideProgress: moveSnap.slideProgress,
      slideSideSign: moveSnap.slideSideSign,
      slideCooldownRatio: moveSnap.slideCooldownRatio,
      mantleProgress: moveSnap.mantleProgress,
      landingImpact: moveSnap.landingImpact,
      anticipationRatio: moveSnap.anticipationRatio,
      strideCycle: moveSnap.strideCycle,
      adsBlend: this.adsBlend,
      recoilImpulse: this.recoilImpulse,
      hitImpulse: this.hitImpulse,
      hitFlash: this.hitFlash,
    });

    // 4. Actualizar cámara TPS (incluye pull-in contra muros) antes de orientar barras de vida de bots
    this.updateCamera(dt, moveSnap);

    // 5. Actualizar bots de práctica (IA estática / strafe / combate con línea de visión real)
    this.bots.update(dt, moveSnap.x, moveSnap.y, moveSnap.z, this.camera.quaternion, (shotEv) => {
      this.spawnTracer(shotEv.from, shotEv.to, 0xff5a5f, 0.05, 0.11);
      const pan = this.computeSpatialPan(shotEv.from.x, shotEv.from.y, shotEv.from.z);
      this.sound.playDistantShot(shotEv.from.distanceTo(this.rig.root.position), pan);
      if (shotEv.hitPlayer && shotEv.damage > 0) {
        this.applyRemoteDamage(
          shotEv.damage,
          shotEv.from.x,
          shotEv.from.y,
          shotEv.from.z,
          this.selfHp - shotEv.damage <= 0
        );
      } else {
        this.particles.spawnSparks(shotEv.to.x, shotEv.to.y, shotEv.to.z, 3, 0xfbbf24);
      }
    });

    // Sombras siguen al personaje
    this.sunLight.position.set(moveSnap.x + 48, 68, moveSnap.z + 38);
    this.sunLight.target.position.set(moveSnap.x, moveSnap.y, moveSnap.z);

    // Actualizar trazadoras reutilizando el pool (sin GC por disparo)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
        this.tracerPool.push(t);
        this.tracers.splice(i, 1);
      } else {
        t.mat.opacity = (t.life / t.maxLife) * 0.96;
      }
    }
    this.particles.update(dt);
    this.blazeKillFx.update(dt);
    const auraMode: 'slide' | 'jump' | null = moveSnap.slideActive
      ? 'slide'
      : !moveSnap.grounded
        ? 'jump'
        : null;
    this.auraTrail.update(
      dt,
      moveSnap.x,
      moveSnap.y,
      moveSnap.z,
      moveSnap.vx,
      moveSnap.vy,
      moveSnap.vz,
      auraMode,
      this.camera.quaternion
    );

    // Viewmodel en 1ra persona estilo CODM (aparece suavemente al apuntar ADS)
    this.fpViewmodel.update({
      dt,
      weaponId: this.weaponId,
      adsBlend: this.adsBlend,
      isSliding: moveSnap.slideActive,
      isGrounded: moveSnap.grounded,
      isReloading: this.reloadTimer > 0,
      horizSpeed: moveSnap.horizSpeed,
      recoilImpulse: this.recoilImpulse,
      lookDeltaX: this.lastLookDx,
      lookDeltaY: this.lastLookDy,
    });
    this.lastLookDx = THREE.MathUtils.damp(this.lastLookDx, 0, 18, dt);
    this.lastLookDy = THREE.MathUtils.damp(this.lastLookDy, 0, 18, dt);

    // HUD ligero (throttled: ~12Hz en preset Bajo, ~15Hz en Medio/Alto)
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = this.graphics.preset === 'low' ? 0.085 : 0.065;
      const spec = PLAYER_WEAPONS[this.weaponId];
      const gState = this.grapple.getHudState();
      this.onHud({
        fps: this.fpsValue,
        state: moveSnap.state,
        speedMs: Number(moveSnap.horizSpeed.toFixed(1)),
        grounded: moveSnap.grounded,
        adsActive: this.adsBlend > 0.35,
        sniperScoped: this.weaponId === 'rifle' && this.adsBlend > 0.72,
        slideCooldownRatio: moveSnap.slideCooldownRatio,
        hitmarker: this.hitmarker,
        hitmarkerKind: this.hitmarkerKind,
        weaponId: this.weaponId,
        ammo: this.ammoByWeapon[this.weaponId],
        magSize: spec.magSize,
        reloading: this.reloadTimer > 0,
        reloadRatio: this.reloadTimer > 0 ? THREE.MathUtils.clamp(1 - this.reloadTimer / spec.reloadTime, 0, 1) : 0,
        kills: this.kills,
        botCount: this.bots.count,
        botBehavior: this.bots.currentBehavior,
        showHitboxes: this.bots.hitboxesVisible,
        paused: this.paused,
        mode: this.mode,
        mapId: this.currentMapId,
        grappleEnabled: gState.enabled,
        grappleActive: gState.active,
        grappleInRange: gState.inRange,
        grappleCooldownRatio: gState.cooldownRatio,
        grappleCooldownLeft: gState.cooldownLeft,
        grappleIsLedge: gState.isLedgeTarget,
        hp: Math.round(this.selfHp),
        maxHp: this.selfMaxHp,
        alive: this.selfAlive,
        respawnTimer: Number(this.selfRespawnTimer.toFixed(1)),
        spawnProtected: this.spawnProtectTimer > 0,
        damageDirAngle: this.damageDirAngle,
        damageDirFlash: this.damageDirFlash,
        customMapName: this.customGlbMap?.name ?? null,
        playerX: moveSnap.x,
        playerY: moveSnap.y,
        playerZ: moveSnap.z,
        playerYaw: this.aimYaw,
        radarEnemies: this.collectRadarEnemies(),
      });
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNext();
  }

  private updateCamera(dt: number, move: ReturnType<MovementController['step']>) {
    const smooth = Math.max(3, this.tuning.cameraSmoothing);
    const effPitch = THREE.MathUtils.clamp(this.aimPitch + this.recoilPitch, -0.5, 0.58);
    const cosP = Math.cos(effPitch);
    const fwdX = Math.sin(this.aimYaw) * cosP;
    const fwdY = Math.sin(effPitch);
    const fwdZ = Math.cos(this.aimYaw) * cosP;
    const rightX = -Math.cos(this.aimYaw);
    const rightZ = Math.sin(this.aimYaw);

    let bobY = 0;
    let bobX = 0;
    if (move.grounded && !move.slideActive && move.horizSpeed > 0.5) {
      const rate = move.state === 'sprint' ? 12.5 : 8.5;
      const amp = move.state === 'sprint' ? 0.065 : 0.032;
      this.camBobPhase += dt * rate;
      bobY = Math.sin(this.camBobPhase) * amp;
      bobX = Math.cos(this.camBobPhase * 0.5) * amp * 0.55;
    }

    const slideDrop = move.slideActive ? -0.78 : 0;
    const targetBack = THREE.MathUtils.lerp(move.slideActive ? 4.85 : 4.25, 2.35, this.adsBlend);
    const targetShoulder = THREE.MathUtils.lerp(0.62, 0.9, this.adsBlend);
    const targetHeight =
      THREE.MathUtils.lerp(2.05, 1.66, this.adsBlend) + slideDrop - this.camLandDip - move.anticipationRatio * 0.1;

    this.camBack = THREE.MathUtils.damp(this.camBack, targetBack, smooth, dt);
    this.camShoulder = THREE.MathUtils.damp(this.camShoulder, targetShoulder, smooth + 1, dt);
    this.camHeight = THREE.MathUtils.damp(this.camHeight, targetHeight, smooth, dt);

    const targetRoll = move.slideActive ? move.slideSideSign * 0.078 : 0;
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 9, dt);

    const sx = this.camShake > 0.005 ? (Math.random() - 0.5) * this.camShake * 0.35 : 0;
    const sy = this.camShake > 0.005 ? (Math.random() - 0.5) * this.camShake * 0.32 : 0;

    // Centro real de la cabeza/cuello para garantizar despeje mínimo sin clipping
    const headBaseY = move.y + 1.56 + slideDrop * 0.52;
    _camHeadCenter.set(move.x, headBaseY, move.z);

    // 1. Verificar que el pivote de hombro no quede dentro de una pared lateral
    const shoulderOffset = this.camShoulder * 0.45;
    _camPivot.set(move.x + rightX * shoulderOffset, headBaseY, move.z + rightZ * shoulderOffset);
    _camPullDir.subVectors(_camPivot, _camHeadCenter);
    const pivotDist = _camPullDir.length();
    if (pivotDist > 0.05) {
      _camPullDir.divideScalar(pivotDist);
      const sideHit = raycastUnified(_camHeadCenter, _camPullDir, pivotDist + 0.25, [], true);
      if (sideHit.hit) {
        const clampedPivot = Math.max(0.0, sideHit.distance - 0.28);
        _camPivot.copy(_camHeadCenter).addScaledVector(_camPullDir, clampedPivot);
      }
    }

    // 2. Posición ideal detrás de la espalda del personaje (-fwd) y ligeramente a la derecha
    _camDesired.set(
      move.x - fwdX * this.camBack + rightX * (this.camShoulder + bobX),
      Math.max(move.groundY + 0.72, move.y + this.camHeight - fwdY * this.camBack * 0.72 + bobY),
      move.z - fwdZ * this.camBack + rightZ * (this.camShoulder + bobX)
    );

    // 3. Pull-in real por raycast contra worldColliders (paredes, cajas, columnas, rampas)
    let hitWallBehind = false;
    _camPullDir.subVectors(_camDesired, _camPivot);
    const desiredDist = _camPullDir.length();
    if (desiredDist > 0.2) {
      _camPullDir.divideScalar(desiredDist);
      const wallHit = raycastUnified(_camPivot, _camPullDir, desiredDist, [], true);
      if (wallHit.hit) {
        hitWallBehind = true;
        const safeDist = Math.max(0.85, wallHit.distance - 0.34);
        _camDesired.copy(_camPivot).addScaledVector(_camPullDir, safeDist);
      }
    }

    // 4. Despeje mínimo sobre la cabeza/hombro si una pared obliga a acercar demasiado la cámara
    const distDesiredToHead = _camDesired.distanceTo(_camHeadCenter);
    if (distDesiredToHead < 1.38) {
      const squeeze = THREE.MathUtils.clamp((1.38 - distDesiredToHead) / 0.55, 0, 1);
      _camDesired.y += 0.42 + squeeze * 0.36;
      const dxH = _camDesired.x - _camHeadCenter.x;
      const dzH = _camDesired.z - _camHeadCenter.z;
      const hLen = Math.hypot(dxH, dzH);
      const minHoriz = 1.12;
      if (hLen < minHoriz && hLen > 0.01 && !hitWallBehind) {
        const push = minHoriz / hLen;
        _camDesired.x = _camHeadCenter.x + dxH * push;
        _camDesired.z = _camHeadCenter.z + dzH * push;
      }
    }

    // Pull-in instantáneo/rápido al acercarse a pared para no atravesarla; suave al alejarse
    const curDist = this.camera.position.distanceTo(_camPivot);
    const targetDist = _camDesired.distanceTo(_camPivot);
    const posLambda = hitWallBehind || targetDist < curDist ? 26 : smooth + 2;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, posLambda, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, posLambda, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, posLambda, dt);

    // 5. Vista ADS primera persona estilo CODM: al superar adsBlend > 0.36 oculta el cuerpo 3P
    //    y deja el viewmodel 1P alineado con la mira (o la óptica telescópica del Sniper al > 0.72).
    const firstPersonAds = this.adsBlend > 0.36;
    if (this.selfAlive) {
      this.rig.root.visible = !firstPersonAds;
    }
    const finalHeadDist = this.camera.position.distanceTo(_camHeadCenter);
    this.rig.setHeadVisible(!firstPersonAds && finalHeadDist >= 0.96);

    const lookY = move.y + 1.48 + slideDrop * 0.55 - this.camLandDip * 0.4;
    _camTarget.set(
      move.x + fwdX * 14 + rightX * this.camShoulder + sx,
      lookY + fwdY * 14 + sy,
      move.z + fwdZ * 14 + rightZ * this.camShoulder
    );
    this.camera.lookAt(_camTarget);
    this.camera.rotateZ(this.camRoll);

    const sprintBoost = move.state === 'sprint' ? 5.5 : 0;
    const adsFov =
      this.weaponId === 'rifle'
        ? 22
        : this.weaponId === 'smg'
          ? Math.max(40, this.tuning.baseFov - 18)
          : Math.max(44, this.tuning.baseFov - 14);
    const targetFov = THREE.MathUtils.lerp(this.tuning.baseFov + sprintBoost + this.fovKick, adsFov, this.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, this.weaponId === 'rifle' ? 14 : 12, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  private scheduleNext() {
    if (this.destroyed) return;
    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(() => this.tick(), 60);
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const effDpr = this.isSoftwareGl ? 1 : Math.max(0.5, Math.min(2.0, baseDpr * this.graphics.resolutionScale));
    this.renderer.setPixelRatio(effDpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private onKeyDown(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    this.sound.unlock();

    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      this.togglePause();
      return;
    }
    if (this.paused) return;

    if (e.code === 'Space' && !e.repeat) this.queuedJump = true;
    if ((e.code === 'KeyC' || e.code === 'ControlLeft') && !e.repeat) this.queuedSlide = true;
    if (e.code === 'KeyQ' && !e.repeat) this.toggleAds();
    if (e.code === 'KeyH' && !e.repeat) this.triggerHitTest();
    if (e.code === 'KeyR' && !e.repeat) this.triggerReload();
    if (e.code === 'Digit1' && !e.repeat) this.selectWeapon('rifle');
    if (e.code === 'Digit2' && !e.repeat) this.selectWeapon('shotgun');
    if (e.code === 'Digit3' && !e.repeat) this.selectWeapon('smg');
    this.keys.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private onWheel(e: WheelEvent) {
    if (this.paused) return;
    const idx = WEAPON_ORDER.indexOf(this.weaponId);
    const dir = e.deltaY > 0 ? 1 : -1;
    const next = WEAPON_ORDER[(idx + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length];
    this.selectWeapon(next);
  }

  private onBlur() {
    this.keys.clear();
    this.mouseFireHeld = false;
    this.mouseAdsHeld = false;
    this.isDragging = false;
    this.touch = { moveX: 0, moveY: 0, sprint: false, fire: false, slideHeld: false, ads: false };
  }

  private onMouseDown(e: MouseEvent) {
    if (this.paused) return;
    this.sound.unlock();
    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    } else if (e.button === 2) {
      this.mouseAdsHeld = true;
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  }

  private onMouseUp(e: MouseEvent) {
    if (e.button === 0) this.mouseFireHeld = false;
    if (e.button === 2) this.mouseAdsHeld = false;
    this.isDragging = this.mouseFireHeld || this.mouseAdsHeld;
  }

  private onMouseMove(e: MouseEvent) {
    if (this.paused || !this.isDragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.addLookDelta(dx, dy);
  }

  public dispose() {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('wheel', this.onWheelBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    for (const t of this.tracers) {
      this.scene.remove(t.mesh);
      t.mat.dispose();
    }
    for (const t of this.tracerPool) {
      this.scene.remove(t.mesh);
      t.mat.dispose();
    }
    this.tracerPool = [];
    for (const entry of this.remoteRigs.values()) {
      entry.bar.dispose();
      entry.auraTrail.dispose();
      this.scene.remove(entry.grappleCable, entry.grappleAnchorMesh);
      entry.grappleCableMat.dispose();
      entry.grappleAnchorMat.dispose();
      if (entry.dlqInst) {
        entry.rig.attachDlqZealot(null);
        entry.dlqInst.dispose();
      }
      if (entry.krmInst) {
        entry.rig.attachKrmBlaze(null);
        entry.krmInst.dispose();
      }
      if (entry.customSkin) {
        entry.rig.attachCustomGltf(null);
        entry.customSkin.dispose();
      }
      this.scene.remove(entry.rig.root);
      entry.rig.dispose();
    }
    this.remoteRigs.clear();
    this.remoteCableGeo.dispose();
    this.remoteAnchorGeo.dispose();
    for (const s of this.pendingRemoteSkins.values()) s.dispose();
    this.pendingRemoteSkins.clear();
    this.tracerGeo.dispose();
    this.grapple.dispose();
    this.fpViewmodel.dispose();
    this.impactDecals.dispose();
    this.bots.dispose();
    if (this.customGlbMap) {
      this.scene.remove(this.customGlbMap.root);
      this.customGlbMap.dispose();
      this.customGlbMap = null;
    }
    if (this.customGltf) {
      this.rig.attachCustomGltf(null);
      this.customGltf.dispose();
      this.customGltf = null;
    }
    if (this.krmBlaze) {
      this.rig.attachKrmBlaze(null);
      this.krmBlaze.dispose();
      this.krmBlaze = null;
    }
    if (this.dlqZealot) {
      this.rig.attachDlqZealot(null);
      this.dlqZealot.dispose();
      this.dlqZealot = null;
    }
    this.rig.dispose();
    this.world.dispose();
    this.auraTrail.dispose();
    this.blazeKillFx.dispose();
    this.particles.dispose();
    this.textures.dispose();
    this.sound.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
