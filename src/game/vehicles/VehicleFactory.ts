/**
 * VehicleFactory.ts
 * Builds sleek composite 10–16 part beveled vehicles using ExtrudeGeometry profiles,
 * clearcoat car paint, tinted cabin glass, wheel arches, spoilers, roof weapons,
 * underglow, nitro boost cones, contact shadows, and overhead name/HP sprites.
 *
 * EXTERNAL .GLB NOTE:
 * To replace any procedural chassis with a custom `.glb`, check
 * `tryLoadVehicleChassisGlb()` in `/src/game/assets/ModelLoader.ts`.
 * Attach the loaded Group to `rig.bodyGroup` and bind named wheel nodes
 * (`Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`) to `rig.wheels` / `rig.frontPivots`.
 */

import * as THREE from 'three';
import type { VehicleConfig, VehicleChassisId, WheelStyleId } from '../../shared/protocol';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  weaponTurret: THREE.Group;
  muzzlePoint: THREE.Object3D;
  frontPivots: THREE.Group[];
  wheels: THREE.Group[];
  boostFlames: THREE.Mesh[];
  paintMaterials: THREE.MeshPhysicalMaterial[];
  hitFlashMats: THREE.MeshStandardMaterial[];
  underglowMesh: THREE.Mesh | null;
  nameSprite: THREE.Sprite | null;
  updateNameplate: (name: string, hp: number, maxHp: number, isLocal: boolean) => void;
  setHitFlash: (amount: number) => void;
  setConfig: (config: VehicleConfig) => void;
  config: VehicleConfig;
  dispose: () => void;
}

function createExtrudedBodyProfile(points: Array<[number, number]>, width: number, bevel = 0.14): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 2,
  });
  // Extrude is along +Z from 0..depth; map shape X -> vehicle Z (forward), depth -> vehicle X (width)
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function getChassisGeometrySpec(chassis: VehicleChassisId) {
  switch (chassis) {
    case 'viper':
      return {
        length: 4.5,
        width: 2.04,
        wheelBase: 1.42,
        trackX: 0.94,
        wheelRadius: 0.36,
        roofY: 1.16,
        hoodPts: [
          [-2.18, 0.38],
          [2.16, 0.34],
          [2.24, 0.56],
          [1.65, 0.72],
          [0.4, 0.82],
          [-1.5, 0.84],
          [-2.22, 0.74],
        ] as Array<[number, number]>,
        cabinPts: [
          [-1.35, 0.8],
          [0.95, 0.76],
          [0.35, 1.18],
          [-0.9, 1.16],
        ] as Array<[number, number]>,
      };
    case 'bison':
      return {
        length: 4.65,
        width: 2.2,
        wheelBase: 1.48,
        trackX: 1.02,
        wheelRadius: 0.48,
        roofY: 1.72,
        hoodPts: [
          [-2.22, 0.52],
          [2.22, 0.52],
          [2.28, 1.05],
          [1.1, 1.15],
          [-2.16, 1.15],
        ] as Array<[number, number]>,
        cabinPts: [
          [-1.92, 1.1],
          [1.0, 1.1],
          [0.72, 1.76],
          [-1.78, 1.76],
        ] as Array<[number, number]>,
      };
    case 'titan':
      return {
        length: 5.05,
        width: 2.34,
        wheelBase: 1.62,
        trackX: 1.1,
        wheelRadius: 0.52,
        roofY: 2.02,
        hoodPts: [
          [-2.42, 0.55],
          [2.42, 0.55],
          [2.48, 1.24],
          [1.62, 1.32],
          [-2.38, 1.32],
        ] as Array<[number, number]>,
        cabinPts: [
          [-2.3, 1.22],
          [1.82, 1.22],
          [1.46, 2.05],
          [-2.2, 2.05],
        ] as Array<[number, number]>,
      };
    case 'strider':
    default:
      return {
        length: 4.35,
        width: 2.02,
        wheelBase: 1.36,
        trackX: 0.94,
        wheelRadius: 0.39,
        roofY: 1.34,
        hoodPts: [
          [-2.08, 0.4],
          [2.08, 0.38],
          [2.16, 0.72],
          [1.38, 0.86],
          [-1.4, 0.88],
          [-2.14, 0.84],
        ] as Array<[number, number]>,
        cabinPts: [
          [-1.42, 0.84],
          [0.92, 0.82],
          [0.42, 1.36],
          [-0.95, 1.34],
        ] as Array<[number, number]>,
      };
  }
}

