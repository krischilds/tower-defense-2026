import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { EffectsRenderer } from '../src/render/effects';
import { Grid } from '../src/sim/grid';
import { updateCombat } from '../src/sim/combat';
import { World } from '../src/sim/world';

describe('catapult effects', () => {
  it('brightens each affected tile at its actual height without tinting its color', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.#TO'] }), 1000);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), false);
    world.events.push({
      type: 'bombBlast', x: 2, y: 0, height: 1, color: 0xff914d,
      tiles: [0, 1, 2, 3, 4].map((x) => ({ x, y: 0 })),
    });
    effects.update(world, 0, new THREE.PerspectiveCamera());
    const highlights = effects.group.children.filter((child) => child.name === 'bomb-blast');
    expect(highlights.map((highlight) => highlight.position.y)).toEqual([0.23, 0.23, 0.93, 4.03, 0.23]);
    const first = highlights[0];
    if (!(first instanceof THREE.Mesh) || !(first.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected blast highlight material');
    }
    const material = first.material;
    expect(highlights.every((highlight) => highlight instanceof THREE.Mesh && highlight.material === material)).toBe(true);
    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.DstColorFactor);
    expect(material.blendDst).toBe(THREE.OneFactor);
    expect(material.color.r).toBeCloseTo(material.color.g);
    expect(material.color.g).toBeCloseTo(material.color.b);
    expect(material.color.r).toBeGreaterThan(0);
    const flame = effects.group.getObjectByName('explosion-flame');
    expect(first.renderOrder).toBeLessThan(flame!.renderOrder);
    effects.dispose();
  });

  it.each([true, false])('renders the flying bomb and nine blast tiles with particles enabled: %s', (particles) => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.......O', '.........', '.........'] }), 1000);
    world.spawning = false;
    world.placeTower('catapult', 1, 1);
    world.spawnEnemy('basic', { x: 7, y: 1 });
    world.towerAt(1, 1)!.aim = Math.PI / 2;
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), particles);
    const camera = new THREE.PerspectiveCamera();
    updateCombat(world, 0);
    updateCombat(world, 0.5);
    effects.update(world, 0, camera);
    const bomb = effects.group.getObjectByName('bomb');
    const projectile = world.projectiles[0];
    if (!bomb || projectile.kind !== 'bomb') throw new Error('Expected a visible bomb');
    expect(bomb.position.y).toBeCloseTo(projectile.height);
    expect(bomb.position.y).toBeGreaterThan(0.9);
    updateCombat(world, 0.5);
    effects.update(world, 0, camera);
    expect(effects.group.getObjectByName('bomb')).toBeUndefined();
    expect(effects.group.children.filter((child) => child.name === 'bomb-blast')).toHaveLength(9);
    effects.update(world, 0.31, camera);
    expect(effects.group.children.some((child) => child.name === 'bomb-blast')).toBe(false);
    effects.dispose();
  });

  it.each([true, false])('expands and fades an impact fireball with particles enabled: %s', (particles) => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.O'] }), 1000);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), particles);
    const camera = new THREE.PerspectiveCamera();
    camera.rotation.set(-0.5, 0.3, 0);
    world.events.push({ type: 'bombBlast', x: 1, y: 0, height: 2, color: 0xff914d, tiles: [{ x: 1, y: 0 }] });
    effects.update(world, 0, camera);
    const explosion = effects.group.getObjectByName('explosion');
    const flame = explosion?.getObjectByName('explosion-flame');
    if (!(flame instanceof THREE.Mesh) || !(flame.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected an explosion flame');
    }
    expect(explosion?.position.y).toBe(2);
    expect(flame.material.map).toBeInstanceOf(THREE.DataTexture);
    expect(Math.abs(flame.quaternion.dot(camera.quaternion))).toBeCloseTo(1);
    const initialSize = flame.scale.x;
    const initialOpacity = flame.material.opacity;
    effects.update(world, 0.2, camera);
    expect(flame.scale.x).toBeGreaterThan(initialSize);
    expect(flame.material.opacity).toBeLessThan(initialOpacity);
    if (particles) {
      const smoke = effects.group.children.find((child) =>
        child instanceof THREE.InstancedMesh && child.material instanceof THREE.MeshBasicMaterial
        && child.material.blending === THREE.NormalBlending,
      );
      if (!(smoke instanceof THREE.InstancedMesh)) throw new Error('Expected explosion smoke');
      const matrix = new THREE.Matrix4();
      smoke.getMatrixAt(36, matrix);
      expect(new THREE.Vector3().setFromMatrixScale(matrix).x).toBeGreaterThan(0);
    }
    const dispose = vi.spyOn(flame.material, 'dispose');
    effects.update(world, 0.8, camera);
    expect(effects.group.getObjectByName('explosion')).toBeUndefined();
    expect(dispose).toHaveBeenCalledOnce();
    effects.dispose();
  });

  it('creates independent explosions for splash hits and cleans them up on reset', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.O'] }), 1000);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), false);
    const camera = new THREE.PerspectiveCamera();
    world.events.push({ type: 'hit', x: 0, y: 0, color: 0xffa84d, big: true });
    effects.update(world, 0.2, camera);
    const first = effects.group.getObjectByName('explosion');
    if (!first) throw new Error('Expected first explosion');
    const firstFlame = first.getObjectByName('explosion-flame');
    if (!(firstFlame instanceof THREE.Mesh) || !(firstFlame.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected first explosion flame');
    }
    world.events.push({ type: 'hit', x: 2, y: 0, color: 0xffd34d, big: true });
    effects.update(world, 0.1, camera);
    const explosions = effects.group.children.filter((child) => child.name === 'explosion');
    expect(explosions).toHaveLength(2);
    const secondFlame = explosions[1].getObjectByName('explosion-flame');
    if (!(secondFlame instanceof THREE.Mesh) || !(secondFlame.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected second explosion flame');
    }
    expect(firstFlame.material.opacity).toBeLessThan(secondFlame.material.opacity);
    const firstDispose = vi.spyOn(firstFlame.material, 'dispose');
    const secondDispose = vi.spyOn(secondFlame.material, 'dispose');
    effects.reset();
    expect(effects.group.children.some((child) => child.name === 'explosion')).toBe(false);
    expect(firstDispose).toHaveBeenCalledOnce();
    expect(secondDispose).toHaveBeenCalledOnce();
    effects.dispose();
  });
});

