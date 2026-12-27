import { describe, expect, it, vi } from 'vitest';
import { GameLoop } from '../src/core/gameLoop';
import { createMenuPause } from '../src/ui/menuPause';

describe('menu pause', () => {
  it('pauses a running game until the menu closes', () => {
    const sim = { update: vi.fn() };
    const loop = new GameLoop(sim);
    const state = { paused: true, defeated: false, victory: false };
    const menu = createMenuPause(loop, state);

    menu.togglePause();
    loop.advance(0.1);
    const before = sim.update.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    menu.setDrawerOpen(true);
    menu.setDrawerOpen(true);
    menu.togglePause();
    loop.advance(1);
    expect(state.paused).toBe(true);
    expect(sim.update).toHaveBeenCalledTimes(before);

    menu.setDrawerOpen(false);
    expect(state.paused).toBe(false);
    loop.advance(0.1);
    expect(sim.update.mock.calls.length).toBeGreaterThan(before);
  });

  it('leaves a previously paused game paused when the menu closes', () => {
    const loop = new GameLoop({ update: vi.fn() });
    const state = { paused: true, defeated: false, victory: false };
    const menu = createMenuPause(loop, state);

    menu.setDrawerOpen(true);
    menu.togglePause();
    menu.setDrawerOpen(false);
    expect(loop.paused).toBe(true);
    expect(state.paused).toBe(true);
  });

  it.each(['defeated', 'victory'] as const)('does not resume after %s', (result) => {
    const loop = new GameLoop({ update: vi.fn() });
    const state = { paused: true, defeated: false, victory: false };
    const menu = createMenuPause(loop, state);

    menu.togglePause();
    menu.setDrawerOpen(true);
    state[result] = true;
    menu.setDrawerOpen(false);
    expect(loop.paused).toBe(true);
    expect(state.paused).toBe(true);
  });

  it('does not resume the old game after a restart', () => {
    const loop = new GameLoop({ update: vi.fn() });
    const state = { paused: true, defeated: false, victory: false };
    const menu = createMenuPause(loop, state);

    menu.togglePause();
    menu.setDrawerOpen(true);
    menu.resetResume();
    menu.setDrawerOpen(false);
    expect(loop.paused).toBe(true);
    expect(state.paused).toBe(true);
  });

  it('does not pause for the menu when pauseWhenMenuOpen is disabled', () => {
    const loop = new GameLoop({ update: vi.fn() });
    const state = { paused: true, defeated: false, victory: false, pauseWhenMenuOpen: false };
    const menu = createMenuPause(loop, state);

    menu.togglePause();
    menu.setDrawerOpen(true);
    loop.advance(0.1);
    expect(state.paused).toBe(false);
    expect(loop.paused).toBe(false);

    menu.setDrawerOpen(false);
    expect(loop.paused).toBe(false);
  });

  it('can turn menu pausing off while the menu is open', () => {
    const loop = new GameLoop({ update: vi.fn() });
    const state = { paused: true, defeated: false, victory: false, pauseWhenMenuOpen: true };
    const menu = createMenuPause(loop, state);

    menu.togglePause();
    menu.setDrawerOpen(true);
    expect(loop.paused).toBe(true);
    menu.setPauseWhenMenuOpen(false);
    expect(loop.paused).toBe(false);
    expect(state.paused).toBe(false);
  });
});
