/**
 * WorldBuilder.ts
 * Construye dinámicamente cualquiera de los 3 mapas PvP definidos en `mapDefs.ts`:
 *   - 'rooftops'  : Azoteas con 3+ edificios conectados, puentes aéreos y bordes brillantes para gancho.
 *   - 'warehouse' : Almacén industrial cerrado con contenedores corrugados, pasarelas elevadas y tragaluces.
 *   - 'patio'     : Patio Urbano clásico con plaza simétrica, casas laterales, balcones y rampas.
 *
 * Optimizado para móvil: reutiliza materiales, geometrías base e `InstancedMesh`, y limpia
 * todo correctamente con `dispose()` al cambiar de mapa.
 */

import * as THREE from 'three';
import type { ProceduralTexturePack } from '../textures/ProceduralTextures';
import {
  ACTIVE_MAP,
  BARRIERS,
  BOOST_PADS,
  BUILDINGS,
  COVER_CRATES,
  PLATFORMS,
  RAMPS,
  type MapDefinition,
} from './MapLayout';

export interface WorldRefs {
  root: THREE.Group;
  boostMeshes: THREE.Mesh[];
  dispose: () => void;
}

function makeContainerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, c.width, c.height);
  for (let x = 0; x < c.width; x += 12) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillRect(x, 0, 4, c.height);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(x + 4, 0, 3, c.height);
  }
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, c.width - 6, c.height - 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function makeIndustrialFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#363d47';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  // Líneas de seguridad sutiles
  ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
  ctx.fillRect(0, 246, 256, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}

function createSkyDome(map: MapDefinition): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(420, 20, 14);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(map.theme.skyTop) },
      midColor: { value: new THREE.Color(map.theme.skyMid) },
      horizonColor: { value: new THREE.Color(map.theme.skyHorizon) },
      sunDir: { value: new THREE.Vector3(0.55, 0.52, 0.42).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.22, 0.88, h));
        float sunDot = max(dot(normalize(vWorldDir), sunDir), 0.0);
        col += vec3(1.0, 0.94, 0.8) * pow(sunDot, 140.0) * 0.78;
        col += vec3(1.0, 0.9, 0.72) * pow(sunDot, 12.0) * 0.14;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

