/**
 * WorldBuilder.ts
 * Constructs the sunlit coastal arcade district with beveled buildings,
 * procedural canvas-textured roads & sidewalks, smooth curved launch ramps,
 * coastal terrain beyond the perimeter, and InstancedMesh props.
 *
 * EXTERNAL .GLB NOTE:
 * To replace procedural buildings or palm trees with `.glb` assets, check
 * `EXTERNAL_MODEL_MANIFEST` in `/src/game/assets/ModelLoader.ts`.
 */

import * as THREE from 'three';
import { ARENA_HALF_SIZE } from '../../shared/protocol';
import type { ProceduralTexturePack } from '../textures/ProceduralTextures';
import { BARRIERS, BOOST_PADS, BUILDINGS, COVER_CRATES, RAMPS } from './MapLayout';

export interface WorldRefs {
  root: THREE.Group;
  boostMeshes: THREE.Mesh[];
  dispose: () => void;
}

function createSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(520, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2c74b8') },
      midColor: { value: new THREE.Color('#77b4df') },
      horizonColor: { value: new THREE.Color('#d4e4ef') },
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
        col += vec3(1.0, 0.94, 0.8) * pow(sunDot, 160.0) * 0.9;
        col += vec3(1.0, 0.9, 0.72) * pow(sunDot, 12.0) * 0.16;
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
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  // Center along Z depth, then orient so +Z is up-ramp
  geo.translate(0, 0, -w / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorld(textures: ProceduralTexturePack): WorldRefs {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const boostMeshes: THREE.Mesh[] = [];

  // 1. Sky dome (gradient coastal sunlit sky matching horizon fog)
  const sky = createSkyDome();
  root.add(sky);
  disposables.push(sky.geometry, sky.material as THREE.Material);

  // 2. Extended coastal grass/terrain base beyond arena (no floating box void)
  const oceanGeo = new THREE.PlaneGeometry(1100, 1100);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x3b86b0,
    roughness: 0.25,
    metalness: 0.15,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -2.2;
  ocean.receiveShadow = false;
  root.add(ocean);
  disposables.push(oceanGeo, oceanMat);

  // Coastal island apron
  const apronGeo = new THREE.CylinderGeometry(195, 225, 2.4, 32);
  const apronMat = new THREE.MeshStandardMaterial({
    map: textures.groundGrass,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.position.y = -1.25;
  apron.receiveShadow = true;
  root.add(apron);
  disposables.push(apronGeo, apronMat);

  // Sand shoreline ring
  const beachGeo = new THREE.RingGeometry(188, 228, 36);
  beachGeo.rotateX(-Math.PI / 2);
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xdccaa4,
    roughness: 0.95,
    metalness: 0.0,
  });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.position.y = -1.95;
  root.add(beach);
  disposables.push(beachGeo, beachMat);

  // Distant coastal hills for natural horizon silhouette
  const hillGeo = new THREE.DodecahedronGeometry(1, 1);
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x708b6e,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
  });
  const hillCount = 16;
  const hills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  for (let i = 0; i < hillCount; i++) {
    const ang = (i / hillCount) * Math.PI * 2 + 0.14;
    const dist = 250 + (i % 3) * 32;
    dummy.position.set(Math.cos(ang) * dist, -6, Math.sin(ang) * dist);
    dummy.scale.set(45 + (i % 4) * 14, 18 + (i % 3) * 12, 36 + (i % 5) * 10);
    dummy.rotation.set(0, ang * 1.7, 0);
    dummy.updateMatrix();
    hills.setMatrixAt(i, dummy.matrix);
    cTmp.setHSL(0.28 + (i % 3) * 0.02, 0.18, 0.42 + (i % 3) * 0.05);
    hills.setColorAt(i, cTmp);
  }
  hills.instanceMatrix.needsUpdate = true;
  if (hills.instanceColor) hills.instanceColor.needsUpdate = true;
  hills.computeBoundingSphere();
  root.add(hills);
  disposables.push(hillGeo, hillMat);

  // 3. Main Playable Urban Asphalt Ground (slight Y offset to avoid z-fighting)
  const asphaltGeo = new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2, ARENA_HALF_SIZE * 2);
  asphaltGeo.rotateX(-Math.PI / 2);
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphalt,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.05,
  });
  const asphalt = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphalt.position.y = 0;
  asphalt.receiveShadow = true;
  root.add(asphalt);
  disposables.push(asphaltGeo, asphaltMat);

  // 4. Striped Main Boulevards (polygonOffset so zero z-fighting)
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.roadStripe,
    roughness: 0.82,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roadNSGeo = new THREE.PlaneGeometry(18, ARENA_HALF_SIZE * 2 - 4);
  roadNSGeo.rotateX(-Math.PI / 2);
  const roadNS = new THREE.Mesh(roadNSGeo, roadMat);
  roadNS.position.y = 0.02;
  roadNS.receiveShadow = true;
  root.add(roadNS);

  const roadEWGeo = new THREE.PlaneGeometry(18, ARENA_HALF_SIZE * 2 - 4);
  roadEWGeo.rotateX(-Math.PI / 2);
  roadEWGeo.rotateY(Math.PI / 2);
  const roadEW = new THREE.Mesh(roadEWGeo, roadMat);
  roadEW.position.y = 0.03;
  roadEW.receiveShadow = true;
  root.add(roadEW);
  disposables.push(roadNSGeo, roadEWGeo, roadMat);

  // 5. Central Sunlit Combat Plaza & Painted Ring
  const plazaOuterGeo = new THREE.RingGeometry(24.5, 29, 48);
  plazaOuterGeo.rotateX(-Math.PI / 2);
  const plazaLineMat = new THREE.MeshStandardMaterial({
    color: 0xf4ece0,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const plazaRing = new THREE.Mesh(plazaOuterGeo, plazaLineMat);
  plazaRing.position.y = 0.04;
  plazaRing.receiveShadow = true;
  root.add(plazaRing);

  const plazaCenterGeo = new THREE.CircleGeometry(14, 36);
  plazaCenterGeo.rotateX(-Math.PI / 2);
  const plazaCenterMat = new THREE.MeshStandardMaterial({
    map: textures.plaza,
    roughness: 0.82,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const plazaCenter = new THREE.Mesh(plazaCenterGeo, plazaCenterMat);
  plazaCenter.position.y = 0.045;
  plazaCenter.receiveShadow = true;
  root.add(plazaCenter);

  // Crisp signal-orange center bullseye marking
  const bullseyeGeo = new THREE.RingGeometry(4.2, 5.1, 32);
  bullseyeGeo.rotateX(-Math.PI / 2);
  const bullseyeMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1a,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const bullseye = new THREE.Mesh(bullseyeGeo, bullseyeMat);
  bullseye.position.y = 0.055;
  root.add(bullseye);
  disposables.push(plazaOuterGeo, plazaLineMat, plazaCenterGeo, plazaCenterMat, bullseyeGeo, bullseyeMat);

  // 6. Sidewalk City Pads under the 4 district blocks
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalk,
    roughness: 0.88,
    metalness: 0.02,
  });
  const curbGeo = new THREE.BoxGeometry(66, 0.24, 66);
  const blockCenters = [
    [72, -72],
    [-72, -72],
    [72, 72],
    [-72, 72],
  ];
  for (const [bx, bz] of blockCenters) {
    const pad = new THREE.Mesh(curbGeo, sidewalkMat);
    pad.position.set(bx, 0.08, bz);
    pad.receiveShadow = true;
    root.add(pad);
  }
  disposables.push(curbGeo, sidewalkMat);

  // 7. Perimeter Low Concrete Sea-Wall (rounded/chamfered feel with top coping)
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xd9d4ca,
    roughness: 0.86,
    metalness: 0.04,
  });
  const railAccentMat = new THREE.MeshStandardMaterial({
    color: 0xff6a1a,
    roughness: 0.52,
    metalness: 0.2,
  });
  const wallLen = ARENA_HALF_SIZE * 2 + 2;
  const wallNSGeo = new THREE.BoxGeometry(wallLen, 1.9, 2.2);
  const capNSGeo = new THREE.BoxGeometry(wallLen, 0.35, 2.6);
  for (const sign of [-1, 1]) {
    const w = new THREE.Mesh(wallNSGeo, wallMat);
    w.position.set(0, 0.85, sign * ARENA_HALF_SIZE);
    w.receiveShadow = true;
    w.castShadow = true;
    root.add(w);
    const cap = new THREE.Mesh(capNSGeo, railAccentMat);
    cap.position.set(0, 1.88, sign * ARENA_HALF_SIZE);
    root.add(cap);
  }
  const wallEWGeo = new THREE.BoxGeometry(2.2, 1.9, wallLen);
  const capEWGeo = new THREE.BoxGeometry(2.6, 0.35, wallLen);
  for (const sign of [-1, 1]) {
    const w = new THREE.Mesh(wallEWGeo, wallMat);
    w.position.set(sign * ARENA_HALF_SIZE, 0.85, 0);
    w.receiveShadow = true;
    w.castShadow = true;
    root.add(w);
    const cap = new THREE.Mesh(capEWGeo, railAccentMat);
    cap.position.set(sign * ARENA_HALF_SIZE, 1.88, 0);
    root.add(cap);
  }
  disposables.push(wallMat, railAccentMat, wallNSGeo, capNSGeo, wallEWGeo, capEWGeo);

  // 8. Clean Beveled Buildings with Cornices, Recessed Roofs, and HVAC Units
  const facadeMaterials = textures.facades.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.55,
        metalness: 0.14,
      })
  );
  const baseTrimMat = new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.72, metalness: 0.15 });
  const hvacMat = new THREE.MeshStandardMaterial({ color: 0x7a8594, roughness: 0.65, metalness: 0.35 });
  const hvacGeo = new THREE.BoxGeometry(2.4, 1.2, 1.8);

  const bldgGroup = new THREE.Group();
  for (const b of BUILDINGS) {
    const g = new THREE.Group();
    g.position.set(b.x, 0, b.z);

    // Podium ground base (wider chamfered feel)
    const plinthGeo = new THREE.BoxGeometry(b.w + 1.0, 2.2, b.d + 1.0);
    const plinth = new THREE.Mesh(plinthGeo, baseTrimMat);
    plinth.position.y = 1.1;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);
    disposables.push(plinthGeo);

    // Main facade tower body
    const matIdx = b.facadeIdx % facadeMaterials.length;
    const roofMat = new THREE.MeshStandardMaterial({ color: b.roofTint, roughness: 0.85, metalness: 0.05 });
    const bodyGeo = new THREE.BoxGeometry(b.w, b.h - 2.0, b.d);
    const body = new THREE.Mesh(bodyGeo, [
      facadeMaterials[matIdx],
      facadeMaterials[matIdx],
      roofMat,
      roofMat,
      facadeMaterials[matIdx],
      facadeMaterials[matIdx],
    ]);
    body.position.y = 2.0 + (b.h - 2.0) / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    disposables.push(bodyGeo, roofMat);

    // Roof cornice parapet lip
    const corniceGeo = new THREE.BoxGeometry(b.w + 0.9, 1.0, b.d + 0.9);
    const cornice = new THREE.Mesh(corniceGeo, roofMat);
    cornice.position.y = b.h + 0.3;
    cornice.castShadow = true;
    g.add(cornice);
    disposables.push(corniceGeo);

    // Architectural stepped crown on tall buildings
    if (b.hasCrown) {
      const crownGeo = new THREE.BoxGeometry(b.w * 0.62, 3.0, b.d * 0.62);
      const crown = new THREE.Mesh(crownGeo, baseTrimMat);
      crown.position.y = b.h + 2.0;
      crown.castShadow = true;
      g.add(crown);
      disposables.push(crownGeo);
    } else {
      const u1 = new THREE.Mesh(hvacGeo, hvacMat);
      u1.position.set(-b.w * 0.2, b.h + 1.2, 0);
      g.add(u1);
      const u2 = new THREE.Mesh(hvacGeo, hvacMat);
      u2.position.set(b.w * 0.18, b.h + 1.2, b.d * 0.15);
      u2.scale.setScalar(0.8);
      g.add(u2);
    }

    bldgGroup.add(g);
  }
  root.add(bldgGroup);
  facadeMaterials.forEach((m) => disposables.push(m));
  disposables.push(baseTrimMat, hvacMat, hvacGeo);

  // 9. Curved Beveled Stunt Ramps with Chevron Surface Overlay
  const rampBodyMat = new THREE.MeshStandardMaterial({
    color: 0x3b4656,
    roughness: 0.62,
    metalness: 0.25,
  });
  const rampDeckMat = new THREE.MeshStandardMaterial({
    map: textures.rampChevron,
    roughness: 0.58,
    metalness: 0.18,
  });
  const rampRailMat = new THREE.MeshStandardMaterial({
    color: 0xff7b1c,
    roughness: 0.42,
    metalness: 0.35,
  });

  for (const r of RAMPS) {
    const rg = new THREE.Group();
    rg.position.set(r.x, 0, r.z);
    rg.rotation.y = r.rotY;

    const wedgeGeo = createCurvedRampGeometry(r.w, r.l, r.h);
    const wedge = new THREE.Mesh(wedgeGeo, rampBodyMat);
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    rg.add(wedge);
    disposables.push(wedgeGeo);

    // Textured sloped top strip following same curve
    const segs = 10;
    const deckPos: number[] = [];
    const deckUv: number[] = [];
    const deckIdx: number[] = [];
    const hw = r.w / 2 - 0.15;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = -r.l / 2 + t * r.l;
      const y = r.h * (0.25 * t + 0.75 * t * t) + 0.17;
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
    disposables.push(deckGeo);

    // Side safety bumper rails
    const lipGeo = new THREE.BoxGeometry(0.32, 0.36, r.l * 0.96);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(lipGeo, rampRailMat);
      rail.position.set(side * (r.w / 2 + 0.08), r.h * 0.42, 0);
      rail.rotation.x = -Math.atan(r.h / r.l) * 0.85;
      rg.add(rail);
    }
    disposables.push(lipGeo);

    root.add(rg);
  }
  disposables.push(rampBodyMat, rampDeckMat, rampRailMat);

  // 10. Boost Pads
  const boostMat = new THREE.MeshStandardMaterial({
    map: textures.boostPad,
    emissive: new THREE.Color('#0ea5e9'),
    emissiveMap: textures.boostPad,
    emissiveIntensity: 0.75,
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
    mesh.position.set(bp.x, 0.07, bp.z);
    mesh.rotation.y = bp.rotY;
    root.add(mesh);
    boostMeshes.push(mesh);
    disposables.push(geo);
  }
  disposables.push(boostMat);

  // 11. InstancedMesh Repetitive Props (Trees, Streetlamps, Bollards, Barriers)
  // 11a. Coastal Stylized Trees (tapered trunk + rounded leaf canopy clusters)
  const treeCoords: Array<[number, number]> = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      treeCoords.push([sx * 41, sz * 41]);
      treeCoords.push([sx * 41, sz * 72]);
      treeCoords.push([sx * 72, sz * 41]);
      treeCoords.push([sx * 41, sz * 102]);
      treeCoords.push([sx * 102, sz * 41]);
      treeCoords.push([sx * 108, sz * 108]);
      treeCoords.push([sx * 124, sz * 64]);
      treeCoords.push([sx * 64, sz * 124]);
    }
  }
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 5.2, 8);
  trunkGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c624b, roughness: 0.92, metalness: 0.0 });
  const canopyGeo = new THREE.IcosahedronGeometry(2.15, 1);
  canopyGeo.scale(1.12, 0.78, 1.12);
  canopyGeo.translate(0, 5.4, 0);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCoords.length);
  trunks.castShadow = true;
  canopies.castShadow = true;

  for (let i = 0; i < treeCoords.length; i++) {
    const [tx, tz] = treeCoords[i];
    const scale = 0.85 + ((i * 37) % 10) * 0.035;
    dummy.position.set(tx, 0.16, tz);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    canopies.setMatrixAt(i, dummy.matrix);
    cTmp.setHSL(0.29 + ((i * 13) % 5) * 0.014, 0.44, 0.36 + ((i * 7) % 4) * 0.035);
    canopies.setColorAt(i, cTmp);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  root.add(trunks, canopies);
  disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);

  // 11b. Instanced Streetlamps along the 4 boulevards
  const lampPositions: Array<[number, number, number]> = [];
  for (const offset of [-98, -74, -46, 46, 74, 98]) {
    lampPositions.push([11.5, offset, Math.PI / 2]);
    lampPositions.push([-11.5, offset, -Math.PI / 2]);
    lampPositions.push([offset, 11.5, 0]);
    lampPositions.push([offset, -11.5, Math.PI]);
  }
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.18, 6.8, 7);
  poleGeo.translate(0, 3.4, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3f4a5a, roughness: 0.48, metalness: 0.65 });
  const armGeo = new THREE.BoxGeometry(0.22, 0.18, 1.8);
  armGeo.translate(0, 6.75, -0.75);
  const armMat = new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xffe4a0, emissiveIntensity: 0.5, roughness: 0.3 });

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const arms = new THREE.InstancedMesh(armGeo, armMat, lampPositions.length);
  poles.castShadow = false;
  for (let i = 0; i < lampPositions.length; i++) {
    const [lx, lz, rot] = lampPositions[i];
    dummy.position.set(lx, 0, lz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    arms.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  poles.computeBoundingSphere();
  arms.computeBoundingSphere();
  root.add(poles, arms);
  disposables.push(poleGeo, poleMat, armGeo, armMat);

  // 11c. Instanced Round Concrete Bollards around the central plaza
  const bollardCount = 24;
  const bollardGeo = new THREE.CylinderGeometry(0.26, 0.31, 0.95, 8);
  bollardGeo.translate(0, 0.475, 0);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65, metalness: 0.15 });
  const bollards = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCount);
  let bi = 0;
  for (let i = 0; i < bollardCount; i++) {
    const ang = (i / bollardCount) * Math.PI * 2;
    // Leave wide gaps at the 4 cardinal boulevards
    const nearCardinal =
      Math.abs(Math.sin(ang)) < 0.28 || Math.abs(Math.cos(ang)) < 0.28;
    const rad = nearCardinal ? 33.5 : 29.8;
    dummy.position.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
    dummy.rotation.set(0, ang, 0);
    dummy.scale.setScalar(nearCardinal ? 0.001 : 1);
    dummy.updateMatrix();
    bollards.setMatrixAt(bi, dummy.matrix);
    if (i % 2 === 0) cTmp.set('#f1f5f9');
    else cTmp.set('#ff7b1c');
    bollards.setColorAt(bi, cTmp);
    bi++;
  }
  bollards.instanceMatrix.needsUpdate = true;
  if (bollards.instanceColor) bollards.instanceColor.needsUpdate = true;
  bollards.computeBoundingSphere();
  root.add(bollards);
  disposables.push(bollardGeo, bollardMat);

  // 11d. Instanced Jersey Barriers driven by shared BARRIERS collider defs
  const barShape = new THREE.Shape();
  barShape.moveTo(-0.48, 0);
  barShape.lineTo(0.48, 0);
  barShape.lineTo(0.24, 1.05);
  barShape.lineTo(-0.24, 1.05);
  barShape.closePath();
  const barGeo = new THREE.ExtrudeGeometry(barShape, {
    depth: 5.0,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  barGeo.translate(0, 0, -2.5);
  const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.05 });
  const barriers = new THREE.InstancedMesh(barGeo, barMat, BARRIERS.length);
  barriers.castShadow = true;
  barriers.receiveShadow = true;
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

  // 11e. Tactical Cover Walls & Crates (exact match to COVER_CRATES in WORLD_COLLIDERS)
  const coverTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.25 });
  const coverAccentMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.5, metalness: 0.22 });
  for (const cov of COVER_CRATES) {
    const cg = new THREE.Group();
    cg.position.set(cov.x, 0, cov.z);
    cg.rotation.y = cov.rotY;

    const bodyGeo = new THREE.BoxGeometry(cov.w, cov.h, cov.d);
    const bodyMat = new THREE.MeshStandardMaterial({ color: cov.tint, roughness: 0.72, metalness: 0.14 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = cov.h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    cg.add(body);

    const baseGeo = new THREE.BoxGeometry(cov.w + 0.12, 0.22, cov.d + 0.12);
    const base = new THREE.Mesh(baseGeo, coverTrimMat);
    base.position.y = 0.11;
    base.receiveShadow = true;
    cg.add(base);

    const capGeo = new THREE.BoxGeometry(cov.w + 0.08, 0.11, cov.d + 0.08);
    const cap = new THREE.Mesh(capGeo, cov.tint === 0xe68b3e ? coverTrimMat : coverAccentMat);
    cap.position.y = cov.h - 0.04;
    cg.add(cap);

    root.add(cg);
    disposables.push(bodyGeo, bodyMat, baseGeo, capGeo);
  }
  disposables.push(coverTrimMat, coverAccentMat);

  return {
    root,
    boostMeshes,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
