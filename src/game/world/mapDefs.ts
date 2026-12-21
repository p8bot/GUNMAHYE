/**
 * mapDefs.ts
 * Definiciones competitivas de los 3 mapas PvP ligeros y con verticalidad para gancho y mantle:
 *   1. 'patio'     — Patio Urbano (Clásico): plaza simétrica, muros/casas laterales, rampas y balcones.
 *   2. 'rooftops'  — Azoteas: 3 edificios conectados con puentes, callejones estrechos y bordes claros.
 *   3. 'warehouse' — Almacén Industrial: arena cerrada frenética, contenedores, pasarelas elevadas y emboscadas.
 */

import nuketownPreview from '../../assets/images/nuketown_preview_1797882596974.jpg';

export type MapId = 'nuketown' | 'patio' | 'rooftops' | 'warehouse' | 'skyline' | 'dojo' | 'citadel';

export interface BuildingDef {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  facadeIdx: number;
  roofTint: number;
  hasCrown?: boolean;
  /** Si true, el techo es jugable y tiene bordes nítidos de escalado/gancho */
  walkable?: boolean;
}

export interface PlatformDef {
  id: string;
  x: number;
  z: number;
  minY: number;
  maxY: number;
  w: number;
  d: number;
  rotY?: number;
  style: 'bridge' | 'catwalk' | 'balcony' | 'roof_parapet';
  tint: number;
}

export interface RampDef {
  id: string;
  x: number;
  z: number;
  w: number; // width across ramp
  l: number; // length along drive direction
  h: number; // max height at lip
  rotY: number; // facing +Z when rotY = 0
}

export interface BoostPadDef {
  id: string;
  x: number;
  z: number;
  w: number;
  l: number;
  rotY: number;
  dirX: number;
  dirZ: number;
}

export interface BarrierDef {
  id: string;
  x: number;
  z: number;
  rotY: number;
  w: number; // thickness along local X
  l: number; // length along local Z
  h: number;
}

export interface CoverCrateDef {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  tint: number;
  /** Altura base si descansa sobre un techo o pasarela */
  baseY?: number;
  /** Estilo visual (container industrial, caja táctica o muro de concreto) */
  style?: 'crate' | 'container' | 'parapet';
}

export interface MapThemeDef {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  sunColor: string;
  sunIntensity: number;
  environment: 'coastal' | 'city_rooftops' | 'industrial' | 'skyline' | 'zen' | 'citadel';
}

export interface MapDefinition {
  id: MapId;
  name: string;
  shortLabel: string;
  styleTag: string;
  tagline: string;
  accentHex: string;
  previewImage?: string;
  /** Si true, el mapa se carga desde un `.glb` optimizado integrado en `/models/` */
  isGlbMap?: boolean;
  halfSize: number;
  wallHeight: number;
  theme: MapThemeDef;
  playerSpawn: { x: number; y: number; z: number; yaw: number };
  botSpawns: Array<[number, number, number]>; // [x, y, z]
  buildings: BuildingDef[];
  platforms: PlatformDef[];
  ramps: RampDef[];
  boostPads: BoostPadDef[];
  barriers: BarrierDef[];
  coverCrates: CoverCrateDef[];
}

export const MAP_ORDER: MapId[] = ['nuketown', 'rooftops', 'skyline', 'dojo', 'citadel', 'warehouse', 'patio'];

// ---- 0. NUKETOWN (Mapa clásico GLB optimizado con draw calls fusionados) ----
const NUKETOWN_MAP: MapDefinition = {
  id: 'nuketown',
  name: 'Nuketown',
  shortLabel: 'Nuketown',
  styleTag: 'clásico 3D',
  tagline: 'Callejón icónico con casas, autobuses, tejados escalables y combate PvP frenético',
  accentHex: '#22d3ee',
  previewImage: nuketownPreview,
  isGlbMap: true,
  halfSize: 46,
  wallHeight: 18,
  theme: {
    skyTop: '#2672c8',
    skyMid: '#74b6ea',
    skyHorizon: '#dae9f4',
    fogColor: '#c8dfef',
    fogNear: 68,
    fogFar: 220,
    hemiSky: '#d4ecff',
    hemiGround: '#7a7362',
    sunColor: '#fff2d8',
    sunIntensity: 2.25,
    environment: 'coastal',
  },
  playerSpawn: { x: 0, y: 0.2, z: 26, yaw: Math.PI },
  botSpawns: [
    [0, 0.2, -26],
    [-12, 0.2, -16],
    [12, 0.2, -16],
    [-12, 0.2, 16],
    [12, 0.2, 16],
    [-7, 0.2, 0],
    [7, 0.2, 0],
    [0, 0.2, -10],
    [0, 0.2, 10],
    [-14, 0.2, 0],
    [14, 0.2, 0],
  ],
  buildings: [],
  platforms: [],
  ramps: [],
  boostPads: [],
  barriers: [],
  coverCrates: [],
};

