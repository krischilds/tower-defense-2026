<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { APP_TITLE, BUILD_NAME, BUILD_TIMESTAMP } from '../config';
import { MAPS } from '../data/maps';
import { completeLevel, isLevelUnlocked, loadCompletedLevels, saveCompletedLevels } from './levelProgress';

const activeIndex = ref<number | null>(null);
const gameView = shallowRef<typeof import('./GameView.vue').default>();
const loadingLevel = ref(false);
const levelError = ref('');
const completed = ref<string[]>([]);
const storageWarning = ref('');
let saveAllowed = true;

try {
  completed.value = loadCompletedLevels(window.localStorage);
} catch (error) {
  console.error('Unable to load saved level progress:', error);
  storageWarning.value = 'Saved progress could not be loaded. Progress will only be kept for this session.';
  saveAllowed = false;
}

async function startLevel(index: number) {
  if (loadingLevel.value || !isLevelUnlocked(MAPS, completed.value, index)) return;
  loadingLevel.value = true;
  levelError.value = '';
  try {
    gameView.value = (await import('./GameView.vue')).default;
    activeIndex.value = index;
  } catch (error) {
    console.error('Unable to load the level:', error);
    levelError.value = 'Unable to load the level. Please try again.';
  } finally {
    loadingLevel.value = false;
  }
}

function finishLevel() {
  if (activeIndex.value === null) return;
  const result = completeLevel(MAPS, completed.value, activeIndex.value);
  completed.value = result.completed;
  if (saveAllowed) {
    try {
      saveCompletedLevels(window.localStorage, completed.value);
    } catch (error) {
      console.error('Unable to save level progress:', error);
      storageWarning.value = 'Progress could not be saved. It will only be kept for this session.';
    }
  }
}
</script>

<template>
  <main v-if="activeIndex === null" class="level-select">
    <section class="level-panel" aria-labelledby="level-title">
      <h1 class="app-title">{{ APP_TITLE }}</h1>
      <h2 id="level-title">Select a level</h2>
      <p>Complete each level to unlock the next.</p>
      <p v-if="levelError" role="alert">{{ levelError }}</p>
      <div class="level-list">
        <button
          v-for="(map, index) in MAPS"
          :key="map.id"
          type="button"
          :disabled="loadingLevel || !isLevelUnlocked(MAPS, completed, index)"
          @click="startLevel(index)"
        >
          <span>Level {{ index + 1 }}</span>
          <span v-if="completed.includes(map.id)" class="level-complete" aria-label="Completed">✓</span>
          <span v-else-if="!isLevelUnlocked(MAPS, completed, index)" class="level-locked">Locked</span>
        </button>
      </div>
      <footer class="build-info">
        <span>Build: {{ BUILD_NAME }}</span>
        <time :datetime="BUILD_TIMESTAMP">Built: {{ BUILD_TIMESTAMP }}</time>
      </footer>
    </section>
  </main>
  <component
    :is="gameView"
    v-else-if="gameView"
    :key="activeIndex"
    :map="MAPS[activeIndex]"
    :level-number="activeIndex + 1"
    @completed="finishLevel"
    @levels="activeIndex = null"
  />
  <div v-if="storageWarning" class="progress-warning" role="alert">{{ storageWarning }}</div>
</template>

<style>
html, body, #app {
  margin: 0;
  width: 100%;
  height: 100%;
}
.level-select {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 100%;
  padding: 24px;
  background: #05070d;
  color: #cfe6ff;
  font-family: 'Segoe UI', system-ui, sans-serif;
}
.level-panel {
  box-sizing: border-box;
  width: min(100%, 440px);
  padding: 24px;
  border: 1px solid #1f8fff88;
  border-radius: 12px;
  background: #0a1426;
}
.app-title {
    margin: 0 0 28px;
    color: #ff8b6a;
    text-align: center;
}
.level-panel h2 { margin: 0 0 8px; font-size: 1.2rem; }
.level-panel p { margin: 0 0 20px; color: #9fb8dc; }
.level-list { display: grid; gap: 10px; }
.level-list button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px;
  border: 1px solid #1f8fff88;
  border-radius: 6px;
  background: #10233e;
  color: #cfe6ff;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.level-list button:disabled { opacity: 0.5; cursor: not-allowed; }
.level-list button:focus-visible { outline: 2px solid #ffd34d; outline-offset: 2px; }
.level-complete { color: #2bffb0; font-size: 1.25em; font-weight: bold; }
.level-locked { color: #9fb8dc; font-size: 0.85em; }
.build-info {
  display: grid;
  gap: 4px;
  margin-top: 20px;
  color: #7189aa;
  font-size: 0.75rem;
  text-align: center;
}
.progress-warning {
  position: fixed;
  z-index: 100;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100% - 24px);
  padding: 10px 14px;
  border: 1px solid #ffd34d;
  border-radius: 6px;
  background: #231b0b;
  color: #fff0bf;
  font: 14px 'Segoe UI', system-ui, sans-serif;
}
</style>
