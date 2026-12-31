import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GameRenderer } from '../src/render/gameRenderer';
import { CameraController } from '../src/render/cameraController';
import { EffectsRenderer } from '../src/render/effects';
import { Battlefield } from '../src/render/battlefield';
import { createRenderer } from '../src/render/renderer';
import { Grid } from '../src/sim/grid';
import { updateCombat } from '../src/sim/combat';
import { World } from '../src/sim/world';

vi.mock('../src/render/renderer', () => ({ createRenderer: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('game renderer lifecycle', () => {
  it.each([
    [{ isWebGPUBackend: true }, 2, true],
    [{ isWebGLBackend: true }, 1, false],
  ])('uses the right camera and effects profile for %s', async (backend, pixelRatio, movable) => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { devicePixelRatio: 2 }));
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    const renderer = Object.create(THREE.WebGPURenderer.prototype) as THREE.WebGPURenderer;
    Object.defineProperty(renderer, 'backend', { value: backend });
    renderer.setPixelRatio = vi.fn();
    renderer.setSize = vi.fn();
    renderer.setAnimationLoop = vi.fn();
    renderer.dispose = vi.fn().mockResolvedValue(undefined);
    vi.mocked(createRenderer).mockResolvedValueOnce(renderer);
    const canvas = Object.assign(new EventTarget(), { style: {}, clientWidth: 800, clientHeight: 600 }) as HTMLCanvasElement;
    const world = new World(Grid.fromMap({ id: 'test', name: 'test', rows: ['S.O'] }), 0);
    const game = new GameRenderer(canvas, world, {
      onHover: vi.fn(), onTap: vi.fn(), onFps: vi.fn(), onFrame: vi.fn(),
    });

    await game.start();
    const controls: unknown = Reflect.get(game, 'controls');
    const effects: unknown = Reflect.get(game, 'effects');
    const scene: unknown = Reflect.get(game, 'scene');
    if (!(controls instanceof CameraController) || !(effects instanceof EffectsRenderer) || !(scene instanceof THREE.Scene)) throw new Error('Expected game renderers');
    const yaw = controls.yaw;
    game.rotate(Math.PI / 4);
    controls.update(0.35);

    expect(renderer.setPixelRatio).toHaveBeenCalledWith(pixelRatio);
    expect(controls.yaw !== yaw).toBe(movable);
    expect(scene.fog instanceof THREE.Fog).toBe(movable);
    expect(effects.group.children.filter((child) => child instanceof THREE.InstancedMesh)).toHaveLength(movable ? 2 : 0);
    game.dispose();
  });

  it.each([
    [{ isWebGPUBackend: true }, 'WebGPU'],
    [{ isWebGLBackend: true }, 'WebGL 2'],
  ])('reports the active backend as %s', (backend, name) => {
    const game = Object.create(GameRenderer.prototype) as GameRenderer;
    Reflect.set(game, 'renderer', { backend });
    expect(game.backendName).toBe(name);
  });

  it('animates a real catapult shot even when the tower is first synchronized in that frame', async () => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { devicePixelRatio: 1 }));
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    });
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const renderer = Object.create(THREE.WebGPURenderer.prototype) as THREE.WebGPURenderer;
    Object.defineProperty(renderer, 'backend', { value: { isWebGPUBackend: true } });
    renderer.setPixelRatio = vi.fn();
    renderer.setSize = vi.fn();
    renderer.setAnimationLoop = vi.fn();
    renderer.render = vi.fn();
    renderer.dispose = vi.fn().mockResolvedValue(undefined);
    vi.mocked(createRenderer).mockResolvedValueOnce(renderer);
    const canvas = Object.assign(new EventTarget(), { style: {}, clientWidth: 800, clientHeight: 600 }) as HTMLCanvasElement;
    const world = new World(Grid.fromMap({ id: 'test', name: 'test', rows: ['S......O', '........'] }), 1000);
    expect(world.placeTower('catapult', 1, 1).ok).toBe(true);
    world.spawnEnemy('basic', { x: 5, y: 1 });
    world.towerAt(1, 1)!.aim = Math.PI / 2;
    const game = new GameRenderer(canvas, world, {
      onHover: vi.fn(), onTap: vi.fn(), onFps: vi.fn(), onFrame: vi.fn(),
    });
    await game.start();
    updateCombat(world, 0);
    const tick = vi.mocked(renderer.setAnimationLoop).mock.calls[0][0];
    if (!tick) throw new Error('Expected render loop');
    now.mockReturnValue(1016);
    tick(0, undefined);
    const field: unknown = Reflect.get(game, 'field');
    if (!(field instanceof Battlefield)) throw new Error('Expected battlefield');
    const launcher = field.group.getObjectByName('catapult-launcher');
    if (!launcher) throw new Error('Expected catapult launcher');
    expect(launcher.getObjectByName('catapult-payload')?.visible).toBe(false);
    expect(world.events).toHaveLength(0);
    now.mockReturnValue(1106);
    tick(0, undefined);
    expect(launcher.rotation.x).toBeGreaterThan(0.9);
    for (const time of [1206, 1306, 1406]) {
      now.mockReturnValue(time);
      tick(0, undefined);
    }
    expect(launcher.rotation.x).toBeCloseTo(0);
    expect(launcher.getObjectByName('catapult-payload')?.visible).toBe(true);
    game.dispose();
  });

  it('disposes a renderer that finishes initializing after its level was left', async () => {
    let resolveRenderer!: (renderer: THREE.WebGPURenderer) => void;
    vi.mocked(createRenderer).mockReturnValueOnce(new Promise((resolve) => { resolveRenderer = resolve; }));
    const renderer = Object.create(THREE.WebGPURenderer.prototype) as THREE.WebGPURenderer;
    renderer.dispose = vi.fn();
    const canvas = new EventTarget() as HTMLCanvasElement;
    const world = new World(Grid.fromMap({ id: 'test', name: 'test', rows: ['S.O'] }), 0);
    const game = new GameRenderer(canvas, world, {
      onHover: vi.fn(),
      onTap: vi.fn(),
      onFps: vi.fn(),
      onFrame: vi.fn(),
    });

    const starting = game.start();
    game.dispose();
    resolveRenderer(renderer);
    await starting;
    expect(renderer.dispose).toHaveBeenCalledOnce();
    game.dispose();
    expect(renderer.dispose).toHaveBeenCalledOnce();
  });
});