// ---- 1. PATIO URBANO (Clásico) ----
const PATIO_MAP: MapDefinition = {
  id: 'patio',
  name: 'Patio Urbano',
  shortLabel: 'Patio',
  styleTag: 'clásico',
  tagline: 'Plaza simétrica clásica con rampas y balcones altos',
  accentHex: '#ff6a1a',
  halfSize: 96,
  wallHeight: 2.2,
  theme: {
    skyTop: '#2c74b8',
    skyMid: '#77b4df',
    skyHorizon: '#d4e4ef',
    fogColor: '#c8deee',
    fogNear: 72,
    fogFar: 230,
    hemiSky: '#c4e2ff',
    hemiGround: '#7d7468',
    sunColor: '#fff2d6',
    sunIntensity: 2.0,
    environment: 'coastal',
  },
  playerSpawn: { x: 0, y: 0, z: 24, yaw: Math.PI },
  botSpawns: [
    [0, 0, -2],
    [-8.5, 0, 4.5],
    [8.5, 0, 4.5],
    [-11, 0, -10],
    [11, 0, -10],
    [0, 0, -18],
    [-20, 0, 0],
    [20, 0, 0],
    [-22, 0, -18],
    [22, 0, -18],
    [-22, 0, 18],
    [22, 0, 18],
  ],
  buildings: [
    // Casas/torres flanqueando el patio con techos accesibles con gancho
    { id: 'pt-ne-1', x: 38, z: -38, w: 18, d: 18, h: 7.2, facadeIdx: 0, roofTint: 0xd8d1c5, walkable: true },
    { id: 'pt-nw-1', x: -38, z: -38, w: 18, d: 18, h: 7.2, facadeIdx: 1, roofTint: 0x9aa8b8, walkable: true },
    { id: 'pt-se-1', x: 38, z: 38, w: 18, d: 18, h: 6.8, facadeIdx: 2, roofTint: 0xdccbc0, walkable: true },
    { id: 'pt-sw-1', x: -38, z: 38, w: 18, d: 18, h: 6.8, facadeIdx: 3, roofTint: 0xb7c2cc, walkable: true },

    // Torres perimetrales altas (francotirador / skyline)
    { id: 'pt-bg-n', x: 0, z: -76, w: 28, d: 14, h: 15, facadeIdx: 0, roofTint: 0xd8d1c4, hasCrown: true },
    { id: 'pt-bg-s', x: 0, z: 76, w: 28, d: 14, h: 13, facadeIdx: 2, roofTint: 0xdcc7ba, hasCrown: true },
    { id: 'pt-bg-w', x: -76, z: 0, w: 14, d: 26, h: 16, facadeIdx: 3, roofTint: 0xb6c3cf, hasCrown: true },
    { id: 'pt-bg-e', x: 76, z: 0, w: 14, d: 26, h: 14, facadeIdx: 1, roofTint: 0x98a8b8, hasCrown: true },
  ],
  platforms: [
    // Miradores / balcones de francotirador en los costados
    { id: 'pt-bal-w', x: -25, z: 0, minY: 4.0, maxY: 4.45, w: 6.5, d: 16, style: 'balcony', tint: 0x475569 },
    { id: 'pt-bal-e', x: 25, z: 0, minY: 4.0, maxY: 4.45, w: 6.5, d: 16, style: 'balcony', tint: 0x475569 },
    // Parapetos bajos sobre techos de esquina
    { id: 'pt-par-nw', x: -30.5, z: -38, minY: 7.2, maxY: 8.35, w: 0.9, d: 12, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'pt-par-ne', x: 30.5, z: -38, minY: 7.2, maxY: 8.35, w: 0.9, d: 12, style: 'roof_parapet', tint: 0xe2e8f0 },
  ],
  ramps: [],
  boostPads: [],
  barriers: [
    { id: 'pt-bar-1', x: 24, z: -24, rotY: Math.PI / 4, w: 0.96, l: 5.0, h: 1.12 },
    { id: 'pt-bar-2', x: -24, z: -24, rotY: -Math.PI / 4, w: 0.96, l: 5.0, h: 1.12 },
    { id: 'pt-bar-3', x: 24, z: 24, rotY: -Math.PI / 4, w: 0.96, l: 5.0, h: 1.12 },
    { id: 'pt-bar-4', x: -24, z: 24, rotY: Math.PI / 4, w: 0.96, l: 5.0, h: 1.12 },
  ],
  coverCrates: [
    { id: 'pt-cov-nl', x: -9.5, z: 9.5, w: 4.2, d: 1.25, h: 2.35, rotY: 0.18, tint: 0xd9dee5, style: 'crate' },
    { id: 'pt-cov-nr', x: 9.5, z: 9.5, w: 4.2, d: 1.25, h: 1.35, rotY: -0.18, tint: 0xe68b3e, style: 'crate' },
    { id: 'pt-cov-sl', x: -10.5, z: -9.5, w: 3.4, d: 2.0, h: 2.55, rotY: -0.25, tint: 0x526174, style: 'crate' },
    { id: 'pt-cov-sr', x: 10.5, z: -9.5, w: 3.4, d: 2.0, h: 1.45, rotY: 0.25, tint: 0xd9dee5, style: 'crate' },
    { id: 'pt-cov-midn', x: 0, z: 5.8, w: 3.6, d: 1.1, h: 1.28, rotY: 0, tint: 0xe68b3e, style: 'crate' },
    { id: 'pt-cov-mids', x: 0, z: -5.8, w: 3.6, d: 1.1, h: 1.28, rotY: 0, tint: 0xd9dee5, style: 'crate' },
    // Pilares tácticos de gancho (sin rampas de vehículos)
    { id: 'pt-pyl-nw', x: -16, z: -16, w: 2.2, d: 2.2, h: 8.5, rotY: 0, tint: 0x334155, style: 'parapet' },
    { id: 'pt-pyl-ne', x: 16, z: -16, w: 2.2, d: 2.2, h: 8.5, rotY: 0, tint: 0x334155, style: 'parapet' },
    { id: 'pt-pyl-sw', x: -16, z: 16, w: 2.2, d: 2.2, h: 8.5, rotY: 0, tint: 0x334155, style: 'parapet' },
    { id: 'pt-pyl-se', x: 16, z: 16, w: 2.2, d: 2.2, h: 8.5, rotY: 0, tint: 0x334155, style: 'parapet' },
  ],
};

