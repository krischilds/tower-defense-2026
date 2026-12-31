import * as THREE from 'three/webgpu';
import type { World } from '../sim/world';
import type { GameEvent } from '../sim/types';
import { tileHeight } from '../sim/grid';
import { getEffectiveTowerDef } from '../data/towers';

const MAX_PARTICLES = 400;
const UP = new THREE.Vector3(0, 1, 0);
const SMOKE_SPACING = 0.2;

interface Bolt {
  meshes: THREE.Mesh[];
  ttl: number;
}

interface Explosion {
  root: THREE.Group;
  flames: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; offset: THREE.Vector3; size: number }[];
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  elapsed: number;
}

/** Projectiles, beams, lightning and particles. Purely visual; driven by sim state and events. */
export class EffectsRenderer {
  readonly group = new THREE.Group();
  private projectiles = new Map<number, THREE.Object3D>();
  private beams = new Map<number, THREE.Mesh>();
  private bolts: Bolt[] = [];
  private explosions: Explosion[] = [];
  private mats = new Map<number, THREE.MeshBasicMaterial>();
  private shellMats = new Map<number, THREE.MeshStandardMaterial>();
  private missileMats = new Map<number, THREE.MeshBasicMaterial>();
  private unitCyl = new THREE.CylinderGeometry(1, 1, 1, 12);
  private shell = new THREE.LatheGeometry([
    new THREE.Vector2(0, -0.17),
    new THREE.Vector2(0.045, -0.17),
    new THREE.Vector2(0.05, -0.15),
    new THREE.Vector2(0.05, 0.04),
    new THREE.Vector2(0.047, 0.09),
    new THREE.Vector2(0.035, 0.15),
    new THREE.Vector2(0.02, 0.2),
    new THREE.Vector2(0, 0.23),
  ], 16);
  private missileBody = new THREE.CylinderGeometry(0.08, 0.08, 0.3, 16);
  private missileNose = new THREE.ConeGeometry(0.08, 0.17, 16);
  private bomb = new THREE.SphereGeometry(0.17, 16, 12);
  private bombMaterial = new THREE.MeshStandardMaterial({ color: 0x454a52, metalness: 0.65, roughness: 0.4 });
  private blastTile = new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2);
  // Add a fraction of the existing pixel color so every tile keeps its hue.
  private blastMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(0.7, 0.7, 0.7),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  private flamePlane = new THREE.PlaneGeometry(1, 1);
  private shockwave = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  private flameTexture: THREE.DataTexture;
  private missileFin: THREE.ExtrudeGeometry;
  private missileBodyMaterial = new THREE.MeshStandardMaterial({
    color: 0xaab4bc, metalness: 0.6, roughness: 0.45, transparent: true, depthTest: false, depthWrite: false,
  });
  private smokeDistance = new Map<number, number>();

  private particles?: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private smokeParticles?: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private smokeTexture?: THREE.DataTexture;
  private pPos: Float32Array;
  private pVel: Float32Array;
  private pLife: Float32Array;
  private pMax: Float32Array;
  private pSize: Float32Array;
  private pSmoke: Uint8Array;
  private pNext = 0;
  private tmpM = new THREE.Matrix4();
  private tmpC = new THREE.Color();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpScale = new THREE.Vector3();

  constructor(
    private toWorld: (x: number, y: number, h: number) => THREE.Vector3,
    private muzzle: (t: import('../sim/world').PlacedTower) => THREE.Vector3,
    private readonly particlesEnabled = true,
  ) {
    const particleCount = particlesEnabled ? MAX_PARTICLES : 0;
    this.pPos = new Float32Array(particleCount * 3);
    this.pVel = new Float32Array(particleCount * 3);
    this.pLife = new Float32Array(particleCount);
    this.pMax = new Float32Array(particleCount);
    this.pSize = new Float32Array(particleCount);
    this.pSmoke = new Uint8Array(particleCount);
    const fin = new THREE.Shape();
    fin.moveTo(0.065, -0.14);
    fin.lineTo(0.19, -0.19);
    fin.lineTo(0.07, 0.015);
    fin.closePath();
    this.missileFin = new THREE.ExtrudeGeometry(fin, { depth: 0.015, bevelEnabled: false });
    this.missileFin.translate(0, 0, -0.0075);

    const flameSize = 64;
    const flamePixels = new Uint8Array(flameSize * flameSize * 4);
    for (let y = 0; y < flameSize; y++) {
      for (let x = 0; x < flameSize; x++) {
        const px = (x + 0.5) / flameSize * 2 - 1;
        const py = (y + 0.5) / flameSize * 2 - 1;
        const distance = Math.hypot(px, py);
        const noise = Math.sin(x * 0.47 + Math.sin(y * 0.23) * 2) * Math.sin(y * 0.38 + Math.cos(x * 0.21) * 2);
        const edge = Math.max(0, Math.min(1, (1 - distance + noise * 0.18) * 3));
        const heat = Math.max(0, 1 - distance);
        const offset = (y * flameSize + x) * 4;
        flamePixels.set([255, Math.round(65 + 190 * heat), Math.round(10 + 210 * heat * heat), Math.round(edge * 210)], offset);
      }
    }
    this.flameTexture = new THREE.DataTexture(flamePixels, flameSize, flameSize);
    this.flameTexture.colorSpace = THREE.SRGBColorSpace;
    this.flameTexture.magFilter = THREE.LinearFilter;
    this.flameTexture.minFilter = THREE.LinearFilter;
    this.flameTexture.needsUpdate = true;

    if (!particlesEnabled) return;
    const textureSize = 64;
    const pixels = new Uint8Array(textureSize * textureSize * 4);
    for (let y = 0; y < textureSize; y++) {
      for (let x = 0; x < textureSize; x++) {
        const distance = Math.hypot((x + 0.5) / textureSize * 2 - 1, (y + 0.5) / textureSize * 2 - 1);
        const alpha = Math.max(0, 1 - distance);
        const offset = (y * textureSize + x) * 4;
        pixels.set([255, 255, 255, Math.round(alpha * alpha * 180)], offset);
      }
    }
    this.smokeTexture = new THREE.DataTexture(pixels, textureSize, textureSize);
    this.smokeTexture.magFilter = THREE.LinearFilter;
    this.smokeTexture.minFilter = THREE.LinearFilter;
    this.smokeTexture.needsUpdate = true;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.smokeTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX_PARTICLES);
    this.particles.frustumCulled = false;
    this.particles.count = MAX_PARTICLES;
    for (let i = 0; i < MAX_PARTICLES; i++) this.particles.setColorAt(i, this.tmpC.setHex(0xffffff));
    const smokeMaterial = new THREE.MeshBasicMaterial({
      color: 0x89929a,
      map: this.smokeTexture,
      transparent: true,
      depthWrite: false,
    });
    this.smokeParticles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), smokeMaterial, MAX_PARTICLES);
    this.smokeParticles.frustumCulled = false;
    this.smokeParticles.count = MAX_PARTICLES;
    this.hideAll();
    this.group.add(this.particles);
    this.group.add(this.smokeParticles);
  }

  update(world: World, dt: number, camera: THREE.Camera) {
    for (const ev of world.drainEvents()) this.handle(ev, world);
    this.syncProjectiles(world);
    if (this.particlesEnabled) {
      const liveMissiles = new Set(world.projectiles.filter((p) => p.kind === 'missile').map((p) => p.id));
      for (const id of this.smokeDistance.keys()) if (!liveMissiles.has(id)) this.smokeDistance.delete(id);
    }
    this.syncBeams(world);
    this.updateBolts(dt);
    this.updateExplosions(dt, camera);
    this.updateParticles(dt, camera);
  }

  reset() {
    for (const projectile of this.projectiles.values()) this.group.remove(projectile);
    for (const beam of this.beams.values()) this.group.remove(beam);
    for (const bolt of this.bolts) bolt.meshes.forEach((mesh) => this.group.remove(mesh));
    for (const explosion of this.explosions) this.removeExplosion(explosion);
    this.projectiles.clear();
    this.beams.clear();
    this.bolts = [];
    this.explosions = [];
    this.smokeDistance.clear();
    this.pLife.fill(0);
    this.pNext = 0;
    this.hideAll();
  }

  dispose() {
    this.reset();
    this.unitCyl.dispose();
    this.mats.forEach((material) => material.dispose());
    this.shell.dispose();
    this.shellMats.forEach((material) => material.dispose());
    this.missileMats.forEach((material) => material.dispose());
    this.missileBody.dispose();
    this.missileNose.dispose();
    this.bomb.dispose();
    this.bombMaterial.dispose();
    this.blastTile.dispose();
    this.blastMaterial.dispose();
    this.flamePlane.dispose();
    this.shockwave.dispose();
    this.flameTexture.dispose();
    this.missileFin.dispose();
    this.missileBodyMaterial.dispose();
    this.particles?.geometry.dispose();
    this.particles?.material.dispose();
    this.smokeParticles?.geometry.dispose();
    this.smokeParticles?.material.dispose();
    this.smokeTexture?.dispose();
  }

  private material(color: number) {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color });
      this.mats.set(color, m);
    }
    return m;
  }

  private shellMaterial(color: number) {
    let m = this.shellMats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.4, transparent: true, depthTest: false, depthWrite: false });
      this.shellMats.set(color, m);
    }
    return m;
  }

  private handle(ev: GameEvent, world: World) {
    if (ev.type === 'bombBlast') {
      const meshes = ev.tiles.map((position) => {
        const tile = world.grid.get(position.x, position.y);
        if (!tile) throw new Error(`Invalid blast tile at ${position.x},${position.y}`);
        const mesh = new THREE.Mesh(this.blastTile, this.blastMaterial);
        mesh.name = 'bomb-blast';
        mesh.position.copy(this.toWorld(tile.x, tile.y, tileHeight(tile) + 0.03));
        mesh.renderOrder = -1;
        this.group.add(mesh);
        return mesh;
      });
      this.bolts.push({ meshes, ttl: 0.3 });
      this.explode(this.toWorld(ev.x, ev.y, ev.height));
      return;
    }
    if (ev.type === 'hit' && ev.big) this.explode(this.toWorld(ev.x, ev.y, ev.blocked ? 1 : 0.45));
    if (!this.particlesEnabled && ev.type === 'hit') {
      const impact = new THREE.Mesh(this.unitCyl, this.material(ev.color));
      const radius = ev.big ? 0.25 : 0.12;
      impact.position.copy(this.toWorld(ev.x, ev.y, ev.blocked ? 1 : 0.45));
      impact.scale.set(radius, 0.12, radius);
      this.group.add(impact);
      this.bolts.push({ meshes: [impact], ttl: 0.12 });
      return;
    }
    if (!this.particlesEnabled && ev.type !== 'chain') return;
    switch (ev.type) {
      case 'shot': {
        const p = this.toWorld(ev.x, ev.y, 0.85);
        this.burst(p, ev.color, 4, 1.5, 0.05);
        break;
      }
      case 'hit': {
        const p = this.toWorld(ev.x, ev.y, ev.blocked ? 1 : 0.45);
        this.burst(p, ev.color, ev.big ? 22 : 8, ev.big ? 3.5 : 2, ev.big ? 0.09 : 0.06);
        break;
      }
      case 'death': {
        const p = this.toWorld(ev.x, ev.y, 0.5);
        this.burst(p, ev.color, 24, 3.5, 0.1);
        this.burst(p, 0xffffff, 8, 2, 0.07);
        break;
      }
      case 'missileTrail': {
        const from = this.toWorld(ev.from.x, ev.from.y, 0.8);
        const to = this.toWorld(ev.to.x, ev.to.y, 0.8);
        const length = from.distanceTo(to);
        if (!this.smokeDistance.has(ev.id)) this.smoke(from);
        let next = SMOKE_SPACING - (this.smokeDistance.get(ev.id) ?? 0);
        while (next <= length) {
          this.smoke(from.clone().lerp(to, next / length));
          next += SMOKE_SPACING;
        }
        this.smokeDistance.set(ev.id, SMOKE_SPACING - (next - length));
        break;
      }
      case 'chain': {
        const pts = ev.points.map((q, i) => this.toWorld(q.x, q.y, i === 0 ? 0.85 : 0.5));
        const meshes: THREE.Mesh[] = [];
        for (let i = 0; i + 1 < pts.length; i++) {
          let prev = pts[i];
          const steps = 4;
          for (let s = 1; s <= steps; s++) {
            const next = pts[i + 1].clone().lerp(pts[i], 1 - s / steps);
            if (s < steps) next.add(this.tmpV.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3));
            const m = new THREE.Mesh(this.unitCyl, this.material(0xbff3ff));
            this.place(m, prev, next, 0.03);
            this.group.add(m);
            meshes.push(m);
            prev = next;
          }
          this.burst(pts[i + 1], ev.color, 4, 1.5, 0.05);
        }
        this.bolts.push({ meshes, ttl: 0.12 });
        break;
      }
    }
  }

  private place(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    const len = a.distanceTo(b);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.set(radius, Math.max(len, 0.001), radius);
    this.tmpV.copy(b).sub(a).normalize();
    m.quaternion.copy(this.tmpQ.setFromUnitVectors(UP, this.tmpV));
  }

  private makeMissile(color: number): THREE.Group {
    const missile = new THREE.Group();
    missile.name = 'missile';
    let accent = this.missileMats.get(color);
    if (!accent) {
      accent = new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false });
      this.missileMats.set(color, accent);
    }
    const body = new THREE.Mesh(this.missileBody, this.missileBodyMaterial);
    const nose = new THREE.Mesh(this.missileNose, accent);
    nose.position.y = 0.235;
    missile.add(body, nose);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(this.missileFin, accent);
      fin.rotation.y = i * Math.PI / 2;
      missile.add(fin);
    }
    return missile;
  }

  private syncProjectiles(world: World) {
    const live = new Set<number>();
    for (const p of world.projectiles) {
      live.add(p.id);
      let m = this.projectiles.get(p.id);
      if (!m) {
        m = p.kind === 'bomb' ? new THREE.Mesh(this.bomb, this.bombMaterial)
          : p.kind === 'missile' ? this.makeMissile(p.color) : new THREE.Mesh(this.shell, this.shellMaterial(p.color));
        if (p.kind === 'bomb') m.name = 'bomb';
        else m.traverse((object) => {
          if (object instanceof THREE.Mesh) object.renderOrder = 100;
        });
        this.projectiles.set(p.id, m);
        this.group.add(m);
      }
      m.position.copy(this.toWorld(p.x, p.y, p.kind === 'bomb' ? p.height : 0.8));
      this.tmpV.set(p.dx, 0, p.dy).normalize();
      if (this.tmpV.lengthSq() > 0) m.quaternion.setFromUnitVectors(UP, this.tmpV);
    }
    for (const [id, m] of this.projectiles) {
      if (live.has(id)) continue;
      this.group.remove(m);
      this.projectiles.delete(id);
    }
  }

  private syncBeams(world: World) {
    const byId = new Map(world.enemies.map((e) => [e.id, e]));
    const active = new Set<number>();
    for (const t of world.allTowers()) {
      const def = getEffectiveTowerDef(t);
      const target = t.firing && t.targetId !== null ? byId.get(t.targetId) : undefined;
      if (def.kind !== 'beam' || !target) continue;
      active.add(t.id);
      let m = this.beams.get(t.id);
      if (!m) {
        m = new THREE.Mesh(this.unitCyl, this.material(def.color));
        this.beams.set(t.id, m);
        this.group.add(m);
      }
      m.material = this.material(def.color);
      this.place(m, this.muzzle(t), this.toWorld(target.x, target.y, 0.5), 0.035 + Math.random() * 0.015);
      if (this.particlesEnabled && Math.random() < 0.5) this.burst(this.toWorld(target.x, target.y, 0.5), def.color, 1, 1.2, 0.04);
    }
    for (const [id, m] of this.beams) {
      if (active.has(id)) continue;
      this.group.remove(m);
      this.beams.delete(id);
    }
  }

  private updateBolts(dt: number) {
    this.bolts = this.bolts.filter((b) => {
      b.ttl -= dt;
      if (b.ttl > 0) return true;
      b.meshes.forEach((m) => this.group.remove(m));
      return false;
    });
  }

  private explode(position: THREE.Vector3) {
    const root = new THREE.Group();
    root.name = 'explosion';
    root.position.copy(position);
    const offsets = this.particlesEnabled
      ? [[0, 0, 0, 1.5], [-0.32, 0.12, 0.04, 1], [0.3, 0.1, -0.08, 1.1], [0.04, 0.28, 0.25, 1], [-0.04, 0.2, -0.26, 0.9]]
      : [[0, 0, 0, 1.5], [0.2, 0.12, -0.1, 1]];
    const flames = offsets.map(([x, y, z, size]) => {
      const mesh = new THREE.Mesh(this.flamePlane, new THREE.MeshBasicMaterial({
        map: this.flameTexture, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      mesh.name = 'explosion-flame';
      root.add(mesh);
      return { mesh, offset: new THREE.Vector3(x, y, z), size };
    });
    const ring = new THREE.Mesh(this.shockwave, new THREE.MeshBasicMaterial({
      color: 0xffae51, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }));
    ring.position.y = 0.03;
    root.add(ring);
    this.group.add(root);
    this.explosions.push({ root, flames, ring, elapsed: 0 });
    if (this.particlesEnabled) {
      this.burst(position, 0xff8a26, 24, 4, 0.14);
      this.burst(position, 0xffe6a0, 12, 5, 0.08);
      this.explosionSmoke(position);
    }
  }

  private updateExplosions(dt: number, camera: THREE.Camera) {
    camera.getWorldQuaternion(this.tmpQ);
    this.explosions = this.explosions.filter((explosion) => {
      explosion.elapsed += dt;
      const progress = Math.min(1, explosion.elapsed / 0.9);
      if (progress >= 1) {
        this.removeExplosion(explosion);
        return false;
      }
      const expansion = 0.25 + 1.3 * Math.min(1, progress * 4);
      for (const { mesh, offset, size } of explosion.flames) {
        mesh.quaternion.copy(this.tmpQ);
        mesh.position.copy(offset).multiplyScalar(expansion);
        mesh.position.y += 0.1 + progress * 0.65;
        mesh.scale.setScalar(size * expansion);
        mesh.material.opacity = 0.9 * Math.pow(1 - progress, 1.5);
      }
      explosion.ring.scale.setScalar(0.15 + 1.35 * Math.sqrt(progress));
      explosion.ring.material.opacity = 0.7 * Math.pow(1 - progress, 2);
      return true;
    });
  }

  private removeExplosion(explosion: Explosion) {
    this.group.remove(explosion.root);
    for (const { mesh } of explosion.flames) mesh.material.dispose();
    explosion.ring.material.dispose();
  }

  private explosionSmoke(at: THREE.Vector3) {
    if (!this.particles || !this.smokeParticles) return;
    for (let n = 0; n < 16; n++) {
      const i = this.pNext++ % MAX_PARTICLES;
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.3 + Math.random() * 1.2;
      this.pPos.set([at.x, at.y, at.z], i * 3);
      this.pVel.set([Math.cos(angle) * speed, 0.7 + Math.random() * 1.2, Math.sin(angle) * speed], i * 3);
      this.pMax[i] = this.pLife[i] = 1 + Math.random() * 0.7;
      this.pSize[i] = 0.2 + Math.random() * 0.2;
      this.pSmoke[i] = 1;
      this.tmpM.makeScale(0, 0, 0);
      this.particles.setMatrixAt(i, this.tmpM);
    }
  }

  private burst(at: THREE.Vector3, color: number, n: number, speed: number, size: number) {
    if (!this.particles || !this.smokeParticles) return;
    this.tmpC.setHex(color);
    for (let k = 0; k < n; k++) {
      const i = this.pNext++ % MAX_PARTICLES;
      this.pPos.set([at.x, at.y, at.z], i * 3);
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 0.8 + 0.2;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.pVel.set([Math.cos(a) * s, up * s, Math.sin(a) * s], i * 3);
      this.pMax[i] = this.pLife[i] = 0.35 + Math.random() * 0.35;
      this.pSize[i] = size * (0.7 + Math.random() * 0.6);
      this.pSmoke[i] = 0;
      this.tmpM.makeScale(0, 0, 0);
      this.smokeParticles.setMatrixAt(i, this.tmpM);
      this.particles.setColorAt(i, this.tmpC);
    }
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
  }

  private smoke(at: THREE.Vector3) {
    if (!this.particles) return;
    const i = this.pNext++ % MAX_PARTICLES;
    this.pPos.set([at.x, at.y, at.z], i * 3);
    this.pVel.set([(Math.random() - 0.5) * 0.15, 0.3 + Math.random() * 0.2, (Math.random() - 0.5) * 0.15], i * 3);
    this.pMax[i] = this.pLife[i] = 0.6 + Math.random() * 0.3;
    this.pSize[i] = 0.11 + Math.random() * 0.05;
    this.pSmoke[i] = 1;
    this.tmpM.makeScale(0, 0, 0);
    this.particles.setMatrixAt(i, this.tmpM);
  }

  private hideAll() {
    if (!this.particles || !this.smokeParticles) return;
    this.tmpM.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.setMatrixAt(i, this.tmpM);
      this.smokeParticles.setMatrixAt(i, this.tmpM);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    this.smokeParticles.instanceMatrix.needsUpdate = true;
  }

  private updateParticles(dt: number, camera: THREE.Camera) {
    if (!this.particles || !this.smokeParticles) return;
    camera.getWorldQuaternion(this.tmpQ);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const o = i * 3;
      if (!this.pSmoke[i]) this.pVel[o + 1] -= 7 * dt;
      this.pPos[o] += this.pVel[o] * dt;
      this.pPos[o + 1] = Math.max(0.2, this.pPos[o + 1] + this.pVel[o + 1] * dt);
      this.pPos[o + 2] += this.pVel[o + 2] * dt;
      const remaining = Math.max(0, this.pLife[i] / this.pMax[i]);
      const s = this.pSize[i] * remaining * (this.pSmoke[i] ? 1 + (1 - remaining) * 2 : 1);
      this.tmpM.compose(
        this.tmpV.set(this.pPos[o], this.pPos[o + 1], this.pPos[o + 2]),
        this.tmpQ,
        this.tmpScale.set(s * 2, s * 2, s * 2),
      );
      if (this.pSmoke[i]) {
        this.smokeParticles.setMatrixAt(i, this.tmpM);
      } else {
        this.particles.setMatrixAt(i, this.tmpM);
      }
    }
    this.particles.instanceMatrix.needsUpdate = true;
    this.smokeParticles.instanceMatrix.needsUpdate = true;
  }
}
