import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/ui/App.vue';

const loadGameView = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/GameView.vue', () => {
  loadGameView();
  return { default: {} };
});

afterEach(() => vi.unstubAllGlobals());

describe('level selection', () => {
  it('renders without WebGPU or loading the game view', async () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null } });
    vi.stubGlobal('navigator', {});

    const html = await renderToString(createSSRApp(App));

    expect(html).toContain('Select a level');
    expect(html).toContain('Level 1');
    expect(html).toContain('Locked');
    expect(loadGameView).not.toHaveBeenCalled();
  });
});