// ---- 2. AZOTEAS / ROOFTOPS ----
const ROOFTOPS_MAP: MapDefinition = {
  id: 'rooftops',
  name: 'Azoteas',
  shortLabel: 'Azoteas',
  styleTag: 'verticalidad',
  tagline: '3 edificios unidos con puentes, callejones y bordes para gancho',
  accentHex: '#0ea5e9',
  halfSize: 64,
  wallHeight: 3.4,
  theme: {
    skyTop: '#1e4b85',
    skyMid: '#5a94c7',
    skyHorizon: '#cfe0ee',
    fogColor: '#c3d7e8',
    fogNear: 55,
    fogFar: 185,
    hemiSky: '#b8dcff',
    hemiGround: '#596370',
    sunColor: '#ffeed2',
    sunIntensity: 2.1,
    environment: 'city_rooftops',
  },
  // Jugador nace sobre el tejado sur mirando hacia los puentes y torres
  playerSpawn: { x: 0, y: 6.2, z: 22, yaw: Math.PI },
  botSpawns: [
    [-16, 7.0, -4],
    [16, 7.0, -4],
    [0, 7.0, -18],
    [-8, 6.2, 18],
    [8, 6.2, 18],
    [0, 0, 2],      // callejón central
    [-18, 0, 12],   // callejón oeste
    [18, 0, 12],    // callejón este
    [-14, 7.0, -16],
    [14, 7.0, -16],
    [0, 0, -4],
  ],
  buildings: [
    // Edificio Sur (Plataforma de inicio ancha)
    { id: 'rt-south', x: 0, z: 21, w: 30, d: 15, h: 6.2, facadeIdx: 0, roofTint: 0xd0d6dd, walkable: true },
    // Edificio Oeste (Alto, excelente vista)
    { id: 'rt-west', x: -17, z: -6, w: 17, d: 24, h: 7.0, facadeIdx: 1, roofTint: 0x9aa8b8, walkable: true },
    // Edificio Este (Gemelo del oeste)
    { id: 'rt-east', x: 17, z: -6, w: 17, d: 24, h: 7.0, facadeIdx: 2, roofTint: 0xd8c8ba, walkable: true },
    // Torre Norte (Nodo central alto para controlar ambos lados)
    { id: 'rt-north', x: 0, z: -22, w: 22, d: 14, h: 9.2, facadeIdx: 3, roofTint: 0xb0bdc9, walkable: true },

    // Edificios de horizonte fuera del borde (ambientación urbana)
    { id: 'rt-sky-1', x: -48, z: -32, w: 18, d: 22, h: 28, facadeIdx: 1, roofTint: 0x8d9dae, hasCrown: true },
    { id: 'rt-sky-2', x: 48, z: -28, w: 18, d: 22, h: 32, facadeIdx: 3, roofTint: 0x94a3b8, hasCrown: true },
    { id: 'rt-sky-3', x: -46, z: 28, w: 20, d: 18, h: 22, facadeIdx: 0, roofTint: 0xd6cec2 },
    { id: 'rt-sky-4', x: 46, z: 26, w: 20, d: 18, h: 24, facadeIdx: 2, roofTint: 0xd6c3b6 },
  ],
  platforms: [
    // Puente aéreo Sur -> Oeste
    { id: 'rt-br-sw', x: -14, z: 9.5, minY: 6.15, maxY: 6.6, w: 4.8, d: 9.2, style: 'bridge', tint: 0x334155 },
    // Puente aéreo Sur -> Este
    { id: 'rt-br-se', x: 14, z: 9.5, minY: 6.15, maxY: 6.6, w: 4.8, d: 9.2, style: 'bridge', tint: 0x334155 },
    // Puente central Oeste <-> Este (duelos intensos a media altura)
    { id: 'rt-br-mid', x: 0, z: -3, minY: 6.55, maxY: 7.0, w: 17.6, d: 5.2, style: 'bridge', tint: 0x475569 },
    // Pasarelas estrechas hacia la Torre Norte
    { id: 'rt-br-nw', x: -11.5, z: -15.5, minY: 7.45, maxY: 7.9, w: 5.0, d: 4.4, style: 'bridge', tint: 0x334155 },
    { id: 'rt-br-ne', x: 11.5, z: -15.5, minY: 7.45, maxY: 7.9, w: 5.0, d: 4.4, style: 'bridge', tint: 0x334155 },
    // Parapetos de cobertura en los tejados
    { id: 'rt-par-s1', x: -7.5, z: 14.5, minY: 6.2, maxY: 7.4, w: 6.0, d: 0.85, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'rt-par-s2', x: 7.5, z: 14.5, minY: 6.2, maxY: 7.4, w: 6.0, d: 0.85, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'rt-par-w', x: -9.5, z: -10.5, minY: 7.0, maxY: 8.2, w: 0.9, d: 7.2, style: 'roof_parapet', tint: 0x0ea5e9 },
    { id: 'rt-par-e', x: 9.5, z: -10.5, minY: 7.0, maxY: 8.2, w: 0.9, d: 7.2, style: 'roof_parapet', tint: 0xff6a1a },
    { id: 'rt-par-n', x: 0, z: -16.0, minY: 9.2, maxY: 10.45, w: 10.0, d: 0.9, style: 'roof_parapet', tint: 0xe2e8f0 },
  ],
  ramps: [
    // Rampas callejón -> subida rápida sin depender solo del gancho
    { id: 'rt-r-s', x: 0, z: 32, w: 6.2, l: 10.5, h: 6.1, rotY: Math.PI },
    { id: 'rt-r-mid', x: 0, z: 7.5, w: 5.5, l: 10.0, h: 2.6, rotY: 0 },
  ],
  boostPads: [
    { id: 'rt-bp-1', x: 0, z: 2.5, w: 4.5, l: 6.5, rotY: Math.PI, dirX: 0, dirZ: -1 },
  ],
  barriers: [
    { id: 'rt-bar-a1', x: -4.2, z: -2, rotY: 0, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'rt-bar-a2', x: 4.2, z: 6, rotY: 0, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'rt-bar-a3', x: -24, z: 10, rotY: Math.PI / 2, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'rt-bar-a4', x: 24, z: 10, rotY: Math.PI / 2, w: 0.96, l: 4.8, h: 1.12 },
  ],
  coverCrates: [
    // Cajas tácticas / HVAC sobre azoteas (con baseY) y en el callejón inferior
    { id: 'rt-hvac-s', x: 0, z: 18.2, baseY: 6.2, w: 3.4, d: 1.6, h: 1.35, rotY: 0, tint: 0x64748b, style: 'crate' },
    { id: 'rt-hvac-w1', x: -19.5, z: -3, baseY: 7.0, w: 3.2, d: 2.4, h: 1.5, rotY: 0, tint: 0x475569, style: 'crate' },
    { id: 'rt-hvac-w2', x: -14, z: -13, baseY: 7.0, w: 2.6, d: 1.4, h: 1.3, rotY: 0.25, tint: 0x0ea5e9, style: 'crate' },
    { id: 'rt-hvac-e1', x: 19.5, z: -3, baseY: 7.0, w: 3.2, d: 2.4, h: 1.5, rotY: 0, tint: 0x475569, style: 'crate' },
    { id: 'rt-hvac-e2', x: 14, z: -13, baseY: 7.0, w: 2.6, d: 1.4, h: 1.3, rotY: -0.25, tint: 0xff6a1a, style: 'crate' },
    { id: 'rt-hvac-n', x: 0, z: -22.5, baseY: 9.2, w: 4.2, d: 1.8, h: 1.55, rotY: 0, tint: 0x334155, style: 'crate' },
    // Cajas del callejón inferior (emboscadas rápidas)
    { id: 'rt-alley-1', x: 0, z: -9, w: 3.4, d: 1.8, h: 1.6, rotY: 0.12, tint: 0xe68b3e, style: 'crate' },
    { id: 'rt-alley-2', x: -6, z: 3, w: 2.4, d: 2.4, h: 2.1, rotY: 0, tint: 0x475569, style: 'crate' },
    { id: 'rt-alley-3', x: 6, z: 1, w: 2.4, d: 2.4, h: 2.1, rotY: 0, tint: 0x475569, style: 'crate' },
  ],
};