describe('simplified effects', () => {
  it('omits particles but preserves projectiles, lightning, and event consumption', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.........O', '...........'] }), 1000);
    world.placeTower('cannon', 6, 1);
    world.spawnEnemy('basic', { x: 9, y: 0 });
    world.towerAt(6, 1)!.aim = Math.atan2(3, -1);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), false);
    updateCombat(world, 0.01);
    world.events.push({ type: 'hit', x: 1, y: 0, color: 0xffa84d, big: true });
    world.events.push({ type: 'chain', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 0xffffff });
    world.events.push({ type: 'missileTrail', id: 1, from: { x: 0, y: 0 }, to: { x: 1, y: 0 } });
    effects.update(world, 0.01, new THREE.PerspectiveCamera());

    expect(world.events).toHaveLength(0);
    expect(effects.group.children.some((child) => child instanceof THREE.InstancedMesh)).toBe(false);
    expect(effects.group.children.some((child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.LatheGeometry)).toBe(true);
    expect(effects.group.children.filter((child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry)).toHaveLength(5);
    effects.reset();
    expect(effects.group.children).toHaveLength(0);
    effects.dispose();
  });

  it('retains laser beams without particle effects', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.........O', '...........'] }), 1000);
    world.placeTower('laser', 5, 1);
    world.spawnEnemy('basic', { x: 7, y: 0 });
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3(), false);
    updateCombat(world, 0.01);
    effects.update(world, 0.01, new THREE.PerspectiveCamera());

    expect(effects.group.children.some((child) => child instanceof THREE.InstancedMesh)).toBe(false);
    expect(effects.group.children.some((child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry)).toBe(true);
    world.enemies = [];
    effects.update(world, 0.01, new THREE.PerspectiveCamera());
    expect(effects.group.children).toHaveLength(0);
    effects.dispose();
  });
});

