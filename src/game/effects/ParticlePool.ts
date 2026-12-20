import * as THREE from 'three';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  scaleVel: number;
  age: number;
  life: number;
  gravity: number;
  color: THREE.Color;
  rotSpeed: number;
  rx: number;
  ry: number;
}

const MAX_PARTICLES = 280;
const _dummy = new THREE.Object3D();

/**
 * Zero-GC InstancedMesh particle pool for sparks, drift smoke, nitro trails,
 * debris chunks, and explosions.
 */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private cursor = 0;

  constructor() {
    const geo = new THREE.IcosahedronGeometry(0.45, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        scaleVel: 0,
        age: 0,
        life: 1,
        gravity: 0,
        color: new THREE.Color(0xffffff),
        rotSpeed: 0,
        rx: 0,
        ry: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.0001);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, this.particles[i].color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private alloc(): Particle {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    return p;
  }

  spawnExplosion(x: number, y: number, z: number, radius = 6) {
    const count = Math.min(34, Math.floor(14 + radius * 2));
    for (let i = 0; i < count; i++) {
      const p = this.alloc();
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() * 0.8 + 0.1) * Math.PI * 0.5;
      const spd = (0.4 + Math.random() * 1.1) * (radius * 2.4);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 1.2;
      p.y = y + Math.random() * 0.8;
      p.z = z + (Math.random() - 0.5) * 1.2;
      p.vx = Math.cos(ang) * Math.cos(elev) * spd;
      p.vy = Math.sin(elev) * spd + 3;
      p.vz = Math.sin(ang) * Math.cos(elev) * spd;
      p.age = 0;
      p.life = 0.35 + Math.random() * 0.55;
      const isSmoke = i % 3 === 0;
      p.scale = isSmoke ? 1.1 + Math.random() * 1.1 : 0.7 + Math.random() * 0.9;
      p.scaleVel = isSmoke ? 1.6 : -0.9;
      p.gravity = isSmoke ? -3.0 : 18;
      p.rotSpeed = (Math.random() - 0.5) * 8;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      if (isSmoke) p.color.setHex(0x334155);
      else if (i % 2 === 0) p.color.setHex(0xff6a1a);
      else p.color.setHex(0xfde047);
    }
  }

  spawnSparks(x: number, y: number, z: number, count = 8, hex = 0xfbbf24) {
    for (let i = 0; i < count; i++) {
      const p = this.alloc();
      const ang = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2 + Math.random() * 8;
      p.vz = Math.sin(ang) * spd;
      p.scale = 0.25 + Math.random() * 0.2;
      p.scaleVel = -0.35;
      p.age = 0;
      p.life = 0.22 + Math.random() * 0.24;
      p.gravity = 24;
      p.rotSpeed = 6;
      p.rx = 0;
      p.ry = 0;
      p.color.setHex(hex);
    }
  }

  spawnSmoke(x: number, y: number, z: number, scale = 0.55, hex = 0xdbe4ee) {
    const p = this.alloc();
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.35;
    p.y = y;
    p.z = z + (Math.random() - 0.5) * 0.35;
    p.vx = (Math.random() - 0.5) * 1.4;
    p.vy = 0.8 + Math.random() * 1.2;
    p.vz = (Math.random() - 0.5) * 1.4;
    p.scale = scale;
    p.scaleVel = 1.2;
    p.age = 0;
    p.life = 0.45 + Math.random() * 0.25;
    p.gravity = -1.2;
    p.rotSpeed = 1.5;
    p.rx = Math.random() * 3;
    p.ry = Math.random() * 3;
    p.color.setHex(hex);
  }

  update(dt: number) {
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.1) {
        p.y = 0.1;
        p.vy *= -0.35;
      }
      p.rx += p.rotSpeed * dt;
      p.ry += p.rotSpeed * dt * 0.7;
      const t = p.age / p.life;
      const s = Math.max(0.02, (p.scale + p.scaleVel * p.age) * (1 - t * 0.65));

      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.rx, p.ry, 0);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
