import { createPinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAPS } from '../src/data/maps';
import GameView from '../src/ui/GameView.vue';

const mocks = vi.hoisted(() => ({
  backend: 'WebGPU',
  start: vi.fn(),
  dispose: vi.fn(),
  unmount: undefined as (() => void) | undefined,
}));

vi.mock('vue', async (importOriginal) => {
  const vue = await importOriginal<typeof import('vue')>();
  return {
    ...vue,
    onMounted: (callback: () => void) => vue.onServerPrefetch(callback),
    onBeforeUnmount: (callback: () => void) => { mocks.unmount = callback; },
  };
});

vi.mock('../src/render/gameRenderer', () => ({
  GameRenderer: class {
    get backendName() { return mocks.backend; }
    start() { return mocks.start(); }
    setPlacing() {}
    setSelected() {}
    setPathVisible() {}
    dispose() { mocks.dispose(); }
  },
}));

async function renderGame() {
  const app = createSSRApp(GameView, { map: MAPS[0], levelNumber: 1 });
  app.use(createPinia());
  return renderToString(app);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }));
  mocks.backend = 'WebGPU';
  mocks.start.mockReset().mockResolvedValue(undefined);
  mocks.dispose.mockReset();
  mocks.unmount = undefined;
});

afterEach(() => {
  mocks.unmount?.();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('WebGL fallback notice', () => {
  it('announces the reduced fallback and schedules dismissal', async () => {
    mocks.backend = 'WebGL 2';
    const timer = vi.spyOn(window, 'setTimeout');
    const html = await renderGame();
    expect(html).toContain('role="status" aria-live="polite"');
    expect(html).toContain('WebGL 2 fallback:');
    expect(html).toContain('designed for WebGPU');
    expect(html).toContain('Graphics and gameplay controls are significantly reduced');
    expect(html).toContain('Dismiss');
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 15000);
    expect(vi.getTimerCount()).toBe(1);
    mocks.unmount?.();
    mocks.unmount = undefined;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not show the notice for WebGPU or a renderer failure', async () => {
    expect(await renderGame()).not.toContain('WebGL 2 fallback:');
    mocks.unmount?.();
    mocks.unmount = undefined;
    mocks.backend = 'WebGL 2';
    mocks.start.mockRejectedValueOnce(new Error('Initialization failed'));
    const html = await renderGame();
    expect(html).not.toContain('WebGL 2 fallback:');
    expect(html).toContain('Failed to start renderer: Initialization failed');
    expect(vi.getTimerCount()).toBe(0);
  });
});
