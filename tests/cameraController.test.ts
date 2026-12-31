import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CameraController } from '../src/render/cameraController';
import { Battlefield } from '../src/render/battlefield';
import { MAPS } from '../src/data/maps';
import { Grid } from '../src/sim/grid';

afterEach(() => vi.unstubAllGlobals());

describe('CameraController top-down view', () => {
  it('locks camera inputs while allowing taps but not drags or multi-touch taps', () => {
    const windowTarget = new EventTarget();
    vi.stubGlobal('window', windowTarget);
    const element = Object.assign(new EventTarget(), {
      style: {}, clientHeight: 600, setPointerCapture: (_pointerId: number) => {}, hasPointerCapture: (_pointerId: number) => false,
    }) as HTMLElement;
    const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element, true);
    const tap = vi.fn();
    controls.onTap = tap;
    const initial = { yaw: controls.yaw, pitch: controls.pitch, distance: controls.distance, target: controls.target.clone() };
    const pointer = (type: string, pointerId: number, x: number, y: number) => {
      element.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: x, clientY: y, button: 0, pointerType: 'touch' }));
    };

    controls.rotate(1, 1);
    controls.smoothRotate(1);
    controls.topDownView();
    controls.zoom(0.5);
    controls.pan(80, 40);
    windowTarget.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    windowTarget.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyQ' }));
    element.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 100 }));
    pointer('pointerdown', 1, 10, 10);
    pointer('pointerup', 1, 10, 10);
    pointer('pointerdown', 2, 10, 10);
    pointer('pointermove', 2, 30, 30);
    pointer('pointerup', 2, 30, 30);
    pointer('pointerdown', 3, 10, 10);
    pointer('pointerdown', 4, 20, 20);
    pointer('pointermove', 4, 50, 50);
    pointer('pointerup', 4, 50, 50);
    pointer('pointerup', 3, 10, 10);
    controls.update(1);

    expect(tap).toHaveBeenCalledOnce();
    expect(tap).toHaveBeenCalledWith(10, 10);
    expect(controls.yaw).toBe(initial.yaw);
    expect(controls.pitch).toBe(initial.pitch);
    expect(controls.distance).toBe(initial.distance);
    expect(controls.target.equals(initial.target)).toBe(true);
    controls.dispose();
  });

  it.each([0.1, 0.3, 1, 2.5])('fits and picks every battlefield tile at aspect ratio %s', (aspect) => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const camera = new THREE.PerspectiveCamera(aspect < 1 ? 55 : 40, aspect, 0.1, 200);
    const controls = new CameraController(camera, element, true);
    const grid = Grid.fromMap({ ...MAPS[0], rows: MAPS[0].rows.map((row) => row.replace(/T/g, '#')) });
    const field = new Battlefield(grid);
    controls.fitBoard(grid.width, grid.height);

    for (const x of [-grid.width / 2, grid.width / 2]) {
      for (const z of [-grid.height / 2, grid.height / 2]) {
        for (const y of [0.2, 2.5]) {
          const point = new THREE.Vector3(x, y, z).project(camera);
          expect(Math.abs(point.x)).toBeLessThanOrEqual(0.9);
          expect(Math.abs(point.y)).toBeLessThanOrEqual(0.9);
        }
      }
    }
    for (const tile of grid.all()) {
      const point = field.tileToWorld(tile.x, tile.y, 0.2).project(camera);
      expect(field.pick(new THREE.Vector2(point.x, point.y), camera)).toEqual({ x: tile.x, y: tile.y });
    }
    controls.dispose();
    field.dispose();
  });

  it('starts in the top-down view', () => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const controls = new CameraController(camera, element);
    expect(THREE.MathUtils.radToDeg(controls.yaw)).toBeCloseTo(0.28);
    expect(THREE.MathUtils.radToDeg(controls.pitch)).toBeCloseTo(79.54);
    expect(controls.distance).toBe(25.56);
    expect(camera.position.y).toBeCloseTo(25.14);
    controls.dispose();
  });

  describe('CameraController button rotation', () => {
    it.each([-1, 1])('smoothly rotates 45 degrees in direction %i without changing the view target', (direction) => {
      vi.stubGlobal('window', new EventTarget());
      const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
      const controls = new CameraController(camera, element);
      controls.pan(80, 40);
      controls.zoom(0.8);
      controls.update(0);
      const initial = { yaw: controls.yaw, pitch: controls.pitch, distance: controls.distance, target: controls.target.clone(), position: camera.position.clone() };

      controls.smoothRotate(direction * Math.PI / 4);
      expect(controls.yaw).toBe(initial.yaw);
      controls.update(0.175);
      expect(controls.yaw).toBeCloseTo(initial.yaw + direction * Math.PI / 8);
      expect(camera.position.distanceTo(initial.position)).toBeGreaterThan(0);
      controls.update(0.175);
      expect(controls.yaw).toBeCloseTo(initial.yaw + direction * Math.PI / 4);
      expect(controls.pitch).toBe(initial.pitch);
      expect(controls.distance).toBe(initial.distance);
      expect(controls.target.equals(initial.target)).toBe(true);
      controls.dispose();
    });

    it('accumulates repeated clicks and reverses smoothly', () => {
      vi.stubGlobal('window', new EventTarget());
      const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
      const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element);
      const initialYaw = controls.yaw;
      controls.smoothRotate(Math.PI / 4);
      controls.update(0.175);
      const halfway = controls.yaw;
      controls.smoothRotate(Math.PI / 4);
      expect(controls.yaw).toBe(halfway);
      controls.update(0.35);
      expect(controls.yaw).toBeCloseTo(initialYaw + Math.PI / 2);
      controls.smoothRotate(-Math.PI / 4);
      controls.update(0.35);
      expect(controls.yaw).toBeCloseTo(initialYaw + Math.PI / 4);
      controls.smoothRotate(Math.PI / 4);
      controls.update(0.175);
      const beforeReverse = controls.yaw;
      controls.smoothRotate(-Math.PI / 4);
      expect(controls.yaw).toBe(beforeReverse);
      controls.update(0.35);
      expect(controls.yaw).toBeCloseTo(initialYaw + Math.PI / 4);
      controls.dispose();
    });

    it.each(['rotate', 'zoom', 'pan'] as const)('interrupts button rotation when the user uses %s', (action) => {
      vi.stubGlobal('window', new EventTarget());
      const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
      const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element);
      controls.smoothRotate(Math.PI / 4);
      controls.update(0.175);
      if (action === 'rotate') controls.rotate(0.1);
      if (action === 'zoom') controls.zoom(0.9);
      if (action === 'pan') controls.pan(20, 10);
      const yaw = controls.yaw;
      controls.update(1);
      expect(controls.yaw).toBe(yaw);
      controls.dispose();
    });
  });

  it('restores the requested centered perspective and remains adjustable', () => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const controls = new CameraController(camera, element);
    controls.rotate(1, 0.2);
    controls.zoom(0.5);
    controls.pan(80, 40);

    controls.update(0);
    const initialPosition = camera.position.clone();
    controls.topDownView();
    expect(camera.position.distanceTo(initialPosition)).toBe(0);
    controls.update(0.4);
    expect(camera.position.distanceTo(initialPosition)).toBeGreaterThan(0);
    expect(controls.distance).not.toBe(25.56);
    controls.update(0.4);
    const position = camera.position.clone();
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
    expect(THREE.MathUtils.radToDeg(controls.yaw)).toBeCloseTo(0.28);
    expect(THREE.MathUtils.radToDeg(controls.pitch)).toBeCloseTo(79.54);
    expect(controls.distance).toBe(25.56);
    expect(position.x).toBeCloseTo(0.02, 2);
    expect(position.y).toBeCloseTo(25.14, 2);
    expect(position.z).toBeCloseTo(4.64, 2);
    expect(camera.isPerspectiveCamera).toBe(true);

    controls.rotate(Math.PI / 4, 0.1);
    controls.zoom(0.8);
    controls.pan(20, 10);
    controls.update(0);
    expect(camera.position.distanceTo(position)).toBeGreaterThan(0);
    controls.topDownView();
    controls.update(0.8);
    expect(camera.position.distanceTo(position)).toBeCloseTo(0);
    controls.dispose();
  });

  it('reports the updated camera position, target, angles, and zoom', () => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const camera = new THREE.PerspectiveCamera(40, 1.5, 0.1, 200);
    const controls = new CameraController(camera, element);
    controls.topDownView();
    controls.update(0.8);
    expect(controls.getDebugInfo()).toBe(
      'Position (x, y, z): 0.02, 25.14, 4.64\n' +
      'Target (x, y, z): 0.00, 0.00, 0.00\n' +
      'Yaw: 0.28°  Pitch: 79.54°\n' +
      'Distance: 25.56  FOV: 40.00°  Aspect: 1.50',
    );
    controls.rotate(Math.PI / 2);
    controls.zoom(0.5);
    controls.pan(20, 10);
    controls.update(0);
    const info = controls.getDebugInfo();
    expect(info).toContain('Yaw: 90.28°');
    expect(info).toContain('Distance: 12.78');
    expect(info).not.toContain('Target (x, y, z): 0.00, 0.00, 0.00');
    controls.dispose();
  });

  it('takes the shortest rotation and restarts from the current view', () => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const controls = new CameraController(camera, element);
    controls.rotate(THREE.MathUtils.degToRad(359) - controls.yaw);
    controls.update(0);
    controls.topDownView();
    controls.update(0.4);
    expect(THREE.MathUtils.radToDeg(controls.yaw)).toBeCloseTo(359.64);
    const halfway = camera.position.clone();
    controls.topDownView();
    expect(camera.position.distanceTo(halfway)).toBe(0);
    controls.update(0.8);
    expect(THREE.MathUtils.radToDeg(controls.yaw)).toBeCloseTo(0.28);
    controls.dispose();
  });

  it.each(['rotate', 'zoom', 'pan'] as const)('stops animating when the user uses %s', (action) => {
    vi.stubGlobal('window', new EventTarget());
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element);
    controls.topDownView();
    controls.update(0.2);
    if (action === 'rotate') controls.rotate(0.1);
    if (action === 'zoom') controls.zoom(0.9);
    if (action === 'pan') controls.pan(20, 10);
    const state = { yaw: controls.yaw, pitch: controls.pitch, distance: controls.distance, target: controls.target.clone() };
    controls.update(1);
    expect(controls.yaw).toBe(state.yaw);
    expect(controls.pitch).toBe(state.pitch);
    expect(controls.distance).toBe(state.distance);
    expect(controls.target.equals(state.target)).toBe(true);
    controls.dispose();
  });

  it('stops animating when the user pans with the keyboard', () => {
    const windowTarget = new EventTarget();
    vi.stubGlobal('window', windowTarget);
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element);
    controls.topDownView();
    controls.update(0.2);
    windowTarget.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    controls.update(0.1);
    windowTarget.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyW' }));
    const target = controls.target.clone();
    expect(target.toArray()).not.toEqual([0, 0, 0]);
    controls.update(1);
    expect(controls.target.equals(target)).toBe(true);
    controls.dispose();
  });

  it('does not move the camera when using a focused speed selector', () => {
    const windowTarget = new EventTarget();
    vi.stubGlobal('window', windowTarget);
    const element = Object.assign(new EventTarget(), { style: {}, clientHeight: 600 }) as HTMLElement;
    const controls = new CameraController(new THREE.PerspectiveCamera(40, 1, 0.1, 200), element);
    const event = Object.assign(new Event('keydown'), { code: 'ArrowDown' });
    Object.defineProperty(event, 'target', {
      value: { tagName: 'SELECT', closest: (selector: string) => selector.includes('select') ? {} : null },
    });

    windowTarget.dispatchEvent(event);
    controls.update(0.1);
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
    controls.dispose();
  });
});
