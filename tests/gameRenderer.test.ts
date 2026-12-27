import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GameRenderer } from '../src/render/gameRenderer';
import { createWebGPURenderer } from '../src/render/webgpu';
import { Grid } from '../src/sim/grid';
import { World } from '../src/sim/world';

vi.mock('../src/render/webgpu', () => ({ createWebGPURenderer: vi.fn() }));

describe('game renderer lifecycle', () => {
  it('disposes a renderer that finishes initializing after its level was left', async () => {
    let resolveRenderer!: (renderer: THREE.WebGPURenderer) => void;
    vi.mocked(createWebGPURenderer).mockReturnValueOnce(new Promise((resolve) => { resolveRenderer = resolve; }));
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
