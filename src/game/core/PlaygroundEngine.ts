/**
 * PlaygroundEngine.ts
 * Motor WebGL (Three.js) limpio centrado en locomoci贸n TPS PvP, combate con colisi贸n real
 * de balas contra muros/coberturas/rampas, escopeta de 7 perdigones y bots de pr谩ctica en vivo.
 *
 * Bloques modificados en esta iteraci贸n:
 * - Colisi贸n unificada de balas (`weaponSystem.ts`): raycast ordenado contra WORLD_COLLIDERS + RAMPS + bots,
 *   trazadoras recortadas exactamente a `hit.point`, chispas + marcas de impacto (ImpactDecalPool) y
 *   correcci贸n anti-disparo desde atr谩s de paredes para la c谩mara TPS.
 * - Arma seleccionable (Carabina / Escopeta / Subfusil) con cargador, recarga, dispersi贸n ADS y retroceso por arma.
 * - BotManager (`botSystem.ts`) en tiempo real controlado desde el Men煤 de Pausa (`roomConfig`).
 * - Pull-in de c谩mara TPS cuando un muro queda entre el personaje y la c谩mara.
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
import type { CharacterId, PlayerNetState } from '../../shared/protocol';
import { createAnimRig, type AnimRig, type AnimRigColors } from './animRig';
import { AnimStateMachine } from './animStateMachine';
import { BotManager, MAX_PRACTICE_BOTS, type BotBehavior } from './botSystem';
import { applyCharacterAnimState, computeLocalMoveAxes } from './characterAnimController';
import { loadBuiltinCharacterInstance, VALID_CHARACTER_IDS } from './characterCatalog';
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
    ? `${name} 路 ...`
    : spawnProtected
      ? `鉀� ${name}`
      : name;
  ctx.fillStyle = disconnecting ? '#94a3b8' : spawnProtected ? '#7dd3fc' : '#f8fafc';
  ctx.fillText(label.slice(0, 18), 128, 24);

  // Pista de vida
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(26, 40, 204, 12, 6);
  ctx.fill();

  // Color din谩mico seg煤n vida restante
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

  // Estado expl铆cito de pantalla: SIEMPRE arranca en 'menu' (nunca directo en combate)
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
  private localBuiltinCharacter: LoadedChibiGltf | null = null;
  private localCharacterId: CharacterId = 'ninja';
  private localCharacterSeq = 0;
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
      hasUploadedSkin: boolean;
      builtinCharacterId: CharacterId;
      characterLoadSeq: number;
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

  // Estado propio de combate PvP (vida, respawn y protecci贸n breve)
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

  // Estado de c谩mara y overlays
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

  // Pool reutilizable de trazadoras (zero-GC en r谩fagas SMG/Escopeta)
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

    // Iluminaci贸n ligera: hemisf茅rica + sol 1024x1024 suave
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

    // Arena + coberturas s贸lidas + marcas de impacto ligeras (inicia en Azoteas)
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

    // Personaje articulado (Chibi Ninja personalizable) + habilidad t谩ctica de Gancho independiente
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

    // Bots de pr谩ctica (inicia con 2 bots en modo strafe listos para probar armas, coberturas y gancho)
    this.bots = new BotManager(this.scene, this.textures.contactShadow);
    this.bots.setBehavior('strafe');
    this.bots.setCount(2, this.movement.x, this.movement.z);

    // Listeners
    this.onResizeBound = this.onRe