function makeWheelMesh(radius: number, style: WheelStyleId, accentMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const width = style === 'offroad' ? radius * 0.92 : radius * 0.68;

  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    roughness: style === 'offroad' ? 0.92 : 0.84,
    metalness: 0.05,
  });
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  g.add(tire);

  // Sidewall beveled hub
  const rimR = style === 'offroad' ? radius * 0.56 : radius * 0.68;
  const rimGeo = new THREE.CylinderGeometry(rimR, rimR, width + 0.04, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: style === 'deepdish' ? 0xe2e8f0 : 0x94a3b8,
    roughness: style === 'deepdish' ? 0.16 : 0.34,
    metalness: style === 'deepdish' ? 0.92 : 0.72,
  });
  g.add(new THREE.Mesh(rimGeo, rimMat));

  // Cross spokes so spinning reads cleanly!
  const spokeGeo = new THREE.BoxGeometry(width + 0.08, rimR * 1.65, radius * 0.16);
  const s1 = new THREE.Mesh(spokeGeo, accentMat);
  const s2 = new THREE.Mesh(spokeGeo, accentMat);
  s2.rotation.x = Math.PI / 2;
  g.add(s1, s2);

  return g;
}

function drawNameplateCanvas(canvas: HTMLCanvasElement, name: string, hp: number, maxHp: number) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(11, 18, 30, 0.82)';
  ctx.beginPath();
  ctx.roundRect(12, 8, w - 24, h - 16, 10);
  ctx.fill();

  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 14), w / 2, 26);

  // Clean HP bar
  const barX = 28;
  const barY = 44;
  const barW = w - 56;
  const barH = 10;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(barX, barY, barW, barH);
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(barX, barY, barW * ratio, barH);
}

