/**
 * chibiNinjaShader.ts
 * 1) Shader PBR instanciado (`onBeforeCompile` sobre MeshStandardMaterial) para tintar
 *    en tiempo real por zonas sobre una ÚNICA textura base horneada (`Material.001_baseColor.png`)
 *    sin perder el sombreado, oclusión ambiental ni los pliegues originales.
 * 2) Texturas procedurales en Canvas (SRGBColorSpace) fieles al Chibi Ninja de referencia
 *    para cabello espigado, banda naranja, tela trasera azul-gris, rostro expresivo y túnica.
 */

import * as THREE from 'three';

export interface ChibiZoneColors {
  suit: string;
  belt: string;
  skin: string;
  blade: string;
  hair: string;
  mask: string;
  eye: string;
}

export const DEFAULT_CHIBI_COLORS: ChibiZoneColors = {
  suit: '#46392e',   // Túnica marrón espresso ninja
  belt: '#f07c24',   // Banda frontal y faja de cintura naranja vibrante
  skin: '#cf956f',   // Piel cálida chibi
  blade: '#cbd5e1',  // Filo acero / detalles metálicos
  hair: '#c8c5bf',   // Cabello espigado gris plateado
  mask: '#2e3338',   // Antifaz carbón mate
  eye: '#2d96d6',    // Iris azul anime brillante
};

export interface ChibiZoneShaderHandle {
  material: THREE.MeshStandardMaterial;
  updateColors: (colors: Partial<ChibiZoneColors>) => void;
  setHitFlash: (amount: number) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Envuelve un material (o crea uno nuevo con `baseMap`) con un shader por zonas en tiempo real
 * que detecta las regiones típicas del Chibi Ninja (`Material.001_baseColor.png`):
 *   - Naranja saturado  -> belt (banda frontal + faja)
 *   - Azul medio/claro  -> eye (iris) / wrap
 *   - Durazno / piel    -> skin (rostro, orejas, manos, dedos)
 *   - Gris claro/medio  -> hair (cabello espigado + mechones)
 *   - Carbón muy oscuro -> mask (antifaz + muñequeras)
 *   - Marrón oscuro     -> suit (túnica + pantalón)
 * Preserva el sombreado horneado multiplicando el color objetivo por la luminancia relativa.
 */
export function createChibiZoneMaterial(
  baseMap: THREE.Texture | null,
  initialColors?: Partial<ChibiZoneColors>,
  opts?: { roughness?: number; metalness?: number; side?: THREE.Side }
): ChibiZoneShaderHandle {
  const c = { ...DEFAULT_CHIBI_COLORS, ...initialColors };

  const uniforms = {
    uColorSuit: { value: new THREE.Color(c.suit) },
    uColorBelt: { value: new THREE.Color(c.belt) },
    uColorHair: { value: new THREE.Color(c.hair) },
    uColorMask: { value: new THREE.Color(c.mask) },
    uColorSkin: { value: new THREE.Color(c.skin) },
    uColorEye: { value: new THREE.Color(c.eye) },
    uHitFlash: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    map: baseMap ?? undefined,
    color: 0xffffff,
    roughness: opts?.roughness ?? 0.68,
    metalness: opts?.metalness ?? 0.06,
    side: opts?.side ?? THREE.FrontSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uColorSuit = uniforms.uColorSuit;
    shader.uniforms.uColorBelt = uniforms.uColorBelt;
    shader.uniforms.uColorHair = uniforms.uColorHair;
    shader.uniforms.uColorMask = uniforms.uColorMask;
    shader.uniforms.uColorSkin = uniforms.uColorSkin;
    shader.uniforms.uColorEye = uniforms.uColorEye;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;

    shader.fragmentShader =
      `
      uniform vec3 uColorSuit;
      uniform vec3 uColorBelt;
      uniform vec3 uColorHair;
      uniform vec3 uColorMask;
      uniform vec3 uColorSkin;
      uniform vec3 uColorEye;
      uniform float uHitFlash;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      {
        vec3 base = diffuseColor.rgb;
        float maxC = max(base.r, max(base.g, base.b));
        float minC = min(base.r, min(base.g, base.b));
        float sat = maxC > 0.001 ? (maxC - minC) / maxC : 0.0;
        float lum = dot(base, vec3(0.299, 0.587, 0.114));

        // 1) Banda y faja naranja (alta saturación cálida rojo > verde > azul)
        float isOrange = smoothstep(0.32, 0.58, sat)
          * smoothstep(0.18, 0.42, base.r - base.b)
          * smoothstep(0.06, 0.22, base.r - base.g)
          * smoothstep(0.04, 0.16, base.g - base.b);

        // 2) Iris azul brillante (baja componente roja, azul dominante)
        float isBlueEye = smoothstep(0.28, 0.55, sat)
          * smoothstep(0.08, 0.22, base.b - base.r);

        // 3) Piel cálida (luminancia media-alta, tono durazno moderado)
        float isSkin = smoothstep(0.10, 0.28, sat) * (1.0 - smoothstep(0.50, 0.72, sat))
          * smoothstep(0.24, 0.46, lum)
          * smoothstep(0.04, 0.14, base.r - base.b)
          * (1.0 - isOrange);

        // 4) Cabello gris-plata (baja saturación, luminancia media-alta)
        float isHair = (1.0 - smoothstep(0.07, 0.19, sat))
          * smoothstep(0.28, 0.50, lum)
          * (1.0 - smoothstep(0.82, 0.94, lum));

        // 5) Antifaz / negro carbón mate (muy oscuro, baja saturación)
        float isMask = (1.0 - smoothstep(0.16, 0.34, sat))
          * (1.0 - smoothstep(0.09, 0.18, lum))
          * smoothstep(0.015, 0.04, lum);

        // 6) Túnica / pantalón marrón oscuro
        float isSuit = smoothstep(0.08, 0.25, sat)
          * smoothstep(0.06, 0.12, lum)
          * (1.0 - smoothstep(0.24, 0.36, lum))
          * (1.0 - isOrange) * (1.0 - isSkin);

        vec3 recolored = base;
        float shadeOrange = clamp(lum / 0.36, 0.22, 1.85);
        float shadeEye    = clamp(lum / 0.28, 0.25, 1.75);
        float shadeSkin   = clamp(lum / 0.42, 0.32, 1.65);
        float shadeHair   = clamp(lum / 0.56, 0.28, 1.65);
        float shadeMask   = clamp(lum / 0.075, 0.25, 2.0);
        float shadeSuit   = clamp(lum / 0.14, 0.25, 1.95);

        recolored = mix(recolored, uColorSuit * shadeSuit, isSuit);
        recolored = mix(recolored, uColorMask * shadeMask, isMask * 0.92);
        recolored = mix(recolored, uColorHair * shadeHair, isHair);
        recolored = mix(recolored, uColorSkin * shadeSkin, isSkin);
        recolored = mix(recolored, uColorEye  * shadeEye,  isBlueEye);
        recolored = mix(recolored, uColorBelt * shadeOrange, isOrange);

        diffuseColor.rgb = mix(recolored, vec3(1.0), clamp(uHitFlash * 0.55, 0.0, 0.65));
      }
      `
    );
  };
  material.customProgramCacheKey = () => 'chibi_ninja_zone_tint_v1';

