import { createPinia } from 'pinia';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/data/maps';
import GameView from '../src/ui/GameView.vue';

describe('game HUD', () => {
  it('displays the selected level number and enemies remaining', async () => {
    const app = createSSRApp(GameView, { map: MAPS[2], levelNumber: 3 });
    app.use(createPinia());

    const html = await renderToString(app);
    const hud = html.match(/<header class="hud">.*?<\/header>/)?.[0];

    expect(hud).toContain('<span>LEVEL</span><b>3</b>');
    expect(hud).toContain('<span>ENEMIES REMAINING</span><b>0</b>');
    expect(hud).toMatch(/LEVEL.*WAVE.*ENEMIES REMAINING.*CORE.*CREDITS/);
    expect(html).toContain('Catapult');
    expect(html).toContain('20 · [5]');
  });
});