export function createVehicleRig(
  initialConfig: VehicleConfig,
  contactShadowTex: THREE.CanvasTexture,
  withNameplate = true
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const weaponTurret = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  const frontPivots: THREE.Group[] = [];
  const wheels: THREE.Group[] = [];
  const boostFlames: THREE.Mesh[] = [];
  const paintMaterials: THREE.MeshPhysicalMaterial[] = [];
  const hitFlashMats: THREE.MeshStandardMaterial[] = [];
  let underglowMesh: THREE.Mesh | null = null;
  let currentConfig: VehicleConfig = { ...initialConfig };

  // Contact shadow quad beneath car (zero z-fighting)
  const shadowGeo = new THREE.PlaneGeometry(3.4, 5.8);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const shadowQuad = new THREE.Mesh(shadowGeo, shadowMat);
  shadowQuad.position.y = 0.05;
  root.add(shadowQuad);

  // Optional overhead name + HP sprite
  let nameCanvas: HTMLCanvasElement | null = null;
  let nameTex: THREE.CanvasTexture | null = null;
  let nameSprite: THREE.Sprite | null = null;
  let lastNameKey = '';
  if (withNameplate) {
    nameCanvas = document.createElement('canvas');
    nameCanvas.width = 256;
    nameCanvas.height = 68;
    nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const spMat = new THREE.SpriteMaterial({ map: nameTex, depthTest: false, transparent: true });
    nameSprite = new THREE.Sprite(spMat);
    nameSprite.scale.set(3.2, 0.85, 1);
    nameSprite.position.y = 3.15;
    nameSprite.renderOrder = 10;
    root.add(nameSprite);
  }

  function clearGroup(g: THREE.Group) {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
    }
  }

  function rebuild(cfg: VehicleConfig) {
    currentConfig = { ...cfg };
    clearGroup(bodyGroup);
    clearGroup(weaponTurret);
    frontPivots.length = 0;
    wheels.length = 0;
    boostFlames.length = 0;
    paintMaterials.length = 0;
    hitFlashMats.length = 0;

    const spec = getChassisGeometrySpec(cfg.chassis);
    const rough = cfg.finish === 'matte' ? 0.72 : cfg.finish === 'metallic' ? 0.24 : 0.14;
    const metal = cfg.finish === 'matte' ? 0.18 : cfg.finish === 'metallic' ? 0.72 : 0.22;
    const coat = cfg.finish === 'matte' ? 0.0 : 1.0;

    const bodyPaint = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(cfg.paintColor),
      roughness: rough,
      metalness: metal,
      clearcoat: coat,
      clearcoatRoughness: 0.08,
    });
    paintMaterials.push(bodyPaint);

    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cfg.accentColor),
      roughness: 0.3,
      metalness: 0.35,
    });
    hitFlashMats.push(accentMat);

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1c222b,
      roughness: 0.58,
      metalness: 0.32,
    });
    hitFlashMats.push(trimMat);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x182b3a,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    // 1. Primary sculpted lower hull (ExtrudeGeometry with bevels)
    const hullGeo = createExtrudedBodyProfile(spec.hoodPts, spec.width, 0.15);
    const hull = new THREE.Mesh(hullGeo, bodyPaint);
    hull.castShadow = true;
    hull.receiveShadow = true;
    bodyGroup.add(hull);

    // 2. Sculpted cabin greenhouse
    const cabinGeo = createExtrudedBodyProfile(spec.cabinPts, spec.width * 0.84, 0.11);
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.castShadow = true;
    bodyGroup.add(cabin);

    // 3. Body-colored roof cap panel
    const roofCapGeo = new THREE.BoxGeometry(spec.width * 0.76, 0.1, cfg.chassis === 'titan' ? 3.2 : 1.45);
    const roofCap = new THREE.Mesh(roofCapGeo, bodyPaint);
    roofCap.position.set(0, spec.roofY, cfg.chassis === 'titan' ? -0.25 : -0.24);
    bodyGroup.add(roofCap);

    // 4. Racing center accent stripe
    const stripeGeo = new THREE.BoxGeometry(0.42, 0.06, spec.length * 0.86);
    const stripe = new THREE.Mesh(stripeGeo, accentMat);
    stripe.position.set(0, cfg.chassis === 'titan' ? 1.32 : cfg.chassis === 'bison' ? 1.15 : 0.85, 0);
    bodyGroup.add(stripe);

    // 5. Front & rear protective bumpers
    const bumpGeo = new THREE.BoxGeometry(spec.width + 0.08, 0.24, 0.3);
    const frontBump = new THREE.Mesh(bumpGeo, trimMat);
    frontBump.position.set(0, 0.44, spec.length / 2 - 0.08);
    const rearBump = new THREE.Mesh(bumpGeo, trimMat);
    rearBump.position.set(0, 0.46, -spec.length / 2 + 0.08);
    bodyGroup.add(frontBump, rearBump);

    // 6. Headlights & Taillights
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3c4,
      emissiveIntensity: 1.6,
      roughness: 0.15,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xff2b2b,
      emissive: 0xff1f1f,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const lightGeo = new THREE.BoxGeometry(0.46, 0.16, 0.12);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(lightGeo, headMat);
      hl.position.set(s * (spec.width * 0.34), cfg.chassis === 'bison' ? 0.88 : 0.64, spec.length / 2 - 0.02);
      const tl = new THREE.Mesh(lightGeo, tailMat);
      tl.position.set(s * (spec.width * 0.34), cfg.chassis === 'bison' ? 0.9 : 0.68, -spec.length / 2 + 0.02);
      bodyGroup.add(hl, tl);
    }

    // 7. Dual exhaust tips + dynamic Nitro boost flames
    const exhaustGeo = new THREE.CylinderGeometry(0.09, 0.1, 0.32, 10);
    exhaustGeo.rotateX(Math.PI / 2);
    const exhaustMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.2 });
    const flameGeo = new THREE.ConeGeometry(0.16, 1.35, 8);
    flameGeo.rotateX(-Math.PI / 2);
    flameGeo.translate(0, 0, -0.68);
    const flameColor = cfg.underglowColor || '#ff6a1a';
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(flameColor), transparent: true, opacity: 0.92 });
    for (const s of [-1, 1]) {
      const ex = new THREE.Mesh(exhaustGeo, exhaustMat);
      ex.position.set(s * 0.44, 0.34, -spec.length / 2 - 0.04);
      bodyGroup.add(ex);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(s * 0.44, 0.34, -spec.length / 2 - 0.12);
      flame.scale.set(0.01, 0.01, 0.01);
      flame.visible = false;
      bodyGroup.add(flame);
      boostFlames.push(flame);
    }

    // 8. Spoiler Attachments
    const tailZ = -spec.length / 2 + 0.28;
    const deckY = cfg.chassis === 'titan' ? 2.08 : cfg.chassis === 'bison' ? 1.18 : 0.88;
    if (cfg.spoiler === 'lip') {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.88, 0.1, 0.28), accentMat);
      lip.position.set(0, deckY + 0.08, tailZ);
      bodyGroup.add(lip);
    } else if (cfg.spoiler === 'gt') {
      const strutGeo = new THREE.BoxGeometry(0.09, 0.44, 0.24);
      const wingGeo = new THREE.BoxGeometry(spec.width * 1.04, 0.08, 0.46);
      const endGeo = new THREE.BoxGeometry(0.06, 0.28, 0.56);
      for (const s of [-1, 1]) {
        const st = new THREE.Mesh(strutGeo, trimMat);
        st.position.set(s * 0.55, deckY + 0.2, tailZ);
        bodyGroup.add(st);
        const ep = new THREE.Mesh(endGeo, accentMat);
        ep.position.set(s * (spec.width * 0.52), deckY + 0.4, tailZ);
        bodyGroup.add(ep);
      }
      const wg = new THREE.Mesh(wingGeo, accentMat);
      wg.position.set(0, deckY + 0.42, tailZ);
      wg.rotation.x = 0.12;
      wg.castShadow = true;
      bodyGroup.add(wg);
    } else if (cfg.spoiler === 'twin') {
      const finGeo = new THREE.BoxGeometry(0.1, 0.56, 0.72);
      const topGeo = new THREE.BoxGeometry(spec.width * 1.08, 0.08, 0.34);
      for (const s of [-1, 1]) {
        const fn = new THREE.Mesh(finGeo, accentMat);
        fn.position.set(s * 0.72, deckY + 0.26, tailZ - 0.08);
        bodyGroup.add(fn);
      }
      const w1 = new THREE.Mesh(topGeo, bodyPaint);
      w1.position.set(0, deckY + 0.36, tailZ);
      const w2 = new THREE.Mesh(topGeo, accentMat);
      w2.position.set(0, deckY + 0.56, tailZ - 0.18);
      bodyGroup.add(w1, w2);
    }

    // 9. Roof Weapon Turret Mount
    weaponTurret.position.set(0, spec.roofY + 0.12, cfg.chassis === 'titan' ? 0.15 : -0.18);
    const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.18, 12), trimMat);
    turretBase.position.y = 0.06;
    weaponTurret.add(turretBase);

    const gunAccent = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.35, metalness: 0.5 });
    if (cfg.weapon === 'autocannon') {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.26, 0.62), trimMat);
      housing.position.set(0, 0.24, 0);
      weaponTurret.add(housing);
      const barrelGeo = new THREE.CylinderGeometry(0.055, 0.06, 1.05, 8);
      barrelGeo.rotateX(Math.PI / 2);
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(barrelGeo, exhaustMat);
        b.position.set(s * 0.16, 0.24, 0.62);
        weaponTurret.add(b);
      }
      muzzlePoint.position.set(0, 0.24, 1.2);
    } else if (cfg.weapon === 'rockets') {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.42, 0.88), trimMat);
      pod.position.set(0, 0.32, 0.04);
      weaponTurret.add(pod);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.08, 0.12), gunAccent);
      cap.position.set(0, 0.48, 0.46);
      weaponTurret.add(cap);
      const tubeGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.92, 10);
      tubeGeo.rotateX(Math.PI / 2);
      for (const sx of [-0.18, 0.18]) {
        for (const sy of [0.24, 0.4]) {
          const t = new THREE.Mesh(tubeGeo, exhaustMat);
          t.position.set(sx, sy, 0.08);
          weaponTurret.add(t);
        }
      }
      muzzlePoint.position.set(0, 0.34, 0.9);
    } else {
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.68), trimMat);
      cradle.position.set(0, 0.24, 0);
      weaponTurret.add(cradle);
      const mortarTube = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.95, 12), gunAccent);
      mortarTube.rotation.x = Math.PI / 3;
      mortarTube.position.set(0, 0.44, 0.24);
      weaponTurret.add(mortarTube);
      muzzlePoint.position.set(0, 0.72, 0.75);
    }
    weaponTurret.add(muzzlePoint);
    bodyGroup.add(weaponTurret);

    // 10. Four Articulated Wheels (Front steering pivots + spin groups)
    const wheelPositions: Array<[number, number, boolean]> = [
      [-spec.trackX, spec.wheelBase, true],
      [spec.trackX, spec.wheelBase, true],
      [-spec.trackX, -spec.wheelBase, false],
      [spec.trackX, -spec.wheelBase, false],
    ];
    for (const [wx, wz, isFront] of wheelPositions) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, spec.wheelRadius, wz);
      const wMesh = makeWheelMesh(spec.wheelRadius, cfg.wheels, accentMat);
      pivot.add(wMesh);
      root.add(pivot);
      wheels.push(wMesh);
      if (isFront) frontPivots.push(pivot);
    }

    // 11. Subtle Ground Underglow Plane
    if (underglowMesh) {
      root.remove(underglowMesh);
      underglowMesh.geometry.dispose();
      (underglowMesh.material as THREE.Material).dispose();
      underglowMesh = null;
    }
    if (cfg.underglowColor) {
      const ugGeo = new THREE.PlaneGeometry(spec.width * 1.15, spec.length * 1.02);
      ugGeo.rotateX(-Math.PI / 2);
      const ugMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        color: new THREE.Color(cfg.underglowColor),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      underglowMesh = new THREE.Mesh(ugGeo, ugMat);
      underglowMesh.position.y = 0.08;
      root.add(underglowMesh);
    }

    // Adjust shadow & nameplate elevation to chassis size
    shadowQuad.scale.set(spec.width / 2.02, 1, spec.length / 4.35);
    if (nameSprite) nameSprite.position.y = spec.roofY + 1.85;
  }

  // Track non-bodyGroup children (wheels) cleanly when rebuilding
  function clearAndRebuild(cfg: VehicleConfig) {
    // Remove previously attached wheel pivots
    for (let i = root.children.length - 1; i >= 0; i--) {
      const ch = root.children[i];
      if (ch !== bodyGroup && ch !== shadowQuad && ch !== nameSprite && ch !== underglowMesh) {
        root.remove(ch);
      }
    }
    rebuild(cfg);
  }

  rebuild(initialConfig);

  return {
    root,
    bodyGroup,
    weaponTurret,
    muzzlePoint,
    frontPivots,
    wheels,
    boostFlames,
    paintMaterials,
    hitFlashMats,
    get underglowMesh() {
      return underglowMesh;
    },
    nameSprite,
    config: currentConfig,
    updateNameplate(name: string, hp: number, maxHp: number, isLocal: boolean) {
      if (!nameSprite || !nameCanvas || !nameTex) return;
      nameSprite.visible = !isLocal;
      if (isLocal) return;
      const key = `${name}|${hp}|${maxHp}`;
      if (key === lastNameKey) return;
      lastNameKey = key;
      drawNameplateCanvas(nameCanvas, name, hp, maxHp);
      nameTex.needsUpdate = true;
    },
    setHitFlash(amount: number) {
      const intensity = Math.max(0, Math.min(1, amount));
      for (const m of paintMaterials) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = intensity * 0.65;
      }
    },
    setConfig(cfg: VehicleConfig) {
      currentConfig = { ...cfg };
      clearAndRebuild(cfg);
      this.config = currentConfig;
    },
    dispose() {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
      nameTex?.dispose();
    },
  };
}
