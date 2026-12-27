import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GameRenderer } from '../src/render/gameRenderer';
import { createRenderer } from '../src/render/renderer';
import { Grid } from '../src/sim/grid';
import { World } from '../src/sim/world';

vi.mock('../src/render/renderer', () => ({ createRenderer: vi.fn() }));

describe('game renderer lifecycle', () => {
  it.each([
    [{ isWebGPUBackend: true }, 'WebGPU'],
    [{ isWebGLBackend: true }, 'WebGL 2'],
  ])('reports the active backend as %s', (backend, name) => {
    const game = Object.create(GameRenderer.prototype) as GameRenderer;
    Reflect.set(game, 'renderer', { backend });
    expect(game.backendName).toBe(name);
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