function createCurvedRampGeometry(w: number, l: number, h: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-l / 2, 0);
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const z = -l / 2 + t * l;
    const y = h * (0.25 * t + 0.75 * t * t);
    shape.lineTo(z, y);
  }
  shape.lineTo(l / 2, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorld(textures: ProceduralTexturePack, mapDef: MapDefinition = ACTIVE_MAP): WorldRefs {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const boostMeshes: THREE.Mesh[] = [];
  const hs = mapDef.halfSize;
  const wh = mapDef.wallHeight;
  const env = mapDef.theme.environment;

  // 1. Cielo degradado adaptado al tema del mapa
  const sky = createSkyDome(mapDef);
  root.add(sky);
  disposables.push(sky.geometry, sky.material as THREE.Material);

  // Texturas extra ligeras para contenedores y suelo industrial
  const containerTex = makeContainerTexture();
  const indFloorTex = env === 'industrial' ? makeIndustrialFloorTexture() : null;
  disposables.push(containerTex);
  if (indFloorTex) disposables.push(indFloorTex);

  // 2. Entorno exterior extendido (evita sensación de caja flotando en el vacío)
  if (env === 'coastal') {
    const oceanGeo = new THREE.PlaneGeometry(800, 800);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({ color: 0x3b86b0, roughness: 0.25, metalness: 0.15 });
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = -2.0;
    root.add(ocean);

    const apronGeo = new THREE.CylinderGeometry(148, 178, 2.2, 32);
    const apronMat = new THREE.MeshStandardMaterial({ map: textures.groundGrass, roughness: 0.92 });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -1.15;
    apron.receiveShadow = true;
    root.add(apron);
    disposables.push(oceanGeo, oceanMat, apronGeo, apronMat);
  } else {
    const cityFloorGeo = new THREE.PlaneGeometry(520, 520);
    cityFloorGeo.rotateX(-Math.PI / 2);
    const cityFloorMat = new THREE.MeshStandardMaterial({
      color: env === 'industrial' ? 0x1e2530 : 0x2a3340,
      roughness: 0.95,
    });
    const cityFloor = new THREE.Mesh(cityFloorGeo, cityFloorMat);
    cityFloor.position.y = -0.35;
    root.add(cityFloor);
    disposables.push(cityFloorGeo, cityFloorMat);
  }

  // 3. Suelo jugable principal
  const groundGeo = new THREE.PlaneGeometry(hs * 2, hs * 2);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: env === 'industrial' && indFloorTex ? indFloorTex : textures.asphalt,
    color: env === 'industrial' ? 0xdbe3ec : 0xffffff,
    roughness: 0.86,
    metalness: env === 'industrial' ? 0.12 : 0.05,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = 0;
  ground.receiveShadow = true;
  root.add(ground);
  disposables.push(groundGeo, groundMat);

  // Detalles de plaza / avenidas en Patio Urbano
  if (env === 'coastal') {
    const roadMat = new THREE.MeshStandardMaterial({
      map: textures.roadStripe,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const roadNSGeo = new THREE.PlaneGeometry(16, hs * 2 - 4);
    roadNSGeo.rotateX(-Math.PI / 2);
    const roadNS = new THREE.Mesh(roadNSGeo, roadMat);
    roadNS.position.y = 0.02;
    roadNS.receiveShadow = true;

    const roadEWGeo = new THREE.PlaneGeometry(16, hs * 2 - 4);
    roadEWGeo.rotateX(-Math.PI / 2);
    roadEWGeo.rotateY(Math.PI / 2);
    const roadEW = new THREE.Mesh(roadEWGeo, roadMat);
    roadEW.position.y = 0.03;
    roadEW.receiveShadow = true;

    const plazaGeo = new THREE.CircleGeometry(13.5, 32);
    plazaGeo.rotateX(-Math.PI / 2);
    const plazaMat = new THREE.MeshStandardMaterial({
      map: textures.plaza,
      roughness: 0.82,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.position.y = 0.04;
    plaza.receiveShadow = true;

    const ringGeo = new THREE.RingGeometry(4.2, 5.1, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xff6a1a,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.05;

    root.add(roadNS, roadEW, plaza, ring);
    disposables.push(roadNSGeo, roadEWGeo, roadMat, plazaGeo, plazaMat, ringGeo, ringMat);
  }

  // 4. Muros perimetrales (altos y con vigas de techo en Almacén Industrial)
  const wallMat = new THREE.MeshStandardMaterial({
    color: env === 'industrial' ? 0x3b4654 : 0xd9d4ca,
    roughness: 0.82,
    metalness: env === 'industrial' ? 0.3 : 0.04,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(mapDef.accentHex),
    roughness: 0.45,
    metalness: 0.25,
  });
  const wallLen = hs * 2 + 2.4;
  const wallNSGeo = new THREE.BoxGeometry(wallLen, wh, 2.2);
  const capNSGeo = new THREE.BoxGeometry(wallLen, 0.38, 2.5);
  const wallEWGeo = new THREE.BoxGeometry(2.2, wh, wallLen);
  const capEWGeo = new THREE.BoxGeometry(2.5, 0.38, wallLen);

  for (const sign of [-1, 1]) {
    const wns = new THREE.Mesh(wallNSGeo, wallMat);
    wns.position.set(0, wh * 0.5, sign * hs);
    wns.castShadow = true;
    wns.receiveShadow = true;
    const cns = new THREE.Mesh(capNSGeo, capMat);
    cns.position.set(0, wh + 0.1, sign * hs);
    root.add(wns, cns);

    const wew = new THREE.Mesh(wallEWGeo, wallMat);
    wew.position.set(sign * hs, wh * 0.5, 0);
    wew.castShadow = true;
    wew.receiveShadow = true;
    const cew = new THREE.Mesh(capEWGeo, capMat);
    cew.position.set(sign * hs, wh + 0.1, 0);
    root.add(wew, cew);
  }
  disposables.push(wallMat, capMat, wallNSGeo, capNSGeo, wallEWGeo, capEWGeo);

  // Cerchas / vigas aéreas de luz en Almacén Industrial
  if (env === 'industrial') {
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.55, metalness: 0.65 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff3cc });
    const beamGeo = new THREE.BoxGeometry(hs * 2, 0.75, 0.9);
    const stripGeo = new THREE.BoxGeometry(10, 0.18, 0.55);
    for (let z = -hs + 12; z <= hs - 12; z += 16) {
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(0, wh - 0.3, z);
      root.add(beam);
      for (const lx of [-18, 0, 18]) {
        const lamp = new THREE.Mesh(stripGeo, lightMat);
        lamp.position.set(lx, wh - 0.72, z);
        root.add(lamp);
      }
    }
    disposables.push(beamMat, lightMat, beamGeo, stripGeo);
  }

  // 5. Edificios (con azoteas limpias y franjas de gancho/mantle en techos caminables)
  const facadeMaterials = textures.facades.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.58,
        metalness: 0.14,
      })
  );
  const baseTrimMat = new THREE.MeshStandardMaterial({ color: 0x333c48, roughness: 0.74, metalness: 0.18 });
  const ledgeMarkMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x0e7490,
    emissiveIntensity: 0.45,
    roughness: 0.38,
    metalness: 0.25,
  });

  for (const b of BUILDINGS) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);

    const roofMat = new THREE.MeshStandardMaterial({
      color: b.roofTint,
      roughness: 0.85,
      metalness: 0.05,
    });
    const matIdx = b.facadeIdx % facadeMaterials.length;

    const bodyGeo = new THREE.BoxGeometry(b.w, b.h, b.d);
    const body = new THREE.Mesh(bodyGeo, [
      facadeMaterials[matIdx],
      facadeMaterials[matIdx],
      roofMat,
      roofMat,
      facadeMaterials[matIdx],
      facadeMaterials[matIdx],
    ]);
    body.position.y = b.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    disposables.push(bodyGeo, roofMat);

    // Zócalo inferior
    const plinthGeo = new THREE.BoxGeometry(b.w + 0.4, 1.3, b.d + 0.4);
    const plinth = new THREE.Mesh(plinthGeo, baseTrimMat);
    plinth.position.y = 0.65;
    plinth.receiveShadow = true;
    g.add(plinth);
    disposables.push(plinthGeo);

    // Si es azotea caminable, marca clara de borde (ayuda visual para apuntar el gancho y hacer mantle)
    if (b.walkable) {
      const stripX = new THREE.BoxGeometry(b.w + 0.3, 0.22, 0.28);
      const stripZ = new THREE.BoxGeometry(0.28, 0.22, b.d + 0.3);
      for (const s of [-1, 1]) {
        const fx = new THREE.Mesh(stripX, ledgeMarkMat);
        fx.position.set(0, b.h - 0.1, s * (b.d * 0.5 + 0.04));
        const fz = new THREE.Mesh(stripZ, ledgeMarkMat);
        fz.position.set(s * (b.w * 0.5 + 0.04), b.h - 0.1, 0);
        g.add(fx, fz);
      }
      disposables.push(stripX, stripZ);
    } else if (b.hasCrown) {
      const crownGeo = new THREE.BoxGeometry(b.w * 0.62, 2.8, b.d * 0.62);
      const crown = new THREE.Mesh(crownGeo, baseTrimMat);
      crown.position.y = b.h + 1.4;
      crown.castShadow = true;
      g.add(crown);
      disposables.push(crownGeo);
    }

    root.add(g);
  }
  facadeMaterials.forEach((m) => disposables.push(m));
  disposables.push(baseTrimMat, ledgeMarkMat);

  // 6. Puentes, pasarelas elevadas, balcones y parapetos (exacto a PLATFORMS en WORLD_COLLIDERS)
  const deckMetalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.65 });
  const safetyRailMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42, metalness: 0.35 });
  const strutGeo = new THREE.CylinderGeometry(0.2, 0.24, 1.0, 6);
  for (const p of PLATFORMS) {
    const h = p.maxY - p.minY;
    const pg = new THREE.Group();
    pg.position.set(p.x, p.minY + h * 0.5, p.z);
    pg.rotation.y = p.rotY ?? 0;

    const pGeo = new THREE.BoxGeometry(p.w, h, p.d);
    const pMat =
      p.style === 'roof_parapet'
        ? new THREE.MeshStandardMaterial({ color: p.tint, roughness: 0.72, metalness: 0.16 })
        : deckMetalMat;
    const mesh = new THREE.Mesh(pGeo, pMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pg.add(mesh);
    disposables.push(pGeo);
    if (p.style === 'roof_parapet') disposables.push(pMat);

    // Borde de contraste naranja/amarillo en pasarelas y puentes
    if (p.style === 'bridge' || p.style === 'catwalk' || p.style === 'balcony') {
      const trimGeo = new THREE.BoxGeometry(p.w + 0.12, 0.14, p.d + 0.12);
      const trim = new THREE.Mesh(trimGeo, safetyRailMat);
      trim.position.y = h * 0.5 - 0.05;
      pg.add(trim);
      disposables.push(trimGeo);

      // Columnas de soporte debajo de pasarelas industriales y balcones
      if (p.style === 'catwalk' || p.style === 'balcony') {
        const colH = Math.max(0.5, p.minY);
        for (const sz of [-p.d * 0.38, p.d * 0.38]) {
          const leg = new THREE.Mesh(strutGeo, deckMetalMat);
          leg.scale.set(1, colH, 1);
          leg.position.set(0, -h * 0.5 - colH * 0.5, sz);
          pg.add(leg);
        }
      }
    }

    root.add(pg);
  }
  disposables.push(deckMetalMat, safetyRailMat, strutGeo);

  // 7. Rampas curvas con chevrones
  const rampBodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4656, roughness: 0.62, metalness: 0.25 });
  const rampDeckMat = new THREE.MeshStandardMaterial({ map: textures.rampChevron, roughness: 0.58, metalness: 0.18 });
  const rampRailMat = new THREE.MeshStandardMaterial({ color: 0xff7b1c, roughness: 0.42, metalness: 0.35 });

  for (const r of RAMPS) {
    const rg = new THREE.Group();
    rg.position.set(r.x, 0, r.z);
    rg.rotation.y = r.rotY;

    const wedgeGeo = createCurvedRampGeometry(r.w, r.l, r.h);
    const wedge = new THREE.Mesh(wedgeGeo, rampBodyMat);
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    rg.add(wedge);

    const segs = 8;
    const deckPos: number[] = [];
    const deckUv: number[] = [];
    const deckIdx: number[] = [];
    const hw = r.w / 2 - 0.12;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = -r.l / 2 + t * r.l;
      const y = r.h * (0.25 * t + 0.75 * t * t) + 0.15;
      deckPos.push(-hw, y, z, hw, y, z);
      deckUv.push(0, t, 1, t);
      if (i < segs) {
        const b = i * 2;
        deckIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
    deckGeo.setIndex(deckIdx);
    deckGeo.computeVertexNormals();
    const deck = new THREE.Mesh(deckGeo, rampDeckMat);
    deck.receiveShadow = true;
    rg.add(deck);

    const lipGeo = new THREE.BoxGeometry(0.28, 0.32, r.l * 0.96);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(lipGeo, rampRailMat);
      rail.position.set(side * (r.w / 2 + 0.08), r.h * 0.44, 0);
      rail.rotation.x = -Math.atan(r.h / r.l) * 0.85;
      rg.add(rail);
    }

    root.add(rg);
    disposables.push(wedgeGeo, deckGeo, lipGeo);
  }
  disposables.push(rampBodyMat, rampDeckMat, rampRailMat);

  // 8. Boost Pads
  const boostMat = new THREE.MeshStandardMaterial({
    map: textures.boostPad,
    emissive: new THREE.Color('#0ea5e9'),
    emissiveMap: textures.boostPad,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.3,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  for (const bp of BOOST_PADS) {
    const geo = new THREE.PlaneGeometry(bp.w, bp.l);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, boostMat);
    mesh.position.set(bp.x, 0.06, bp.z);
    mesh.rotation.y = bp.rotY;
    root.add(mesh);
    boostMeshes.push(mesh);
    disposables.push(geo);
  }
  disposables.push(boostMat);

  // 9. Barreras Jersey (InstancedMesh)
  if (BARRIERS.length > 0) {
    const barShape = new THREE.Shape();
    barShape.moveTo(-0.48, 0);
    barShape.lineTo(0.48, 0);
    barShape.lineTo(0.24, 1.05);
    barShape.lineTo(-0.24, 1.05);
    barShape.closePath();
    const barGeo = new THREE.ExtrudeGeometry(barShape, {
      depth: 4.8,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    barGeo.translate(0, 0, -2.4);
    const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.05 });
    const barriers = new THREE.InstancedMesh(barGeo, barMat, BARRIERS.length);
    barriers.castShadow = true;
    barriers.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    for (let i = 0; i < BARRIERS.length; i++) {
      const b = BARRIERS[i];
      dummy.position.set(b.x, 0, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      barriers.setMatrixAt(i, dummy.matrix);
      cTmp.set(i % 2 === 0 ? '#e2e8f0' : '#f59e0b');
      barriers.setColorAt(i, cTmp);
    }
    barriers.instanceMatrix.needsUpdate = true;
    if (barriers.instanceColor) barriers.instanceColor.needsUpdate = true;
    barriers.computeBoundingSphere();
    root.add(barriers);
    disposables.push(barGeo, barMat);
  }

  // 10. Cajas tácticas, unidades HVAC y contenedores industriales (exacto a COVER_CRATES en WORLD_COLLIDERS)
  const coverTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 });
  const coverAccentMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.5, metalness: 0.22 });
  for (const cov of COVER_CRATES) {
    const baseY = cov.baseY ?? 0;
    const cg = new THREE.Group();
    cg.position.set(cov.x, baseY, cov.z);
    cg.rotation.y = cov.rotY;

    const isContainer = cov.style === 'container';
    const bodyGeo = new THREE.BoxGeometry(cov.w, cov.h, cov.d);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: cov.tint,
      map: isContainer ? containerTex : undefined,
      roughness: isContainer ? 0.56 : 0.72,
      metalness: isContainer ? 0.42 : 0.14,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = cov.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);

    const frameGeo = new THREE.BoxGeometry(cov.w + 0.1, 0.16, cov.d + 0.1);
    const frameBot = new THREE.Mesh(frameGeo, coverTrimMat);
    frameBot.position.y = 0.08;
    const frameTop = new THREE.Mesh(frameGeo, isContainer ? coverTrimMat : cov.tint === 0xe68b3e ? coverTrimMat : coverAccentMat);
    frameTop.position.y = cov.h - 0.05;
    cg.add(frameBot, frameTop);

    root.add(cg);
    disposables.push(bodyGeo, bodyMat, frameGeo);
  }
  disposables.push(coverTrimMat, coverAccentMat);

  // 11. Árboles perimetrales ligeros solo en Patio Urbano
  if (env === 'coastal') {
    const treeCoords: Array<[number, number]> = [
      [-52, -52], [52, -52], [-52, 52], [52, 52],
      [-60, -24], [60, -24], [-60, 24], [60, 24],
    ];
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 5.2, 7);
    trunkGeo.translate(0, 2.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c624b, roughness: 0.92 });
    const canopyGeo = new THREE.IcosahedronGeometry(2.1, 1);
    canopyGeo.translate(0, 5.3, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4d7c46, roughness: 0.82 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCoords.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < treeCoords.length; i++) {
      dummy.position.set(treeCoords[i][0], 0, treeCoords[i][1]);
      dummy.scale.setScalar(0.9 + (i % 3) * 0.12);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      canopies.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    root.add(trunks, canopies);
    disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);
  }

  return {
    root,
    boostMeshes,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