  return {
    material,
    updateColors(next: Partial<ChibiZoneColors>) {
      if (next.suit) uniforms.uColorSuit.value.set(next.suit);
      if (next.belt) uniforms.uColorBelt.value.set(next.belt);
      if (next.hair) uniforms.uColorHair.value.set(next.hair);
      if (next.mask) uniforms.uColorMask.value.set(next.mask);
      if (next.skin) uniforms.uColorSkin.value.set(next.skin);
      if (next.eye) uniforms.uColorEye.value.set(next.eye);
    },
    setHitFlash(amount: number) {
      uniforms.uHitFlash.value = amount;
      material.emissive.setHex(0xffffff);
      material.emissiveIntensity = amount * 0.42;
    },
    dispose() {
      material.dispose();
    },
  };
}

// ---- Texturas procedurales estilizadas (escala de grises/sombreado para tintado limpio) ----

export function createChibiHairTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#f4f4f2');
  g.addColorStop(0.55, '#d6d4cf');
  g.addColorStop(1, '#8c8982');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Vetados verticales suaves estilo mechones pintados
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * 256;
    const w = 2 + (i % 3) * 1.4;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(55,52,48,0.16)';
    ctx.fillRect(x, 0, w, 256);
  }
  return finalizeTexture(c, 1, 1);
}

export function createChibiHeadbandTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#c2c2c2');
  g.addColorStop(0.18, '#f0f0f0');
  g.addColorStop(0.5, '#dcdcdc');
  g.addColorStop(0.84, '#f2f2f2');
  g.addColorStop(1, '#a8a8a8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  // Pliegues horizontales de tela arrugada
  for (let i = 0; i < 9; i++) {
    const y = 14 + i * 12;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(60,40,20,0.22)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(64, y + ((i % 2 === 0 ? 1 : -1) * 5), 192, y - ((i % 2 === 0 ? 1 : -1) * 4), 256, y);
    ctx.stroke();
  }
  return finalizeTexture(c, 2, 1);
}

export function createChibiWrapTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#d4d8dc';
  ctx.fillRect(0, 0, 256, 128);
  // Vendas/franjas finas horizontales para la tela trasera de la cabeza
  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = (y / 8) % 2 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, y, 256, 3);
  }
  // Sombra suave inferior
  const sg = ctx.createLinearGradient(0, 0, 0, 128);
  sg.addColorStop(0, 'rgba(0,0,0,0.28)');
  sg.addColorStop(0.25, 'rgba(0,0,0,0)');
  sg.addColorStop(0.85, 'rgba(0,0,0,0.08)');
  sg.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, 256, 128);
  return finalizeTexture(c, 2, 1);
}

export function createChibiTunicTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, 256, 256);

  // Micro-textura de tela tejida suave
  for (let y = 0; y < 256; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, y, 256, 2);
  }
  // Pliegues verticales y sombra de dobladillo
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,255,255,0.14)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.02)');
  g.addColorStop(1, 'rgba(0,0,0,0.26)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return finalizeTexture(c, 1, 1);
}

export function createChibiEyeIrisTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Esclera blanca suave
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.ellipse(128, 128, 118, 122, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sombra sutil del párpado superior sobre el blanco
  const lid = ctx.createLinearGradient(0, 0, 0, 96);
  lid.addColorStop(0, 'rgba(30,41,59,0.34)');
  lid.addColorStop(1, 'rgba(30,41,59,0)');
  ctx.fillStyle = lid;
  ctx.fillRect(0, 0, 256, 96);

  return finalizeTexture(c, 1, 1);
}