describe('cannon projectiles', () => {
  it('clears lingering effects on reset', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.O'] }), 1000);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera();
    world.events.push({ type: 'hit', x: 1, y: 0, color: 0xffa84d, big: false });
    world.events.push({ type: 'chain', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 0xffffff });
    effects.update(world, 0, camera);
    expect(effects.group.children.length).toBeGreaterThan(2);
    const sparks = effects.group.children.find(
      (child) => child instanceof THREE.InstancedMesh
        && child.material instanceof THREE.MeshBasicMaterial
        && child.material.blending === THREE.AdditiveBlending,
    );
    if (!(sparks instanceof THREE.InstancedMesh)) throw new Error('Expected spark particles');
    const matrix = new THREE.Matrix4();
    sparks.getMatrixAt(0, matrix);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).x).toBeGreaterThan(0);
    effects.reset();
    effects.update(world, 0, camera);
    expect(effects.group.children).toHaveLength(2);
    sparks.getMatrixAt(0, matrix);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).x).toBe(0);
    effects.dispose();
  });

  it('renders blocked-tile impact bursts above the tile', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S#O', '...'] }), 1000);
    const heights: number[] = [];
    const effects = new EffectsRenderer((x, y, h) => {
      heights.push(h);
      return new THREE.Vector3(x, h, y);
    }, () => new THREE.Vector3());
    world.events.push({ type: 'hit', x: 0.5, y: 0, color: 0xffa84d, big: true, blocked: true });
    effects.update(world, 0, new THREE.PerspectiveCamera());
    expect(heights).toContain(1);
    const sparks = effects.group.children.find(
      (child) => child instanceof THREE.InstancedMesh
        && child.material instanceof THREE.MeshBasicMaterial
        && child.material.blending === THREE.AdditiveBlending,
    );
    if (!(sparks instanceof THREE.InstancedMesh)) throw new Error('Expected spark particles');
    const matrix = new THREE.Matrix4();
    sparks.getMatrixAt(0, matrix);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).x).toBeGreaterThan(0);
    effects.dispose();
  });

  it('keeps the firing direction when the target moves', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.........O', '...........'] }), 1000);
    world.placeTower('cannon', 6, 1);
    world.spawnEnemy('basic', { x: 9, y: 0 });
    world.towerAt(6, 1)!.aim = Math.atan2(3, -1);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera();

    updateCombat(world, 0.01);
    effects.update(world, 0.01, camera);
    const shell = effects.group.children.find(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.LatheGeometry,
    );
    if (!shell) throw new Error('Expected a visible cannon shell');
    if (!(shell instanceof THREE.Mesh) || Array.isArray(shell.material)) throw new Error('Expected a shell mesh');
    expect(shell.material.depthTest).toBe(false);
    expect(shell.material.depthWrite).toBe(false);
    expect(shell.material.transparent).toBe(true);
    expect(shell.renderOrder).toBeGreaterThan(21);
    const projectile = world.projectiles[0];
    const forward = () => new THREE.Vector3(0, 1, 0).applyQuaternion(shell.quaternion);
    const expected = new THREE.Vector3(projectile.dx, 0, projectile.dy).normalize();
    expect(forward().distanceTo(expected)).toBeLessThan(0.00001);

    world.enemies[0].y = 2;
    effects.update(world, 0.01, camera);
    expect(forward().distanceTo(expected)).toBeLessThan(0.00001);

    updateCombat(world, 1);
    effects.update(world, 0.01, camera);
    expect(effects.group.children).not.toContain(shell);
    expect(world.enemies[0].health).toBe(world.enemies[0].maxHealth);
    effects.dispose();
  });
});