// ---- 3. ALMACÉN INDUSTRIAL ----
const WAREHOUSE_MAP: MapDefinition = {
  id: 'warehouse',
  name: 'Almacén Industrial',
  shortLabel: 'Almacén',
  styleTag: 'cierre',
  tagline: 'Arena cerrada frenética con contenedores, pasarelas y escondites',
  accentHex: '#f59e0b',
  halfSize: 38,
  wallHeight: 11.0,
  theme: {
    skyTop: '#243040',
    skyMid: '#3b4a5e',
    skyHorizon: '#64748b',
    fogColor: '#4c5b6e',
    fogNear: 38,
    fogFar: 115,
    hemiSky: '#cbd5e1',
    hemiGround: '#3f3d3a',
    sunColor: '#ffe8bf',
    sunIntensity: 1.75,
    environment: 'industrial',
  },
  playerSpawn: { x: 0, y: 0, z: 26, yaw: Math.PI },
  botSpawns: [
    [0, 0, -24],
    [-14, 0, -10],
    [14, 0, -10],
    [-18, 0, 12],
    [18, 0, 12],
    [-25, 4.6, 0], // sobre pasarela oeste
    [25, 4.6, 0],  // sobre pasarela este
    [0, 0, 0],
    [-9, 0, 16],
    [9, 0, 16],
    [-9, 0, -16],
    [9, 0, -16],
  ],
  buildings: [],
  platforms: [
    // Pasarelas metálicas elevadas laterales (segundo nivel)
    { id: 'wh-cat-w', x: -27, z: 0, minY: 4.2, maxY: 4.6, w: 7.2, d: 52, style: 'catwalk', tint: 0x334155 },
    { id: 'wh-cat-e', x: 27, z: 0, minY: 4.2, maxY: 4.6, w: 7.2, d: 52, style: 'catwalk', tint: 0x334155 },
    // Puente trasero elevado Norte (control de pasillo)
    { id: 'wh-cat-n', x: 0, z: -26, minY: 4.2, maxY: 4.6, w: 46, d: 6.2, style: 'catwalk', tint: 0x475569 },
    // Puente central de cruce rápido (excelente objetivo de gancho)
    { id: 'wh-cat-mid', x: 0, z: 2, minY: 4.4, maxY: 4.8, w: 20, d: 4.2, style: 'bridge', tint: 0x334155 },
    // Parapetos de seguridad sobre pasarelas
    { id: 'wh-rail-w', x: -23.7, z: 0, minY: 4.6, maxY: 5.55, w: 0.45, d: 18, style: 'roof_parapet', tint: 0xf59e0b },
    { id: 'wh-rail-e', x: 23.7, z: 0, minY: 4.6, maxY: 5.55, w: 0.45, d: 18, style: 'roof_parapet', tint: 0xf59e0b },
  ],
  ramps: [
    // Subida industrial a las pasarelas laterales
    { id: 'wh-r-w', x: -27, z: 21, w: 5.2, l: 10.5, h: 4.2, rotY: Math.PI },
    { id: 'wh-r-e', x: 27, z: 21, w: 5.2, l: 10.5, h: 4.2, rotY: Math.PI },
  ],
  boostPads: [
    { id: 'wh-bp-l', x: -16, z: 0, w: 3.6, l: 6.0, rotY: 0, dirX: 0, dirZ: 1 },
    { id: 'wh-bp-r', x: 16, z: 0, w: 3.6, l: 6.0, rotY: Math.PI, dirX: 0, dirZ: -1 },
  ],
  barriers: [
    { id: 'wh-bar-1', x: -8, z: 20, rotY: 0.25, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'wh-bar-2', x: 8, z: 20, rotY: -0.25, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'wh-bar-3', x: 0, z: -14, rotY: Math.PI / 2, w: 0.96, l: 5.0, h: 1.12 },
  ],
  coverCrates: [
    // Contenedores de carga formando pasillos de flanqueo y emboscadas de escopeta
    { id: 'wh-cnt-c1', x: -6.5, z: 0, w: 3.2, d: 11.5, h: 3.05, rotY: 0, tint: 0xb91c1c, style: 'container' },
    { id: 'wh-cnt-c2', x: 6.5, z: 0, w: 3.2, d: 11.5, h: 3.05, rotY: 0, tint: 0x1d4ed8, style: 'container' },
    { id: 'wh-cnt-nw', x: -14, z: -12, w: 9.2, d: 3.2, h: 3.05, rotY: 0.14, tint: 0xd97706, style: 'container' },
    { id: 'wh-cnt-ne', x: 14, z: -12, w: 9.2, d: 3.2, h: 3.05, rotY: -0.14, tint: 0x334155, style: 'container' },
    { id: 'wh-cnt-sw', x: -14, z: 12, w: 9.2, d: 3.2, h: 3.05, rotY: -0.12, tint: 0x0f766e, style: 'container' },
    { id: 'wh-cnt-se', x: 14, z: 12, w: 9.2, d: 3.2, h: 3.05, rotY: 0.12, tint: 0xd97706, style: 'container' },
    // Cajas bajas centrales para peek con escopeta
    { id: 'wh-box-1', x: 0, z: 11, w: 3.2, d: 1.8, h: 1.4, rotY: 0, tint: 0xe68b3e, style: 'crate' },
    { id: 'wh-box-2', x: 0, z: -8, w: 2.8, d: 2.2, h: 1.75, rotY: 0, tint: 0x64748b, style: 'crate' },
    // Cajas altas apiladas para escalar / cubrirse arriba
    { id: 'wh-top-c', x: 0, z: 2, baseY: 4.8, w: 2.2, d: 1.5, h: 1.15, rotY: 0, tint: 0xe68b3e, style: 'crate' },
    { id: 'wh-top-w', x: -27, z: -12, baseY: 4.6, w: 2.2, d: 2.0, h: 1.35, rotY: 0, tint: 0xd97706, style: 'crate' },
    { id: 'wh-top-e', x: 27, z: -12, baseY: 4.6, w: 2.2, d: 2.0, h: 1.35, rotY: 0, tint: 0x1d4ed8, style: 'crate' },
  ],
};

