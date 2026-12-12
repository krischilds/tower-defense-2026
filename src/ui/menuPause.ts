import { ref } from 'vue';
import type { GameLoop } from '../core/gameLoop';

interface PauseState {
  paused: boolean;
  defeated: boolean;
  victory: boolean;
}

export function createMenuPause(loop: GameLoop, state: PauseState) {
  const drawerOpen = ref(false);
  let resumeAfterMenu = false;

  function setDrawerOpen(open: boolean) {
    if (drawerOpen.value === open) return;
    drawerOpen.value = open;
    if (open) {
      resumeAfterMenu = !loop.paused;
      loop.paused = true;
      state.paused = true;
    } else {
      if (resumeAfterMenu && !state.defeated && !state.victory) {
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

  return { drawerOpen, setDrawerOpen, togglePause, resetResume };
}
