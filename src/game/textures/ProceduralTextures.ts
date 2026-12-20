import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphalt: THREE.CanvasTexture;
  roadStripe: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  plaza: THREE.CanvasTexture;
  facades: THREE.CanvasTexture[];
  rampChevron: THREE.CanvasTexture;
  boostPad: THREE.CanvasTexture;
  groundGrass: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrap = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function makeAsphaltCanvas(): HTMLCanvasElement {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rnd = seededRandom(101);

  ctx.fillStyle = '#333942';
  ctx.fillRect(0, 0, size, size);

  // Subtle macro tonal patching
  for (let i = 0; i < 42; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 24 + rnd() * 76;
    const shade = Math.floor(42 + rnd() * 20);
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.22)`);
    g.addColorStop(1, 'rgba(51, 57, 66, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine mineral aggregate speckle
  for (let i = 0; i < 5500; i++) {
    const x = Math.floor(rnd() * size);
    const y = Math.floor(rnd() * size);
    const light = rnd() > 0.45 ? 95 + Math.floor(rnd() * 40) : 26 + Math.floor(rnd() * 22);
    ctx.fillStyle = `rgba(${light}, ${light + 3}, ${light + 7}, ${0.14 + rnd() * 0.16})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear lanes
  ctx.fillStyle = 'rgba(20, 23, 28, 0.16)';
  ctx.fillRect(102, 0, 48, size);
  ctx.fillRect(size - 150, 0, 48, size);

  return c;
}

function makeRoadStripeCanvas(): HTMLCanvasElement {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(makeAsphaltCanvas(), 0, 0);

  // Outer crisp white shoulder lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.fillRect(22, 0, 12, h);
  ctx.fillRect(w - 34, 0, 12, h);

  // Center dashed amber double-line vibe
  ctx.fillStyle = 'rgba(245, 174, 46, 0.92)';
  for (let y = 18; y < h; y += 128) {
    ctx.fillRect(w / 2 - 14, y, 10, 74);
    ctx.fillRect(w / 2 + 4, y, 10, 74);
  }

  // Subtle weathered edge scuffs
  ctx.strokeStyle = 'rgba(20, 22, 26, 0.25)';
  ctx.lineWidth = 2;
  for (let y = 0; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(w / 2 - 16, y);
    ctx.lineTo(w / 2 + 16, y + 6);
    ctx.stroke();
  }

  return c;
}

function makeSidewalkCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rnd = seededRandom(202);

  ctx.fillStyle = '#c8c3b8';
  ctx.fillRect(0, 0, size, size);

  // Paving tiles 4x4 with subtle color variance
  const step = size / 4;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const delta = Math.floor((rnd() - 0.5) * 14);
      ctx.fillStyle = `rgb(${198 + delta}, ${194 + delta}, ${184 + delta})`;
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
      // Subtle bevel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, 2);
      ctx.fillRect(gx * step + 2, gy * step + 2, 2, step - 4);
    }
  }

  // Fine sand speckle
  for (let i = 0; i < 900; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const v = rnd() > 0.5 ? 235 : 130;
    ctx.fillStyle = `rgba(${v},${v},${v - 8},0.12)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Grout joints
  ctx.strokeStyle = 'rgba(84, 80, 74, 0.45)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }

  return c;
}

function makePlazaCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rnd = seededRandom(303);

  ctx.fillStyle = '#d7d1c5';
  ctx.fillRect(0, 0, size, size);

  const step = 64;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const checker = (gx + gy) % 2 === 0;
      const d = Math.floor((rnd() - 0.5) * 10);
      ctx.fillStyle = checker
        ? `rgb(${216 + d}, ${209 + d}, ${196 + d})`
        : `rgb(${199 + d}, ${193 + d}, ${181 + d})`;
      ctx.fillRect(gx * step + 1, gy * step + 1, step - 2, step - 2);
    }
  }

  ctx.strokeStyle = 'rgba(110, 102, 92, 0.3)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }
  return c;
}

function makeFacadeCanvas(
  seed: number,
  wallBase: string,
  trimColor: string,
  glassTop: string,
  glassBottom: string,
  cols: number,
  rows: number,
  hasBalconyBands: boolean
): HTMLCanvasElement {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rnd = seededRandom(seed);

  ctx.fillStyle = wallBase;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical plaster/panel variance
  for (let x = 0; x < w; x += 64) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, 0, 64, h);
  }

  // Soft vertical AO near bottom ground floor
  const aoGrad = ctx.createLinearGradient(0, h - 110, 0, h);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
  aoGrad.addColorStop(1, 'rgba(20,25,35,0.22)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, h - 110, w, 110);

  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    // Floor slab ledge
    ctx.fillStyle = trimColor;
    ctx.fillRect(0, y0, w, hasBalconyBands ? 12 : 6);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y0 + (hasBalconyBands ? 12 : 6), w, 4);

    for (let col = 0; col < cols; col++) {
      const x0 = col * cellW;
      const padX = cellW * 0.16;
      const padY = cellH * 0.22;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 1.65;

      // Window outer recessed frame
      ctx.fillStyle = 'rgba(20,28,38,0.65)';
      ctx.fillRect(x0 + padX - 3, y0 + padY - 3, ww + 6, wh + 6);

      // Painted glass gradient
      const gg = ctx.createLinearGradient(0, y0 + padY, 0, y0 + padY + wh);
      gg.addColorStop(0, glassTop);
      gg.addColorStop(1, glassBottom);
      ctx.fillStyle = gg;
      ctx.fillRect(x0 + padX, y0 + padY, ww, wh);

      // Diagonal sun reflection streak
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(x0 + padX + ww * 0.12, y0 + padY);
      ctx.lineTo(x0 + padX + ww * 0.36, y0 + padY);
      ctx.lineTo(x0 + padX + ww * 0.14, y0 + padY + wh);
      ctx.lineTo(x0 + padX, y0 + padY + wh);
      ctx.closePath();
      ctx.fill();

      // Occasional warm lit interior blind/tint
      if (rnd() > 0.72) {
        ctx.fillStyle = 'rgba(255, 224, 168, 0.28)';
        ctx.fillRect(x0 + padX, y0 + padY, ww, wh * 0.48);
      }

      // Mullion dividers
      ctx.fillStyle = 'rgba(24, 34, 48, 0.72)';
      ctx.fillRect(x0 + padX + ww * 0.5 - 1.5, y0 + padY, 3, wh);
      ctx.fillRect(x0 + padX, y0 + padY + wh * 0.55 - 1.5, ww, 3);

      // Window sill
      ctx.fillStyle = trimColor;
      ctx.fillRect(x0 + padX - 5, y0 + padY + wh + 1, ww + 10, 6);
    }
  }

  return c;
}

function makeRampChevronCanvas(): HTMLCanvasElement {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#2d3748';
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic diamond plate lines
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (let i = -h; i < h + w; i += 24) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(w, i + w);
    ctx.stroke();
  }

  // Side hazard rails
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 22, h);
  ctx.fillRect(w - 22, 0, 22, h);
  ctx.fillStyle = '#1e293b';
  for (let y = 0; y < h; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(22, y + 18);
    ctx.lineTo(22, y + 36);
    ctx.lineTo(0, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w - 22, y);
    ctx.lineTo(w, y + 18);
    ctx.lineTo(w, y + 36);
    ctx.lineTo(w - 22, y + 18);
    ctx.closePath();
    ctx.fill();
  }

  // Upward painted chevron arrows
  for (let y = 60; y < h; y += 112) {
    ctx.strokeStyle = '#ff7b1c';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(56, y + 48);
    ctx.lineTo(w / 2, y);
    ctx.lineTo(w - 56, y + 48);
    ctx.stroke();
  }

  return c;
}

function makeBoostPadCanvas(): HTMLCanvasElement {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#162332';
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle = '#0ea5e9';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, s - 16, s - 16);

  for (let i = 0; i < 3; i++) {
    const y = 62 + i * 68;
    ctx.strokeStyle = i === 0 ? '#fde047' : i === 1 ? '#38bdf8' : '#0284c7';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(46, y + 38);
    ctx.lineTo(s / 2, y - 16);
    ctx.lineTo(s - 46, y + 38);
    ctx.stroke();
  }

  return c;
}

function makeGroundGrassCanvas(): HTMLCanvasElement {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rnd = seededRandom(404);

  ctx.fillStyle = '#5c8452';
  ctx.fillRect(0, 0, s, s);

  for (let i = 0; i < 40; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = 18 + rnd() * 44;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const warm = rnd() > 0.5;
    g.addColorStop(0, warm ? 'rgba(116, 152, 88, 0.35)' : 'rgba(70, 108, 66, 0.35)');
    g.addColorStop(1, 'rgba(92, 132, 82, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(140,178,105,0.2)' : 'rgba(54,84,48,0.22)';
    ctx.fillRect(rnd() * s, rnd() * s, 2, 4);
  }
  return c;
}

function makeContactShadowCanvas(): HTMLCanvasElement {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.14, s / 2, s / 2, s * 0.49);
  g.addColorStop(0, 'rgba(12, 16, 24, 0.72)');
  g.addColorStop(0.55, 'rgba(12, 16, 24, 0.36)');
  g.addColorStop(1, 'rgba(12, 16, 24, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return c;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(maxAnisotropy, 6);

  const asphalt = finalizeTexture(makeAsphaltCanvas(), aniso, 16, 16);
  const roadStripe = finalizeTexture(makeRoadStripeCanvas(), aniso, 1, 8);
  const sidewalk = finalizeTexture(makeSidewalkCanvas(), aniso, 6, 6);
  const plaza = finalizeTexture(makePlazaCanvas(), aniso, 8, 8);

  const facades = [
    finalizeTexture(
      makeFacadeCanvas(11, '#dfd6c7', '#efe9dd', '#4b7ea1', '#25445c', 4, 4, true),
      aniso,
      1,
      1
    ),
    finalizeTexture(
      makeFacadeCanvas(22, '#6c8499', '#a9bccb', '#2b5575', '#173145', 5, 6, false),
      aniso,
      1,
      1
    ),
    finalizeTexture(
      makeFacadeCanvas(33, '#d48b6c', '#f0ddd1', '#456b82', '#223847', 3, 4, true),
      aniso,
      1,
      1
    ),
    finalizeTexture(
      makeFacadeCanvas(44, '#c7cfd6', '#e7edf2', '#35667e', '#1a3647', 4, 5, false),
      aniso,
      1,
      1
    ),
  ];

  const rampChevron = finalizeTexture(makeRampChevronCanvas(), aniso, 1, 1, false);
  const boostPad = finalizeTexture(makeBoostPadCanvas(), aniso, 1, 1, false);
  const groundGrass = finalizeTexture(makeGroundGrassCanvas(), aniso, 22, 22);
  const contactShadow = finalizeTexture(makeContactShadowCanvas(), 1, 1, 1, false);

  return {
    asphalt,
    roadStripe,
    sidewalk,
    plaza,
    facades,
    rampChevron,
    boostPad,
    groundGrass,
    contactShadow,
    dispose() {
      asphalt.dispose();
      roadStripe.dispose();
      sidewalk.dispose();
      plaza.dispose();
      facades.forEach((f) => f.dispose());
      rampChevron.dispose();
      boostPad.dispose();
      groundGrass.dispose();
      contactShadow.dispose();
    },
  };
}