// ---- 4. TORRES AÉREAS (Gancho, Sniper y Carriles de Slide) ----
const SKYLINE_MAP: MapDefinition = {
  id: 'skyline',
  name: 'Torres Aéreas',
  shortLabel: 'Torres',
  styleTag: 'gancho',
  tagline: 'Pilares altos para encadenar ganchos, pasarelas de sniper y plaza lisa para slide',
  accentHex: '#38bdf8',
  halfSize: 68,
  wallHeight: 3.8,
  theme: {
    skyTop: '#163c6e',
    skyMid: '#4f8ec4',
    skyHorizon: '#d6e6f2',
    fogColor: '#c4daeb',
    fogNear: 62,
    fogFar: 210,
    hemiSky: '#c7e3ff',
    hemiGround: '#546170',
    sunColor: '#fff1d9',
    sunIntensity: 2.15,
    environment: 'skyline',
  },
  playerSpawn: { x: 0, y: 0, z: 36, yaw: Math.PI },
  botSpawns: [
    [0, 0, -34],
    [-26, 8.2, -26],
    [26, 8.2, -26],
    [-26, 8.2, 26],
    [26, 8.2, 26],
    [-14, 0, 0],
    [14, 0, 0],
    [0, 6.2, 0],
    [-34, 0, 0],
    [34, 0, 0],
    [0, 0, -16],
    [0, 0, 16],
  ],
  buildings: [
    // 4 torres de esquina altas con techos jugables (perfectas para sniper y cadena de ganchos)
    { id: 'sk-t-nw', x: -28, z: -28, w: 14, d: 14, h: 8.2, facadeIdx: 1, roofTint: 0x9aa8b8, walkable: true },
    { id: 'sk-t-ne', x: 28, z: -28, w: 14, d: 14, h: 8.2, facadeIdx: 3, roofTint: 0xb0bdc9, walkable: true },
    { id: 'sk-t-sw', x: -28, z: 28, w: 14, d: 14, h: 8.2, facadeIdx: 0, roofTint: 0xd0d6dd, walkable: true },
    { id: 'sk-t-se', x: 28, z: 28, w: 14, d: 14, h: 8.2, facadeIdx: 2, roofTint: 0xd6c7ba, walkable: true },
    // 2 torres altas centrales de flanqueo para anclajes rápidos y líneas verticales
    { id: 'sk-p-w', x: -42, z: 0, w: 8, d: 14, h: 12.0, facadeIdx: 3, roofTint: 0x8da0b2, walkable: true },
    { id: 'sk-p-e', x: 42, z: 0, w: 8, d: 14, h: 12.0, facadeIdx: 1, roofTint: 0x8da0b2, walkable: true },
    // Rascacielos de fondo fuera de la arena
    { id: 'sk-bg-1', x: -86, z: -55, w: 22, d: 24, h: 42, facadeIdx: 1, roofTint: 0x8192a4, hasCrown: true },
    { id: 'sk-bg-2', x: 86, z: -52, w: 22, d: 24, h: 48, facadeIdx: 3, roofTint: 0x8899aa, hasCrown: true },
    { id: 'sk-bg-3', x: -84, z: 52, w: 24, d: 20, h: 36, facadeIdx: 0, roofTint: 0xc9d0d6, hasCrown: true },
    { id: 'sk-bg-4', x: 84, z: 54, w: 24, d: 20, h: 38, facadeIdx: 2, roofTint: 0xcac2ba, hasCrown: true },
  ],
  platforms: [
    // Plataforma central flotante de control (excelente punto de gancho desde cualquier torre)
    { id: 'sk-mid-deck', x: 0, z: 0, minY: 5.6, maxY: 6.2, w: 12, d: 12, style: 'balcony', tint: 0x334155 },
    // Pasarelas aéreas norte y sur (duelos de sniper de extremo a extremo)
    { id: 'sk-br-n', x: 0, z: -28, minY: 7.75, maxY: 8.2, w: 42, d: 3.8, style: 'bridge', tint: 0x334155 },
    { id: 'sk-br-s', x: 0, z: 28, minY: 7.75, maxY: 8.2, w: 42, d: 3.8, style: 'bridge', tint: 0x334155 },
    // Pasarelas laterales oeste y este
    { id: 'sk-br-w', x: -28, z: 0, minY: 7.75, maxY: 8.2, w: 3.8, d: 42, style: 'bridge', tint: 0x334155 },
    { id: 'sk-br-e', x: 28, z: 0, minY: 7.75, maxY: 8.2, w: 3.8, d: 42, style: 'bridge', tint: 0x334155 },
    // Parapetos tácticos en torres y centro
    { id: 'sk-par-midn', x: 0, z: -5.4, minY: 6.2, maxY: 7.35, w: 6.0, d: 0.7, style: 'roof_parapet', tint: 0x38bdf8 },
    { id: 'sk-par-mids', x: 0, z: 5.4, minY: 6.2, maxY: 7.35, w: 6.0, d: 0.7, style: 'roof_parapet', tint: 0x38bdf8 },
    { id: 'sk-par-nw', x: -22, z: -28, minY: 8.2, maxY: 9.4, w: 0.8, d: 7.2, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'sk-par-ne', x: 22, z: -28, minY: 8.2, maxY: 9.4, w: 0.8, d: 7.2, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'sk-par-sw', x: -22, z: 28, minY: 8.2, maxY: 9.4, w: 0.8, d: 7.2, style: 'roof_parapet', tint: 0xe2e8f0 },
    { id: 'sk-par-se', x: 22, z: 28, minY: 8.2, maxY: 9.4, w: 0.8, d: 7.2, style: 'roof_parapet', tint: 0xe2e8f0 },
  ],
  ramps: [],
  boostPads: [],
  barriers: [
    { id: 'sk-bar-1', x: -12, z: 16, rotY: Math.PI / 5, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'sk-bar-2', x: 12, z: 16, rotY: -Math.PI / 5, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'sk-bar-3', x: -12, z: -16, rotY: -Math.PI / 5, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'sk-bar-4', x: 12, z: -16, rotY: Math.PI / 5, w: 0.96, l: 4.8, h: 1.12 },
  ],
  coverCrates: [
    // Pilares de anclaje altos para encadenar swings a gran velocidad
    { id: 'sk-pyl-nw', x: -14, z: -14, w: 1.8, d: 1.8, h: 12.5, rotY: 0, tint: 0x1e293b, style: 'parapet' },
    { id: 'sk-pyl-ne', x: 14, z: -14, w: 1.8, d: 1.8, h: 12.5, rotY: 0, tint: 0x1e293b, style: 'parapet' },
    { id: 'sk-pyl-sw', x: -14, z: 14, w: 1.8, d: 1.8, h: 12.5, rotY: 0, tint: 0x1e293b, style: 'parapet' },
    { id: 'sk-pyl-se', x: 14, z: 14, w: 1.8, d: 1.8, h: 12.5, rotY: 0, tint: 0x1e293b, style: 'parapet' },
    // CQB bajo el deck central (ideal escopeta KRM / SMG)
    { id: 'sk-cqb-w', x: -5.5, z: 0, w: 1.5, d: 6.4, h: 2.3, rotY: 0, tint: 0x475569, style: 'crate' },
    { id: 'sk-cqb-e', x: 5.5, z: 0, w: 1.5, d: 6.4, h: 2.3, rotY: 0, tint: 0x475569, style: 'crate' },
    { id: 'sk-cqb-n', x: 0, z: -18, w: 4.0, d: 1.4, h: 1.45, rotY: 0, tint: 0x38bdf8, style: 'crate' },
    { id: 'sk-cqb-s', x: 0, z: 18, w: 4.0, d: 1.4, h: 1.45, rotY: 0, tint: 0x38bdf8, style: 'crate' },
  ],
};

