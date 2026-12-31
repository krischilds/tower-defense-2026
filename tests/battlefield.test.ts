import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Battlefield } from '../src/render/battlefield';
import { Grid } from '../src/sim/grid';
import { World } from '../src/sim/world';
import { updateCombat } from '../src/sim/combat';
import { MAPS } from '../src/data/maps';

describe('tall blocked tiles', () => {
  it('uses a distinct color for normal and tall blocked tiles', () => {
    const grid = Grid.fromMap({ id: 't', name: 't', rows: ['..#T'] });
    const field = new Battlefield(grid);
    const tiles = field.group.children.find((child) => child instanceof THREE.InstancedMesh);
    if (!(tiles instanceof THREE.InstancedMesh)) throw new Error('Expected tile mesh');
    const colors = grid.all().map((_, index) => {
      const color = new THREE.Color();
      tiles.getColorAt(index, color);
      return color;
    });
    expect(colors[2].equals(colors[3])).toBe(true);
    expect(colors[2].r).toBeGreaterThan(colors[2].b);
    expect(colors[0].b).toBeGreaterThan(colors[0].r);
    expect(colors[1].b).toBeGreaterThan(colors[1].r);
    field.dispose();
  });

  it('keeps ordinary blocked tiles and positions markers at each block height', () => {
    const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S#TO'] });
    const field = new Battlefield(grid);
    const tiles = field.group.children.find((child) => child instanceof THREE.InstancedMesh);
    if (!(tiles instanceof THREE.InstancedMesh)) throw new Error('Expected tile mesh');
    const matrix = new THREE.Matrix4();
    tiles.getMatrixAt(1, matrix);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).y).toBeCloseTo(0.9);
    tiles.getMatrixAt(2, matrix);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).y).toBeCloseTo(4);
    const crystals = field.group.children.filter(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.ConeGeometry,
    );
    expect(crystals.map((crystal) => crystal.position.y)).toEqual([1.15, 4.25]);
    field.setHover({ x: 2, y: 0 });
    const cursor = field.group.children.find(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.ShapeGeometry && child.visible,
    );
    expect(cursor?.position.y).toBeCloseTo(4.02);
    expect(new World(grid, 1000).checkPlacement(2, 0)).toBe('not-buildable');
    field.dispose();
  });

  it('hides a tile from one angle and reveals it when the camera rotates', () => {
    const grid = Grid.fromMap({ id: 't', name: 't', rows: ['...', '.T.', '...'] });
    const field = new Battlefield(grid);
    field.group.updateMatrixWorld(true);
    const tiles = field.group.children.find((child) => child instanceof THREE.InstancedMesh);
    if (!(tiles instanceof THREE.InstancedMesh)) throw new Error('Expected tile mesh');
    const target = field.tileToWorld(1, 0, 0.2);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    const raycaster = new THREE.Raycaster();
    const pointFrom = (position: THREE.Vector3) => {
      camera.position.copy(position);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      raycaster.set(position, target.clone().sub(position).normalize());
      const projected = target.clone().project(camera);
      return {
        hits: raycaster.intersectObject(tiles).filter((hit) => hit.distance < position.distanceTo(target) - 0.001),
        picked: field.pick(new THREE.Vector2(projected.x, projected.y), camera),
      };
    };

    const hidden = pointFrom(new THREE.Vector3(0, 5, 8));
    expect(hidden.hits[0]?.instanceId).toBe(4);
    expect(hidden.picked).toEqual({ x: 1, y: 1 });
    const visible = pointFrom(new THREE.Vector3(8, 5, 0));
    expect(visible.hits).toHaveLength(0);
    expect(visible.picked).toEqual({ x: 1, y: 0 });
    field.dispose();
  });

  it('hides a first-level tile at the default camera angle that a rotated view reveals', () => {
    const grid = Grid.fromMap(MAPS[0]);
    const field = new Battlefield(grid);
    field.group.updateMatrixWorld(true);
    const tiles = field.group.children.find((child) => child instanceof THREE.InstancedMesh);
    if (!(tiles instanceof THREE.InstancedMesh)) throw new Error('Expected tile mesh');
    const raycaster = new THREE.Raycaster();
    const pitch = THREE.MathUtils.degToRad(79.54);
    const yaw = THREE.MathUtils.degToRad(0.28);
    const cameraAt = (angle: number) => new THREE.Vector3(
      Math.sin(angle) * Math.cos(pitch) * 25.56,
      Math.sin(pitch) * 25.56,
      Math.cos(angle) * Math.cos(pitch) * 25.56,
    );
    const isHidden = (tile: { x: number; y: number }, camera: THREE.Vector3) => {
      const target = field.tileToWorld(tile.x, tile.y, 0.2);
      raycaster.set(camera, target.clone().sub(camera).normalize());
      return raycaster.intersectObject(tiles).some((hit) =>
        hit.distance < camera.distanceTo(target) - 0.001 &&
        hit.instanceId !== undefined && grid.all()[hit.instanceId].tall,
      );
    };
    const defaultCamera = cameraAt(yaw);
    const rotatedCamera = cameraAt(yaw + Math.PI / 2);
    expect(grid.find('buildable').some((tile) =>
      isHidden(tile, defaultCamera) && !isHidden(tile, rotatedCamera),
    )).toBe(true);
    field.dispose();
  });
});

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
    it('turns the catapult model toward its target before the bomb launches', () => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S.....O', '.......'] });
      const world = new World(grid, 1000);
      expect(world.placeTower('catapult', 2, 1).ok).toBe(true);
      world.spawnEnemy('basic', { x: 5, y: 1 });
      const tower = world.towerAt(2, 1)!;
      const field = new Battlefield(grid);
      field.syncTowers([tower]);
      const head = field.group.getObjectByName('catapult-launcher')?.parent;
      if (!head) throw new Error('Expected catapult head');

      updateCombat(world, 0.1);
      field.aimTowers([tower], 0.1);
      expect(head.rotation.y).toBeCloseTo(tower.aim);
      expect(head.rotation.y).toBeGreaterThan(0);
      expect(world.projectiles).toHaveLength(0);
      expect(world.events.some((event) => event.type === 'shot')).toBe(false);

      updateCombat(world, 0.1);
      field.aimTowers([tower], 0.1);
      expect(head.rotation.y).toBeCloseTo(Math.PI / 2);
      expect(world.projectiles[0]).toMatchObject({ kind: 'bomb', dx: 1, dy: 0 });
      expect(world.events.find((event) => event.type === 'shot')).toMatchObject({ towerId: tower.id });
      field.dispose();
    });

    it('shows the catapult frame, arm and payload in its preview and turns them together when placed', () => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S...O', '.....'] });
      const world = new World(grid, 1000);
      const field = new Battlefield(grid);
      field.showGhost({ x: 2, y: 1 }, 'catapult', true);
      const previewFrame = field.group.getObjectByName('catapult-frame');
      const previewArm = field.group.getObjectByName('catapult-arm');
      const previewPayload = field.group.getObjectByName('catapult-payload');
      expect(previewFrame?.parent).toBe(previewArm?.parent?.parent);
      expect(previewArm?.parent).toBe(previewPayload?.parent);
      if (!(previewPayload instanceof THREE.Mesh) || !(previewPayload.material instanceof THREE.MeshStandardMaterial)) {
        throw new Error('Expected catapult preview payload');
      }
      expect(previewPayload.material.transparent).toBe(true);

      expect(world.placeTower('catapult', 2, 1).ok).toBe(true);
      const tower = world.towerAt(2, 1)!;
      field.showGhost(null, null, false);
      field.syncTowers([tower]);
      tower.aim = Math.PI / 2;
      field.aimTowers([tower], 0);
      const frame = field.group.getObjectByName('catapult-frame');
      const arm = field.group.getObjectByName('catapult-arm');
      expect(frame?.parent).toBe(arm?.parent?.parent);
      expect(frame?.parent?.rotation.y).toBeCloseTo(tower.aim);
      field.dispose();
    });

    it('swings only the firing catapult, reloads it and survives tower resynchronization', () => {
      const grid = Grid.fromMap({ id: 't', name: 't', rows: ['S....O', '......'] });
      const world = new World(grid, 1000);
      expect(world.placeTower('catapult', 1, 1).ok).toBe(true);
      expect(world.placeTower('catapult', 4, 1).ok).toBe(true);
      const [first, second] = world.allTowers();
      const field = new Battlefield(grid);
      field.syncTowers(world.allTowers());
      first.aim = Math.PI / 2;
      field.aimTowers([first, second], 0);
      const launchers = () => {
        const found: THREE.Object3D[] = [];
        field.group.traverse((object) => { if (object.name === 'catapult-launcher') found.push(object); });
        return found;
      };
      let [firing, idle] = launchers();
      const payload = firing.getObjectByName('catapult-payload');
      if (!payload) throw new Error('Expected catapult payload');
      field.group.updateMatrixWorld(true);
      const before = payload.getWorldPosition(new THREE.Vector3());
      field.launchCatapult(first.id, 10);
      field.update(10.09);
      [firing, idle] = launchers();
      field.group.updateMatrixWorld(true);
      const after = payload.getWorldPosition(new THREE.Vector3());
      const forward = new THREE.Vector3(Math.sin(first.aim), 0, Math.cos(first.aim));
      expect(after.clone().sub(before).dot(forward)).toBeGreaterThan(0);
      expect(after.y).toBeGreaterThan(before.y);
      expect(firing.rotation.x).toBeGreaterThan(0.9);
      expect(firing.getObjectByName('catapult-payload')?.visible).toBe(false);
      expect(idle.rotation.x).toBe(0);
      expect(idle.getObjectByName('catapult-payload')?.visible).toBe(true);

      field.syncTowers([first, second]);
      field.update(10.18);
      [firing, idle] = launchers();
      expect(firing.rotation.x).toBeGreaterThan(0);
      expect(idle.rotation.x).toBe(0);
      field.update(10.5);
      expect(firing.rotation.x).toBeCloseTo(0);
      expect(firing.getObjectByName('catapult-payload')?.visible).toBe(true);

      field.launchCatapult(first.id, 11);
      field.update(11.09);
      field.resetLaunchAnimations();
      expect(firing.rotation.x).toBe(0);
      expect(firing.getObjectByName('catapult-payload')?.visible).toBe(true);
      field.dispose();
    });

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