describe('missile smoke', () => {
  it('keeps its firing direction and removes a missed missile at the grid edge', () => {
    const world = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.........O', '...........'] }), 1000);
    world.placeTower('missile', 5, 1);
    world.spawnEnemy('basic', { x: 9, y: 0 });
    world.towerAt(5, 1)!.aim = Math.atan2(4, -1);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera();

    updateCombat(world, 0.01);
    effects.update(world, 0.01, camera);
    const missile = effects.group.getObjectByName('missile');
    if (!missile) throw new Error('Expected a visible missile');
    const nose = missile.children.find((child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.ConeGeometry);
    expect(nose?.position.y).toBeGreaterThan(0);
    for (const part of missile.children) {
      if (!(part instanceof THREE.Mesh) || Array.isArray(part.material)) throw new Error('Expected a missile mesh');
      expect(part.material.depthTest).toBe(false);
      expect(part.material.depthWrite).toBe(false);
      expect(part.material.transparent).toBe(true);
      expect(part.renderOrder).toBeGreaterThan(21);
    }
    const projectile = world.projectiles[0];
    const expected = new THREE.Vector3(projectile.dx, 0, projectile.dy).normalize();
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(missile.quaternion).distanceTo(expected)).toBeLessThan(0.00001);

    world.enemies[0].y = 2;
    effects.update(world, 0.01, camera);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(missile.quaternion).distanceTo(expected)).toBeLessThan(0.00001);

    world.enemies = [];
    updateCombat(world, 0.8);
    effects.update(world, 0.01, camera);
    expect(effects.group.getObjectByName('missile')).toBeUndefined();
    effects.dispose();
  });

  it('follows simulation travel and includes a missile that impacts between frames', () => {
    const w = new World(Grid.fromMap({ id: 't', name: 't', rows: ['S.........O', '...........'] }), 1000);
    w.placeTower('missile', 5, 1);
    w.spawnEnemy('basic', { x: 9, y: 0 });
    w.towerAt(5, 1)!.aim = Math.atan2(4, -1);
    const effects = new EffectsRenderer((x, y, h) => new THREE.Vector3(x, h, y), () => new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera();
    camera.rotation.set(-0.5, 0.3, 0);
    const particles = effects.group.children.find(
      (child) => child instanceof THREE.InstancedMesh
        && child.material instanceof THREE.MeshBasicMaterial
        && child.material.blending === THREE.NormalBlending,
    ) as THREE.InstancedMesh;
    expect(particles).toBeInstanceOf(THREE.InstancedMesh);
    if (Array.isArray(particles.material) || !(particles.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected a smoke material');
    }
    expect(particles.material.transparent).toBe(true);
    expect(particles.material.depthWrite).toBe(false);
    const texture = particles.material.map;
    if (!(texture instanceof THREE.DataTexture) || !(texture.image.data instanceof Uint8Array)) {
      throw new Error('Expected a smoke texture');
    }
    const pixels = texture.image.data;
    expect(pixels[3]).toBe(0);
    expect(pixels[(32 * 64 + 32) * 4 + 3]).toBeGreaterThan(0);
    const matrix = new THREE.Matrix4();
    const visibleSmoke = () => {
      let count = 0;
      for (let i = 0; i < particles!.count; i++) {
        particles!.getMatrixAt(i, matrix);
        if (new THREE.Vector3().setFromMatrixScale(matrix).x > 0) count++;
      }
      return count;
    };

    updateCombat(w, 0.2);
    effects.update(w, 0.01, camera);
    const first = visibleSmoke();
    expect(first).toBeGreaterThan(1);
    const sparks = effects.group.children.find(
      (child) => child instanceof THREE.InstancedMesh
        && child.material instanceof THREE.MeshBasicMaterial
        && child.material.blending === THREE.AdditiveBlending,
    );
    if (!(sparks instanceof THREE.InstancedMesh) || !(sparks.material instanceof THREE.MeshBasicMaterial)) {
      throw new Error('Expected soft spark particles');
    }
    expect(sparks.material.transparent).toBe(true);
    expect(sparks.material.depthWrite).toBe(false);
    expect(sparks.material.map).toBe(texture);
    sparks.getMatrixAt(0, matrix);
    const sparkScale = new THREE.Vector3();
    const sparkRotation = new THREE.Quaternion();
    matrix.decompose(new THREE.Vector3(), sparkRotation, sparkScale);
    expect(sparkScale.x).toBeGreaterThan(0);
    expect(Math.abs(sparkRotation.dot(camera.quaternion))).toBeCloseTo(1);
    for (let i = 0; i < particles.count; i++) {
      particles.getMatrixAt(i, matrix);
      if (new THREE.Vector3().setFromMatrixScale(matrix).x === 0) continue;
      const rotation = new THREE.Quaternion();
      matrix.decompose(new THREE.Vector3(), rotation, new THREE.Vector3());
      expect(Math.abs(rotation.dot(camera.quaternion))).toBeCloseTo(1);
      break;
    }
    effects.update(w, 0.01, camera);
    expect(visibleSmoke()).toBe(first);
    updateCombat(w, 0.5);
    expect(w.projectiles).toHaveLength(0);
    effects.update(w, 0.01, camera);
    expect(visibleSmoke()).toBeGreaterThan(first);
  });
});