// ---- 5. SANTUARIO ZEN (Dojo Ninja con Árboles Realistas, CQB y Gancho en Tejados) ----
const DOJO_MAP: MapDefinition = {
  id: 'dojo',
  name: 'Santuario Zen',
  shortLabel: 'Santuario',
  styleTag: 'dojo',
  tagline: 'Jardines realistas, tejados bajos escalables, muros CQB y carriles suaves de slide',
  accentHex: '#f472b6',
  halfSize: 64,
  wallHeight: 4.2,
  theme: {
    skyTop: '#2a5d9e',
    skyMid: '#7fa8d4',
    skyHorizon: '#f2dccb',
    fogColor: '#e2d6cd',
    fogNear: 58,
    fogFar: 200,
    hemiSky: '#ffe8d6',
    hemiGround: '#5f5b4e',
    sunColor: '#ffe7be',
    sunIntensity: 2.05,
    environment: 'zen',
  },
  playerSpawn: { x: 0, y: 0, z: 32, yaw: Math.PI },
  botSpawns: [
    [0, 0, -30],
    [-22, 6.2, -18],
    [22, 6.2, -18],
    [-22, 6.2, 18],
    [22, 6.2, 18],
    [-12, 0, 0],
    [12, 0, 0],
    [0, 0, 0],
    [-32, 0, 0],
    [32, 0, 0],
    [0, 7.6, -24],
    [0, 7.6, 24],
  ],
  buildings: [
    // Pagodas laterales bajas para combate ágil y gancho
    { id: 'dj-pag-nw', x: -24, z: -18, w: 14, d: 14, h: 6.2, facadeIdx: 2, roofTint: 0x3b3538, walkable: true },
    { id: 'dj-pag-ne', x: 24, z: -18, w: 14, d: 14, h: 6.2, facadeIdx: 2, roofTint: 0x3b3538, walkable: true },
    { id: 'dj-pag-sw', x: -24, z: 18, w: 14, d: 14, h: 6.2, facadeIdx: 2, roofTint: 0x3b3538, walkable: true },
    { id: 'dj-pag-se', x: 24, z: 18, w: 14, d: 14, h: 6.2, facadeIdx: 2, roofTint: 0x3b3538, walkable: true },
    // Torres/santuarios norte y sur (excelentes puestos de Sniper)
    { id: 'dj-shrine-n', x: 0, z: -38, w: 22, d: 12, h: 7.6, facadeIdx: 0, roofTint: 0x453437, walkable: true },
    { id: 'dj-shrine-s', x: 0, z: 38, w: 22, d: 12, h: 7.6, facadeIdx: 0, roofTint: 0x453437, walkable: true },
  ],
  platforms: [
    // Galerías de madera que conectan las pagodas de cada costado
    { id: 'dj-walk-w', x: -24, z: 0, minY: 5.75, maxY: 6.2, w: 4.4, d: 22, style: 'bridge', tint: 0x5c3d2e },
    { id: 'dj-walk-e', x: 24, z: 0, minY: 5.75, maxY: 6.2, w: 4.4, d: 22, style: 'bridge', tint: 0x5c3d2e },
    // Puentes altos transversales para rotar por el aire
    { id: 'dj-tor-n', x: 0, z: -18, minY: 6.0, maxY: 6.45, w: 34, d: 3.2, style: 'bridge', tint: 0x991b1b },
    { id: 'dj-tor-s', x: 0, z: 18, minY: 6.0, maxY: 6.45, w: 34, d: 3.2, style: 'bridge', tint: 0x991b1b },
    // Parapetos de santuario
    { id: 'dj-par-n', x: 0, z: -32.4, minY: 7.6, maxY: 8.75, w: 12, d: 0.8, style: 'roof_parapet', tint: 0xd6d3d1 },
    { id: 'dj-par-s', x: 0, z: 32.4, minY: 7.6, maxY: 8.75, w: 12, d: 0.8, style: 'roof_parapet', tint: 0xd6d3d1 },
  ],
  ramps: [],
  boostPads: [],
  barriers: [
    { id: 'dj-bar-w', x: -11, z: 0, rotY: 0, w: 0.96, l: 4.8, h: 1.12 },
    { id: 'dj-bar-e', x: 11, z: 0, rotY: 0, w: 0.96, l: 4.8, h: 1.12 },
  ],
  coverCrates: [
    // Muros CQB simétricos del patio central (duelos de escopeta KRM / SMG)
    { id: 'dj-wall-nw', x: -7.5, z: -8.5, w: 6.2, d: 1.2, h: 2.5, rotY: 0.25, tint: 0xd6cfc2, style: 'parapet' },
    { id: 'dj-wall-ne', x: 7.5, z: -8.5, w: 6.2, d: 1.2, h: 2.5, rotY: -0.25, tint: 0xd6cfc2, style: 'parapet' },
    { id: 'dj-wall-sw', x: -7.5, z: 8.5, w: 6.2, d: 1.2, h: 2.5, rotY: -0.25, tint: 0xd6cfc2, style: 'parapet' },
    { id: 'dj-wall-se', x: 7.5, z: 8.5, w: 6.2, d: 1.2, h: 2.5, rotY: 0.25, tint: 0xd6cfc2, style: 'parapet' },
    // Altar / cobertura central baja
    { id: 'dj-mid-altar', x: 0, z: 0, w: 3.6, d: 3.6, h: 1.5, rotY: Math.PI / 4, tint: 0x991b1b, style: 'crate' },
    // Columnas altas de madera bermellón para ganchos ágiles
    { id: 'dj-col-nw', x: -15, z: -26, w: 1.5, d: 1.5, h: 11.2, rotY: 0, tint: 0xb91c1c, style: 'parapet' },
    { id: 'dj-col-ne', x: 15, z: -26, w: 1.5, d: 1.5, h: 11.2, rotY: 0, tint: 0xb91c1c, style: 'parapet' },
    { id: 'dj-col-sw', x: -15, z: 26, w: 1.5, d: 1.5, h: 11.2, rotY: 0, tint: 0xb91c1c, style: 'parapet' },
    { id: 'dj-col-se', x: 15, z: 26, w: 1.5, d: 1.5, h: 11.2, rotY: 0, tint: 0xb91c1c, style: 'parapet' },
  ],
};

