import { ref } from 'vue';
import type { GameLoop } from '../core/gameLoop';

interface PauseState {
  paused: boolean;
  defeated: boolean;
  victory: boolean;
  pauseWhenMenuOpen?: boolean;
}

export function createMenuPause(loop: GameLoop, state: PauseState) {
  const drawerOpen = ref(false);
  let resumeAfterMenu = false;

  function setDrawerOpen(open: boolean) {
    if (drawerOpen.value === open) return;
    drawerOpen.value = open;
    if (open) {
      if (state.pauseWhenMenuOpen !== false) {
        resumeAfterMenu = !loop.paused;
        loop.paused = true;
        state.paused = true;
      } else {
        resumeAfterMenu = false;
      }
    } else {
      if (resumeAfterMenu && !state.defeated && !state.victory) {
        loop.paused = false;
        state.paused = false;
      }
      resumeAfterMenu = false;
    }
  }

  function setPauseWhenMenuOpen(enabled: boolean) {
    state.pauseWhenMenuOpen = enabled;
    if (!drawerOpen.value) return;
    if (enabled) {
      resumeAfterMenu = !loop.paused;
      loop.paused = true;
      state.paused = true;
    } else if (resumeAfterMenu) {
      if (!state.defeated && !state.victory) {
        loop.paused = false;
        state.paused = false;
      }
      resumeAfterMenu = false;
    }
  }

  function togglePause() {
    if (drawerOpen.value || state.defeated || state.victory) return;
    loop.paused = !loop.paused;
    state.paused = loop.paused;
  }

  function resetResume() {
    resumeAfterMenu = false;
  }

  return { drawerOpen, setDrawerOpen, setPauseWhenMenuOpen, togglePause, resetResume };
}
