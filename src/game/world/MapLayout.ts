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

export interface AABBCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

/**
 * Clean symmetrical-yet-varied coastal arcade district layout.
 * Central plaza (radius ~36m) stays wide open for PvP duels & drifting.
 * Wide 18m boulevards connect the 4 corner city blocks.
 */
export const BUILDINGS: BuildingDef[] = [
  // NE Block
  { id: 'b-ne-1', x: 56, z: -56, w: 22, d: 22, h: 24, facadeIdx: 0, roofTint: 0xd8d1c5, hasCrown: true },
  { id: 'b-ne-2', x: 86, z: -52, w: 18, d: 26, h: 34, facadeIdx: 1, roofTint: 0x9aa8b8, hasCrown: true },
  { id: 'b-ne-3', x: 56, z: -88, w: 24, d: 18, h: 18, facadeIdx: 2, roofTint: 0xdccbc0 },
  { id: 'b-ne-4', x: 92, z: -88, w: 20, d: 20, h: 42, facadeIdx: 3, roofTint: 0xb7c2cc, hasCrown: true },

  // NW Block
  { id: 'b-nw-1', x: -56, z: -56, w: 22, d: 22, h: 28, facadeIdx: 1, roofTint: 0x97a8ba, hasCrown: true },
  { id: 'b-nw-2', x: -88, z: -54, w: 20, d: 24, h: 21, facadeIdx: 2, roofTint: 0xdcc9bc },
  { id: 'b-nw-3', x: -56, z: -88, w: 24, d: 18, h: 36, facadeIdx: 0, roofTint: 0xd8d0c3, hasCrown: true },
  { id: 'b-nw-4', x: -92, z: -88, w: 20, d: 20, h: 17, facadeIdx: 3, roofTint: 0xc2ccd4 },

  // SE Block
  { id: 'b-se-1', x: 56, z: 56, w: 22, d: 22, h: 20, facadeIdx: 2, roofTint: 0xdcc7ba },
  { id: 'b-se-2', x: 88, z: 56, w: 20, d: 22, h: 32, facadeIdx: 3, roofTint: 0xb8c3ce, hasCrown: true },
  { id: 'b-se-3', x: 56, z: 88, w: 24, d: 18, h: 27, facadeIdx: 1, roofTint: 0x97a6b8, hasCrown: true },
  { id: 'b-se-4', x: 92, z: 88, w: 20, d: 20, h: 19, facadeIdx: 0, roofTint: 0xd9d2c5 },

  // SW Block
  { id: 'b-sw-1', x: -56, z: 56, w: 22, d: 22, h: 30, facadeIdx: 3, roofTint: 0xb6c3cf, hasCrown: true },
  { id: 'b-sw-2', x: -88, z: 56, w: 20, d: 22, h: 22, facadeIdx: 0, roofTint: 0xd8d1c4 },
  { id: 'b-sw-3', x: -56, z: 88, w: 24, d: 18, h: 16, facadeIdx: 2, roofTint: 0xddcabf },
  { id: 'b-sw-4', x: -92, z: 88, w: 20, d: 20, h: 38, facadeIdx: 1, roofTint: 0x99a9bb, hasCrown: true },

  // Outer perimeter skyline landmarks (decorative visual framing)
  { id: 'b-out-1', x: 0, z: -116, w: 30, d: 16, h: 22, facadeIdx: 0, roofTint: 0xd8d1c4, hasCrown: true },
  { id: 'b-out-2', x: 0, z: 116, w: 30, d: 16, h: 18, facadeIdx: 2, roofTint: 0xdcc7ba },
  { id: 'b-out-3', x: -116, z: 0, w: 16, d: 28, h: 26, facadeIdx: 3, roofTint: 0xb6c3cf, hasCrown: true },
  { id: 'b-out-4', x: 116, z: 0, w: 16, d: 28, h: 24, facadeIdx: 1, roofTint: 0x98a8b8, hasCrown: true },
];

export const RAMPS: RampDef[] = [
  // Central twin launch ramps facing N/S and E/W
  { id: 'r-c-n', x: 0, z: -18, w: 7.5, l: 10.5, h: 2.8, rotY: Math.PI },
  { id: 'r-c-s', x: 0, z: 18, w: 7.5, l: 10.5, h: 2.8, rotY: 0 },
  { id: 'r-c-e', x: 18, z: 0, w: 7.5, l: 10.5, h: 2.8, rotY: Math.PI / 2 },
  { id: 'r-c-w', x: -18, z: 0, w: 7.5, l: 10.5, h: 2.8, rotY: -Math.PI / 2 },

  // Outer avenue stunt kickers
  { id: 'r-out-1', x: 34, z: -72, w: 8.5, l: 12, h: 3.4, rotY: 0 },
  { id: 'r-out-2', x: -34, z: 72, w: 8.5, l: 12, h: 3.4, rotY: Math.PI },
  { id: 'r-out-3', x: 72, z: 34, w: 8.5, l: 12, h: 3.4, rotY: -Math.PI / 2 },
  { id: 'r-out-4', x: -72, z: -34, w: 8.5, l: 12, h: 3.4, rotY: Math.PI / 2 },
];

export const BOOST_PADS: BoostPadDef[] = [
  { id: 'bp-n', x: 0, z: -48, w: 6.5, l: 9.5, rotY: 0, dirX: 0, dirZ: 1 },
  { id: 'bp-s', x: 0, z: 48, w: 6.5, l: 9.5, rotY: Math.PI, dirX: 0, dirZ: -1 },
  { id: 'bp-e', x: 48, z: 0, w: 6.5, l: 9.5, rotY: -Math.PI / 2, dirX: -1, dirZ: 0 },
  { id: 'bp-w', x: -48, z: 0, w: 6.5, l: 9.5, rotY: Math.PI / 2, dirX: 1, dirZ: 0 },
];

export const BUILDING_COLLIDERS: AABBCollider[] = BUILDINGS.map((b) => ({
  minX: b.x - b.w / 2,
  maxX: b.x + b.w / 2,
  minZ: b.z - b.d / 2,
  maxZ: b.z + b.d / 2,
  maxY: b.h,
}));

/**
 * Computes ground / ramp surface height at world coordinate (x, z).
 * Used both for placing actors flush and driving smoothly up curved stunt ramps.
 */
export function sampleGroundHeight(x: number, z: number): { height: number; slopePitch: number; onRamp: boolean } {
  let maxH = 0;
  let pitch = 0;
  let onRamp = false;

  for (const r of RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    const cos = Math.cos(-r.rotY);
    const sin = Math.sin(-r.rotY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    if (Math.abs(lx) <= r.w * 0.5 + 0.6 && Math.abs(lz) <= r.l * 0.5) {
      const t = (lz + r.l * 0.5) / r.l; // 0 at base, 1 at high lip
      // Smooth slight quadratic curve matches extruded ramp geometry
      const h = r.h * (0.25 * t + 0.75 * t * t);
      if (h > maxH) {
        maxH = h;
        const slope = (r.h * (0.25 + 1.5 * t)) / r.l;
        pitch = Math.atan(slope);
        onRamp = true;
      }
    }
  }

  return { height: maxH, slopePitch: pitch, onRamp };
}