// ---- 6. CIUDADELA (Fortaleza Multi-Nivel PvP, CQB Interior y Líneas de Sniper) ----
const CITADEL_MAP: MapDefinition = {
  id: 'citadel',
  name: 'Ciudadela',
  shortLabel: 'Ciudadela',
  styleTag: 'pvp',
  tagline: 'Fortaleza simétrica: núcleo CQB cerrado, muros altos de gancho y balcones de sniper',
  accentHex: '#f59e0b',
  halfSize: 66,
  wallHeight: 5.5,
  theme: {
    skyTop: '#244b7a',
    skyMid: '#6893ba',
    skyHorizon: '#e8d8c3',
    fogColor: '#d9cfc2',
    fogNear: 60,
    fogFar: 205,
    hemiSky: '#fdecd2',
    hemiGround: '#6b6052',
    sunColor: '#ffebc2',
    sunIntensity: 2.1,
    environment: 'citadel',
  },
  playerSpawn: { x: 0, y: 0, z: 42, yaw: Math.PI },
  botSpawns: [
    [0, 0, -40],
    [-34, 8.8, 0],
    [34, 8.8, 0],
    [0, 0, 0],
    [-16, 0, -18],
    [16, 0, -18],
    [-16, 0, 18],
    [16, 0, 18],
    [-26, 6.2, -32],
    [26, 6.2, -32],
    [-26, 6.2, 32],
    [26, 6.2, 32],
  ],
  buildings: [
    // Bastiones laterales altos (líneas largas de francotirador)
    { id: 'ct-bast-w', x: -36, z: 0, w: 12, d: 34, h: 8.8, facadeIdx: 0, roofTint: 0xcabaa3, walkable: true },
    { id: 'ct-bast-e', x: 36, z: 0, w: 12, d: 34, h: 8.8, facadeIdx: 0, roofTint: 0xcabaa3, walkable: true },
    // Cuatro torres de esquina conectables por gancho
    { id: 'ct-nw', x: -28, z: -34, w: 14, d: 12, h: 6.2, facadeIdx: 2, roofTint: 0xb9a892, walkable: true },
    { id: 'ct-ne', x: 28, z: -34, w: 14, d: 12, h: 6.2, facadeIdx: 2, roofTint: 0xb9a892, walkable: true },
    { id: 'ct-sw', x: -28, z: 34, w: 14, d: 12, h: 6.2, facadeIdx: 2, roofTint: 0xb9a892, walkable: true },
    { id: 'ct-se', x: 28, z: 34, w: 14, d: 12, h: 6.2, facadeIdx: 2, roofTint: 0xb9a892, walkable: true },
  ],
  platforms: [
    // Pasarela elevada central (cruza sobre la sala CQB)
    { id: 'ct-br-mid', x: 0, z: 0, minY: 6.0, maxY: 6.5, w: 60, d: 4.5, style: 'bridge', tint: 0x475569 },
    // Balcones norte y sur para rotaciones rápidas
    { id: 'ct-br-n', x: 0, z: -34, minY: 5.75, maxY: 6.2, w: 42, d: 4.2, style: 'balcony', tint: 0x57534e },
    { id: 'ct-br-s', x: 0, z: 34, minY: 5.75, maxY: 6.2, w: 42, d: 4.2, style: 'balcony', tint: 0x57534e },
    // Parapetos de almenas en bastiones
    { id: 'ct-par-w', x: -30.5, z: 0, minY: 8.8, maxY: 10.1, w: 0.9, d: 18, style: 'roof_parapet', tint: 0xd6c6b2 },
    { id: 'ct-par-e', x: 30.5, z: 0, minY: 8.8, maxY: 10.1, w: 0.9, d: 18, style: 'roof_parapet', tint: 0xd6c6b2 },
  ],
  ramps: [],
  boostPads: [],
  barriers: [
    { id: 'ct-bar-n', x: 0, z: -22, rotY: Math.PI / 2, w: 0.96, l: 5.2, h: 1.12 },
    { id: 'ct-bar-s', x: 0, z: 22, rotY: Math.PI / 2, w: 0.96, l: 5.2, h: 1.12 },
  ],
  coverCrates: [
    // Cámara CQB cerrada en el centro (combate intenso con escopeta KRM / SMG)
    { id: 'ct-cqb-nw', x: -8.5, z: -8.5, w: 6.5, d: 1.5, h: 3.4, rotY: 0, tint: 0x78716c, style: 'parapet' },
    { id: 'ct-cqb-ne', x: 8.5, z: -8.5, w: 6.5, d: 1.5, h: 3.4, rotY: 0, tint: 0x78716c, style: 'parapet' },
    { id: 'ct-cqb-sw', x: -8.5, z: 8.5, w: 6.5, d: 1.5, h: 3.4, rotY: 0, tint: 0x78716c, style: 'parapet' },
    { id: 'ct-cqb-se', x: 8.5, z: 8.5, w: 6.5, d: 1.5, h: 3.4, rotY: 0, tint: 0x78716c, style: 'parapet' },
    { id: 'ct-cqb-l', x: -11, z: 0, w: 1.5, d: 8.2, h: 3.4, rotY: 0, tint: 0x57534e, style: 'parapet' },
    { id: 'ct-cqb-r', x: 11, z: 0, w: 1.5, d: 8.2, h: 3.4, rotY: 0, tint: 0x57534e, style: 'parapet' },
    // Cajas bajas tácticas dentro del santuario central
    { id: 'ct-box-w', x: -4.2, z: -2.5, w: 2.2, d: 1.5, h: 1.35, rotY: 0.3, tint: 0xe68b3e, style: 'crate' },
    { id: 'ct-box-e', x: 4.2, z: 2.5, w: 2.2, d: 1.5, h: 1.35, rotY: 0.3, tint: 0xe68b3e, style: 'crate' },
    // Torres/pilares estrechos de gancho en los pasillos de slide
    { id: 'ct-arch-nw', x: -18, z: -21, w: 2.0, d: 2.0, h: 12.2, rotY: 0, tint: 0x44403c, style: 'parapet' },
    { id: 'ct-arch-ne', x: 18, z: -21, w: 2.0, d: 2.0, h: 12.2, rotY: 0, tint: 0x44403c, style: 'parapet' },
    { id: 'ct-arch-sw', x: -18, z: 21, w: 2.0, d: 2.0, h: 12.2, rotY: 0, tint: 0x44403c, style: 'parapet' },
    { id: 'ct-arch-se', x: 18, z: 21, w: 2.0, d: 2.0, h: 12.2, rotY: 0, tint: 0x44403c, style: 'parapet' },
  ],
};

export const MAP_CATALOG: Record<MapId, MapDefinition> = {
  nuketown: NUKETOWN_MAP,
  rooftops: ROOFTOPS_MAP,
  skyline: SKYLINE_MAP,
  dojo: DOJO_MAP,
  citadel: CITADEL_MAP,
  warehouse: WAREHOUSE_MAP,
  patio: PATIO_MAP,
};
