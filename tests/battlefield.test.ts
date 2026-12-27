import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Battlefield } from '../src/render/battlefield';
import { Grid } from '../src/sim/grid';
import { World } from '../src/sim/world';
import { updateCombat } from '../src/sim/combat';

describe('tower placement preview', () => {
  it('depth-tests selection and hover markers against towers', () => {
    const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S...O', '.....'] });
    const field = new Battlefield(grid);
    field.setSelected({ x: 2, y: 1 });
    field.setHover({ x: 2, y: 1 });

    const cursors = field.group.children.filter(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.ShapeGeometry,
    );
    expect(cursors).toHaveLength(2);
    for (const cursor of cursors) {
      if (!(cursor instanceof THREE.Mesh) || !(cursor.material instanceof THREE.MeshBasicMaterial)) throw new Error('Expected tile cursor');
      expect(cursor.visible).toBe(true);
      expect(cursor.position).toEqual(field.tileToWorld(2, 1, 0.22));
      expect(cursor.material.depthTest).toBe(true);
    }
  });

  it('reuses the preview when moving and rebuilds it when validity changes', () => {
    const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S..O', '....'] });
    const field = new Battlefield(grid);
    field.showGhost({ x: 1, y: 1 }, 'missile', true);
    const ghost = field.group.children.find(
      (child) => child instanceof THREE.Group && child.children.some((mesh) => mesh.userData.head),
    );
    if (!(ghost instanceof THREE.Group)) throw new Error('Expected a tower preview');
    const first = ghost.children[0];
    const part = first.children.find((child) => child instanceof THREE.Mesh);
    if (!(part instanceof THREE.Mesh)) throw new Error('Expected a tower preview mesh');
    const dispose = vi.spyOn(part.geometry, 'dispose');

    field.showGhost({ x: 2, y: 1 }, 'missile', true);
    expect(ghost.children[0]).toBe(first);
    expect(ghost.position).toEqual(field.tileToWorld(2, 1, 0.2));

    field.showGhost({ x: 2, y: 1 }, 'missile', false);
    expect(ghost.children[0]).not.toBe(first);
    expect(dispose).toHaveBeenCalledOnce();
    field.showGhost(null, null, false);
    expect(ghost.visible).toBe(false);
  });

  describe('tower construction indicator', () => {
    it.each([
      [8, 12, 10],
      [-9, 7, 5],
      [3, 20, -8],
    ])('centers the upgrade bar on the tower from camera position (%i, %i, %i)', (x, y, z) => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S...O', '.....'] });
      const world = new World(grid, 1000);
      world.placeTower('cannon', 3, 1);
      expect(world.upgradeTower(3, 1, 'siege').ok).toBe(true);
      const tower = world.towerAt(3, 1)!;
      const field = new Battlefield(grid);
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
      camera.position.set(x, y, z);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();

      field.syncTowers([tower]);
      field.syncConstruction([tower], camera, 0);
      field.group.updateMatrixWorld(true);
      const bar = field.group.getObjectByName('construction-bar')!;
      const barOnScreen = bar.getWorldPosition(new THREE.Vector3()).project(camera);
      const towerOnScreen = field.tileToWorld(tower.x, tower.y).project(camera);
      expect(barOnScreen.x).toBeCloseTo(towerOnScreen.x, 6);
      expect(barOnScreen.y).toBeGreaterThan(towerOnScreen.y);
    });

    it.each([
      { id: 'cannon', branch: 'siege' },
      { id: 'laser', branch: 'lance' },
      { id: 'tesla', branch: 'storm' },
      { id: 'missile', branch: 'warhead' },
    ])('shows progress and pulses while a $id tower upgrades', ({ id, branch }) => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S...O', '.....'] });
      const world = new World(grid, 1000);
      world.spawning = false;
      expect(world.placeTower(id, 2, 1).ok).toBe(true);
      const tower = world.towerAt(2, 1)!;
      const field = new Battlefield(grid);
      const camera = new THREE.PerspectiveCamera();
      camera.rotation.set(-1, 0.3, 0);

      field.syncTowers([tower]);
      field.syncConstruction([tower], camera, 0);
      let bar = field.group.getObjectByName('construction-bar')!;
      expect(bar.visible).toBe(false);

      expect(world.upgradeTower(2, 1, branch).ok).toBe(true);
      field.syncTowers([tower]);
      field.syncConstruction([tower], camera, 0);
      bar = field.group.getObjectByName('construction-bar')!;
      const fill = bar.getObjectByName('construction-progress')!;
      expect(bar.visible).toBe(true);
      expect(fill.visible).toBe(false);
      expect(bar.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0);

      const core = bar.parent!.children.find((child) =>
        child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry && child.position.y === 0.4,
      );
      if (!(core instanceof THREE.Mesh) || !(core.material instanceof THREE.MeshStandardMaterial)) throw new Error('Expected tower core');
      const initialIntensity = core.material.emissiveIntensity;
      const initialColor = core.material.color.clone();
      world.update(tower.constructionTotal / 2);
      field.syncConstruction([tower], camera, 0.5);
      expect(fill.visible).toBe(true);
      expect(fill.scale.x).toBeCloseTo(0.5);
      expect(core.material.emissiveIntensity).toBeGreaterThan(initialIntensity);
      expect(core.material.color.equals(initialColor)).toBe(false);

      world.update(tower.constructionRemaining);
      field.syncConstruction([tower], camera, 1);
      expect(bar.visible).toBe(false);
      expect(core.material.emissiveIntensity).toBe(0.3);

      expect(world.upgradeTower(2, 1, branch).ok).toBe(true);
      field.syncTowers([tower]);
      field.syncConstruction([tower], camera, 1);
      bar = field.group.getObjectByName('construction-bar')!;
      expect(bar.visible).toBe(true);
      expect(bar.getObjectByName('construction-progress')!.visible).toBe(false);
    });
  });

  describe('projectile tower aiming', () => {
    it('renders the same gun angle used by the simulation', () => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S...O', '.....', '.....'] });
      const world = new World(grid, 1000);
      world.placeTower('cannon', 2, 1);
      world.spawnEnemy('basic', { x: 2, y: 0 });
      const tower = world.towerAt(2, 1)!;
      const field = new Battlefield(grid);
      field.syncTowers([tower]);
      updateCombat(world, 0.1);
      field.aimTowers([tower], 0.1);
      let head: THREE.Object3D | undefined;
      field.group.traverse((object) => {
        if (object.userData.head instanceof THREE.Object3D) head = object.userData.head;
      });
      if (!head) throw new Error('Expected a tower head');
      expect(head.rotation.y).toBeCloseTo(tower.aim);
      expect(world.projectiles).toHaveLength(0);
    });
  });
});
