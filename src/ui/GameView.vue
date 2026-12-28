<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useGameStore } from './store';
import { GameRenderer } from '../render/gameRenderer';
import { Grid, type MapDefinition } from '../sim/grid';
import { World, type PlaceResult, type TargetPriority, type UpgradeResult } from '../sim/world';
import { PRIORITIES } from '../sim/types';
import { STARTING_CREDITS, TOWERS, getEffectiveTowerDef, getTowerDef, getUpgradeBranches } from '../data/towers';
import { FIRST_WAVE_DELAY, SPEED_OPTIONS, WAVE_DELAY } from '../data/balance';
import { GameLoop } from '../core/gameLoop';
import { createMenuPause } from './menuPause';
import { scheduleLevelCompletion } from './levelProgress';

const props = defineProps<{ map: MapDefinition; levelNumber: number }>();
const emit = defineEmits<{ completed: []; levels: [] }>();
const store = useGameStore();
const preferences = { speed: store.speed, showPath: store.showPath, pauseWhenMenuOpen: store.pauseWhenMenuOpen };
store.$reset();
Object.assign(store, preferences);
const canvas = ref<HTMLCanvasElement>();
const drawer = ref<HTMLElement>();
const drawerShell = ref<HTMLElement>();
const cameraInfo = ref('');
const showLevelComplete = ref(false);
const showFallbackNotice = ref(false);
const debugMode = import.meta.env.MODE === 'debug';
const world = new World(Grid.fromMap(props.map), STARTING_CREDITS);
const loop = new GameLoop(world);
loop.speed = store.speed;
const { drawerOpen, setDrawerOpen, setPauseWhenMenuOpen, togglePause, resetResume } = createMenuPause(loop, store);
const grid = world.grid;
let game: GameRenderer | undefined;
let rendererReady = false;
let unmounted = false;
let toastTimer: number | undefined;
let fallbackNoticeTimer: number | undefined;
let cancelCompletion: (() => void) | undefined;
let outsidePointer: { id: number; x: number; y: number; distance: number; openedTower: boolean } | null = null;
let displayedWorldVersion = world.version;

store.currency = world.credits;
store.totalWaves = world.waves.total;
store.objectiveMax = world.coreMax;
store.objectiveHealth = world.coreHealth;
store.countdown = world.waves.countdown;

const countdownDuration = computed(() => store.wave === 0 ? FIRST_WAVE_DELAY : WAVE_DELAY);

const REASONS: Record<Extract<PlaceResult, { ok: false }>['reason'], string> = {
  'out-of-bounds': 'Outside the battlefield',
  'not-buildable': 'Cannot build on this tile',
  occupied: 'Tile is occupied',
  'enemy-in-way': 'An enemy is on that tile',
  'blocks-path': 'Would block all enemy routes',
  'insufficient-funds': 'Not enough credits',
};

function onFrame(dt: number) {
  const selected = store.selected;
  const tower = selected ? world.towerAt(selected.x, selected.y) : undefined;
  const previousLevel = tower?.upgrading ? tower.level : undefined;
  loop.advance(dt);
  if (tower && previousLevel !== undefined && tower.level > previousLevel) {
    store.selected = null;
    game?.setSelected(null);
  } else if (selected && (world.version !== displayedWorldVersion || tower?.upgrading)) {
    store.revision++;
  }
  displayedWorldVersion = world.version;
  if (store.objectiveHealth !== world.coreHealth) store.objectiveHealth = world.coreHealth;
  if (store.currency !== world.credits) store.currency = world.credits;
  if (store.enemyCount !== world.enemies.length) store.enemyCount = world.enemies.length;
  const wc = world.waves;
  if (store.wave !== wc.started) store.wave = wc.started;
  if (store.wavePhase !== wc.phase) store.wavePhase = wc.phase;
  const cd = Math.max(0, wc.countdown);
  if (store.countdown !== cd) store.countdown = cd;
  if (store.lastBonus !== wc.lastBonus) {
    store.lastBonus = wc.lastBonus;
    if (wc.lastBonus > 0) toast(`Wave ${wc.started} cleared  +${wc.lastBonus}`);
  }
  if (world.status === 'victory' && !store.victory) {
    store.victory = true;
    loop.paused = true;
    store.paused = true;
    emit('completed');
    cancelCompletion = scheduleLevelCompletion(
      () => { showLevelComplete.value = true; },
      () => emit('levels'),
    );
  }
  if (world.status === 'defeat' && !store.defeated) {
    store.defeated = true;
    loop.paused = true;
    store.paused = true;
  }
}

function setSpeed(s: number) {
  loop.speed = s;
  store.speed = s;
}

function restart() {
  cancelCompletion?.();
  cancelCompletion = undefined;
  showLevelComplete.value = false;
  world.reset();
  resetResume();
  loop.reset();
  store.paused = true;
  store.defeated = false;
  store.victory = false;
  store.lastBonus = 0;
  store.wave = 0;
  store.wavePhase = world.waves.phase;
  store.countdown = world.waves.countdown;
  store.enemyCount = world.enemies.length;
  clearSelection();
  if (rendererReady) game?.resetEffects();
  clearTimeout(toastTimer);
  store.message = '';
  syncStore();
  store.objectiveHealth = world.coreHealth;
}

const selectedTower = computed(() => {
  const s = store.selected;
  void store.revision;
  const t = s ? world.towerAt(s.x, s.y) : undefined;
  return t ? { ...t } : undefined; // snapshot so the template re-renders on every revision
});
const selectedDef = computed(() => (selectedTower.value ? getEffectiveTowerDef(selectedTower.value) : null));
const selectedBranchName = computed(() => {
  const tower = selectedTower.value;
  return tower ? getUpgradeBranches(tower.defId).find((branch) => branch.id === tower.branch)?.name : undefined;
});
const upgradeLevelCount = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return 0;
  const branches = getUpgradeBranches(tower.defId);
  const selected = branches.find((branch) => branch.id === tower.branch);
  return selected ? selected.levels.length : Math.max(0, ...branches.map((branch) => branch.levels.length));
});
const selectedDescription = computed(() => {
  const tower = selectedTower.value;
  if (!tower) return '';
  const branch = getUpgradeBranches(tower.defId).find((item) => item.id === tower.branch);
  return branch?.levels[tower.level - 1]?.description ?? getTowerDef(tower.defId).description;
});
const upgradeOptions = computed(() => {
  const tower = selectedTower.value;
  if (!tower || tower.upgrading) return [];
  return getUpgradeBranches(tower.defId)
    .filter((branch) => !tower.branch || branch.id === tower.branch)
    .map((branch) => ({ branch, next: branch.levels[tower.level] }))
    .filter((option) => option.next);
});

const UPGRADE_REASONS: Record<Extract<UpgradeResult, { ok: false }>['reason'], string> = {
  'no-tower': 'No tower selected',
  'invalid-branch': 'Unknown upgrade path',
  'branch-locked': 'This tower has already chosen another path',
  'max-level': 'Tower is fully upgraded',
  'insufficient-funds': 'Not enough credits',
  'game-ended': 'The level has ended',
  'already-upgrading': 'Tower is already under construction',
};

function upgrade(branchId: string) {
  const tile = store.selected;
  if (!tile) return;
  const result = world.upgradeTower(tile.x, tile.y, branchId);
  if (!result.ok) {
    toast(UPGRADE_REASONS[result.reason]);
    return;
  }
  syncStore();
}

function toast(msg: string) {
  store.message = msg;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (store.message = ''), 2000);
}

function dismissFallbackNotice() {
  showFallbackNotice.value = false;
  clearTimeout(fallbackNoticeTimer);
  fallbackNoticeTimer = undefined;
}

function syncStore() {
  store.currency = world.credits;
  store.revision++;
}

function setPlacing(id: string | null) {
  store.placing = id;
  if (rendererReady) game?.setPlacing(id);
}

function clearSelection() {
  setPlacing(null);
  store.selected = null;
  if (rendererReady) game?.setSelected(null);
}

function isOutsideDrawer(target: EventTarget | null) {
  return target instanceof Node && !drawerShell.value?.contains(target);
}

function onOutsidePointerDown(e: PointerEvent) {
  if (!e.isPrimary) {
    outsidePointer = null;
    return;
  }
  outsidePointer = null;
  if (drawerOpen.value && isOutsideDrawer(e.target)) {
    outsidePointer = { id: e.pointerId, x: e.clientX, y: e.clientY, distance: 0, openedTower: false };
  }
}

function onOutsidePointerMove(e: PointerEvent) {
  const pointer = outsidePointer;
  if (!pointer || pointer.id !== e.pointerId) return;
  pointer.distance += Math.abs(e.clientX - pointer.x) + Math.abs(e.clientY - pointer.y);
  pointer.x = e.clientX;
  pointer.y = e.clientY;
}

function onOutsidePointerUp(e: PointerEvent) {
  const pointer = outsidePointer;
  if (!pointer || pointer.id !== e.pointerId) return;
  onOutsidePointerMove(e);
  if (pointer.distance < 6 && !pointer.openedTower) setDrawerOpen(false);
  outsidePointer = null;
}

function onOutsideKeyboardClick(e: MouseEvent) {
  if (e.detail === 0 && drawerOpen.value && isOutsideDrawer(e.target)) {
    setDrawerOpen(false);
  }
}

function onTap(t: { x: number; y: number } | null) {
  if (!t) return;
  if (world.towerAt(t.x, t.y)) {
    setPlacing(null);
    store.selected = grid.get(t.x, t.y)!;
    game?.setSelected(store.selected);
    if (outsidePointer) outsidePointer.openedTower = true;
    setDrawerOpen(true);
    if (drawer.value) drawer.value.scrollTop = 0;
    return;
  }
  if (store.placing) {
    const towerId = store.placing;
    const res = world.placeTower(towerId, t.x, t.y);
    if (res.ok) {
      syncStore();
      if (world.credits < getTowerDef(towerId).cost) clearSelection();
    } else {
      toast(REASONS[res.reason]);
      if (res.reason === 'insufficient-funds') clearSelection();
    }
    return;
  }
  const same = store.selected && store.selected.x === t.x && store.selected.y === t.y;
  store.selected = same ? null : grid.get(t.x, t.y)!;
  game?.setSelected(store.selected);
}

function sell() {
  const s = store.selected;
  if (!s) return;
  const refund = world.sellTower(s.x, s.y);
  if (refund !== null) {
    toast(`Sold for ${refund}`);
    syncStore();
  }
}

function setPriority(p: TargetPriority) {
  const s = store.selected;
  if (!s) return;
  world.setPriority(s.x, s.y, p);
  store.revision++;
}

function towerTip(id: string) {
  const d = getTowerDef(id);
  const dmg = d.kind === 'beam' ? `${d.damage}/s` : `${d.damage}`;
  return `${d.name}: ${d.description} Damage ${dmg}, range ${d.range}`;
}

function togglePath() {
  store.showPath = !store.showPath;
  game?.setPathVisible(store.showPath);
}

function onKey(e: KeyboardEvent) {
  if (e.target instanceof HTMLElement) {
    if (e.target.closest('input, select, textarea, [contenteditable="true"]')) return;
    if (e.code === 'Space' && e.target.closest('button')) return;
  }
  if (e.key === 'n' || e.key === 'N') {
    if (drawerOpen.value) {
      toast('Close the menu to send the next wave');
      return;
    }
    world.callNextWave();
    return;
  }
  const n = Number(e.key);
  if (n >= 1 && n <= TOWERS.length) setPlacing(store.placing === TOWERS[n - 1].id ? null : TOWERS[n - 1].id);
  else if (e.key === '0' || e.key === 'Escape') clearSelection();
  else if (e.key === 'Delete' || e.key === 'x') sell();
  else if (e.key === 'p') togglePath();
  else if (e.code === 'Space') {
    e.preventDefault();
    togglePause();
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKey);
  game = new GameRenderer(canvas.value!, world, {
    onHover: (t) => (store.hovered = t ? grid.get(t.x, t.y)! : null),
    onTap,
    onFps: (fps) => (store.fps = fps),
    onCameraInfo: debugMode ? (info) => (cameraInfo.value = info) : undefined,
    onFrame,
  });
  try {
    await game.start();
    if (unmounted) return;
    rendererReady = true;
    game.setPlacing(store.placing);
    game.setSelected(store.selected);
    game.setPathVisible(store.showPath);
    store.backend = game.backendName;
    if (store.backend === 'WebGL 2') {
      showFallbackNotice.value = true;
      fallbackNoticeTimer = window.setTimeout(dismissFallbackNotice, 15000);
    }
  } catch (e) {
    if (unmounted) return;
    game?.dispose();
    store.error = `Failed to start renderer: ${e instanceof Error ? e.message : String(e)}`;
  }
});
onBeforeUnmount(() => {
  unmounted = true;
  window.removeEventListener('keydown', onKey);
  clearTimeout(toastTimer);
  clearTimeout(fallbackNoticeTimer);
  cancelCompletion?.();
  game?.dispose();
});
</script>

<template>
  <div class="game" :class="{ 'fixed-camera': store.backend === 'WebGL 2' }" @pointerdown.capture="onOutsidePointerDown" @pointermove.capture="onOutsidePointerMove"
    @pointerup="onOutsidePointerUp" @pointercancel="outsidePointer = null" @click.capture="onOutsideKeyboardClick">
    <canvas ref="canvas" class="view" />

    <div v-if="store.error" class="error">
      <h1>Graphics unavailable</h1>
      <p>{{ store.error }}</p>
      <p class="hint">
        Use a browser with WebGPU or WebGL 2 enabled. WebGPU requires a secure context (https or localhost).
      </p>
      <button @click="emit('levels')">Level select</button>
    </div>

    <template v-else>
      <div v-if="showFallbackNotice" class="fallback-notice" role="status" aria-live="polite">
        <span><strong>WebGL 2 fallback:</strong> This game is designed for WebGPU. Graphics and gameplay controls are significantly reduced in fallback mode.</span>
        <button type="button" @click="dismissFallbackNotice">Dismiss</button>
      </div>
      <header class="hud">
        <div class="stat"><span>LEVEL</span><b>{{ levelNumber }}</b></div>
        <div class="stat"><span>WAVE</span><b>{{ store.wave }} / {{ store.totalWaves }}</b></div>
        <div class="stat"><span>ENEMIES REMAINING</span><b>{{ store.enemyCount }}</b></div>
        <div class="stat wide">
          <span>CORE {{ store.objectiveHealth }} / {{ store.objectiveMax }}</span>
          <div class="bar"><i :style="{ width: (store.objectiveHealth / store.objectiveMax) * 100 + '%' }" /></div>
        </div>
        <div class="stat"><span>CREDITS</span><b>{{ store.currency }}</b></div>
      </header>

      <div v-if="store.wavePhase === 'countdown' && !store.defeated && !store.victory" class="wavebar">
        <div class="wave-countdown" role="timer" :aria-label="`Wave ${store.wave + 1} countdown`">
          <span>Wave {{ store.wave + 1 }} starts in</span>
          <strong>{{ Math.ceil(store.countdown) }}<small>s</small></strong>
        </div>
        <div class="countdown-track" role="progressbar" aria-label="Time remaining before next wave"
          :aria-valuemin="0" :aria-valuemax="countdownDuration" :aria-valuenow="Math.ceil(store.countdown)"
          :aria-valuetext="`${Math.ceil(store.countdown)} seconds remaining`">
          <div :style="{ width: `${Math.min(100, store.countdown / countdownDuration * 100)}%` }" />
        </div>
        <span v-if="store.paused" class="countdown-paused">{{ drawerOpen ? 'Paused — close the menu to play' : 'Paused — tap to start' }}</span>
        <button v-if="store.paused && !drawerOpen" class="wave-start" type="button" aria-label="Start game"
          @click="togglePause" />
        <button v-if="!store.paused" class="send-wave" @click="world.callNextWave()">Send now (N)</button>
      </div>

      <div v-if="store.paused && store.wavePhase !== 'countdown' && !store.defeated && !store.victory" class="banner">{{ drawerOpen ? 'Paused — close the menu to play' : 'Paused — build your defences, then press Play or Space' }}</div>

      <div v-if="showLevelComplete" class="overlay victory" role="status" aria-live="polite">
        <h1>Level {{ levelNumber }} complete!</h1>
        <p>Returning to level select…</p>
      </div>

      <div v-if="store.defeated" class="overlay">
        <h1>Core destroyed</h1>
        <button @click="restart">Restart level</button>
        <button @click="emit('levels')">Level select</button>
      </div>

      <div ref="drawerShell" class="drawer-shell" :class="{ open: drawerOpen }">
        <button class="drawer-tab" type="button" aria-controls="game-menu" :aria-expanded="drawerOpen"
          :aria-label="drawerOpen ? 'Close game menu' : 'Open game menu'" @click="setDrawerOpen(!drawerOpen)">
          {{ drawerOpen ? '›' : '‹' }} Menu
        </button>
        <aside v-show="drawerOpen" id="game-menu" ref="drawer" class="drawer" aria-label="Game menu">
          <h2 class="drawer-title">Game menu</h2>

          <section class="panel drawer-section">
            <h2>Level {{ levelNumber }}</h2>
            <template v-if="selectedTower && selectedDef">
              <h3>{{ selectedDef.name }} tower (level {{ selectedTower.level + 1 }} of {{ upgradeLevelCount + 1 }})</h3>
              <p class="muted">{{ selectedDescription }}</p>
              <p>Damage {{ selectedDef.damage }}{{ selectedDef.kind === 'beam' ? '/s' : '' }} · Range {{ selectedDef.range }}<template v-if="selectedDef.kind !== 'beam'"> · {{ selectedDef.fireRate }} shots/s</template></p>
              <p class="muted">Armor pierce {{ Math.round(selectedDef.armorPierce * 100) }}%<template v-if="selectedDef.kind === 'projectile'"> · Splash {{ selectedDef.splash ?? 0 }}</template><template v-if="selectedDef.kind === 'chain'"> · Chains {{ selectedDef.chainCount }}</template></p>
              <p>Level {{ selectedTower.level + 1 }}<template v-if="selectedBranchName"> · {{ selectedBranchName }}</template></p>
              <div
                v-if="upgradeLevelCount"
                class="upgrade-levels"
                role="img"
                :aria-label="`Level ${selectedTower.level + 1} of ${upgradeLevelCount + 1}`"
              >
                <span v-for="level in upgradeLevelCount + 1" :key="level" :class="{ filled: level <= selectedTower.level + 1 }" />
              </div>
              <div v-if="selectedTower.upgrading" class="construction-status" role="progressbar"
                aria-label="Tower construction progress"
                :aria-valuemin="0"
                :aria-valuemax="selectedTower.constructionTotal"
                :aria-valuenow="Math.max(0, selectedTower.constructionTotal - selectedTower.constructionRemaining)">
                <strong>Building upgrade · {{ Math.ceil(selectedTower.constructionRemaining) }}s</strong>
                <span>Tower offline during construction</span>
                <i :style="{ width: `${(1 - selectedTower.constructionRemaining / selectedTower.constructionTotal) * 100}%` }" />
              </div>
              <h3>Upgrades</h3>
              <p v-if="selectedTower.level === 0 && !selectedTower.upgrading" class="muted">Choose one path; choices are permanent.</p>
              <div v-if="upgradeOptions.length" class="upgrades">
                <button v-for="{ branch, next } in upgradeOptions" :key="branch.id" :disabled="store.currency < next.cost" @click="upgrade(branch.id)">
                  <strong>{{ branch.name }} · Level {{ selectedTower.level + 2 }} · {{ next.cost }} credits</strong>
                  <span>{{ next.description }}</span>
                  <span v-if="store.currency < next.cost">Not enough credits</span>
                </button>
              </div>
              <p v-else-if="!selectedTower.upgrading" class="muted">Maximum upgrade level reached.</p>
              <p class="muted">Targeting</p>
              <div class="prio">
                <button v-for="p in PRIORITIES" :key="p" :class="{ active: selectedTower.priority === p }" @click="setPriority(p)">{{ p }}</button>
              </div>
              <button class="sell" @click="sell">Sell (+{{ Math.floor(selectedTower.invested * selectedDef.sellRatio) }})</button>
            </template>
            <template v-else-if="store.selected">
              <h3>Selected tile</h3>
              <p>({{ store.selected.x }}, {{ store.selected.y }}) · {{ store.selected.type }}</p>
            </template>
            <p v-else class="muted">{{ store.placing ? 'Click a tile to build.' : 'Select a tower from the bottom bar, or click a tile.' }}</p>
            <p v-if="store.hovered" class="muted">Hover: ({{ store.hovered.x }}, {{ store.hovered.y }}) · {{ store.hovered.type }}</p>
            <label class="toggle"><input type="checkbox" :checked="store.showPath" @change="togglePath" /> Show enemy route (P)</label>
          </section>

          <section class="drawer-section" aria-label="Menu settings">
            <h3>Menu settings</h3>
            <label class="toggle">
              <input
                type="checkbox"
                :checked="store.pauseWhenMenuOpen"
                @change="setPauseWhenMenuOpen(($event.target as HTMLInputElement).checked)"
              />
              Pause when menu is open
            </label>
            <button type="button" class="levels-button" @click="emit('levels')">Return to levels</button>
          </section>

          <section v-if="store.backend !== 'WebGL 2'" class="drawer-section" aria-label="Camera controls">
            <h3>Camera controls</h3>
            <div class="controls">
              <button title="Rotate left (Q)" @click="game?.rotate(-Math.PI / 4)">⟲</button>
              <button title="Rotate right (E)" @click="game?.rotate(Math.PI / 4)">⟳</button>
              <button class="view-preset active" title="Center view" aria-label="Center view" aria-pressed="true" @click="game?.topDownView()">Center</button>
              <button title="Zoom in" @click="game?.zoom(0.8)">＋</button>
              <button title="Zoom out" @click="game?.zoom(1.25)">－</button>
            </div>
            <div v-if="debugMode && cameraInfo" class="camera-info" aria-label="Camera debug information">
              <strong>Camera</strong>
              <pre>{{ cameraInfo }}</pre>
            </div>
          </section>
          <footer class="status">{{ store.backend }} · {{ store.fps }} FPS</footer>
          <div class="help">
            <template v-if="store.backend !== 'WebGL 2'">Drag: pan · Right-drag / Q,E: rotate · Wheel / pinch: zoom · WASD: move · </template>1-4: tower · 0 / Esc: cancel · X: sell
          </div>
        </aside>
      </div>

      <div class="bottom-bar">
        <nav class="towers" aria-label="Available towers">
          <button type="button" class="deselect" title="Deselect (0)" aria-label="Deselect tower or tile (0)" @click="clearSelection">
            <span>None</span><small>[0]</small>
          </button>
          <button
            v-for="(t, i) in TOWERS"
            :key="t.id"
            :class="{ active: store.placing === t.id, poor: store.currency < t.cost }"
            :style="{ '--c': '#' + t.color.toString(16).padStart(6, '0') }"
            :title="towerTip(t.id)"
            :aria-pressed="store.placing === t.id"
            @click="setPlacing(store.placing === t.id ? null : t.id)"
          >
            <i aria-hidden="true" />
            <span>{{ t.name }}</span>
            <small>{{ t.cost }} · [{{ i + 1 }}]</small>
            <small v-if="store.currency < t.cost" class="unaffordable">Not enough credits</small>
          </button>
        </nav>
        <div class="playback" aria-label="Playback controls">
          <button type="button" class="reset-button" aria-label="Reset game" title="Reset game" @click="restart">⟲</button>
          <button type="button" class="play-toggle" :class="{ running: !store.paused }"
            :disabled="drawerOpen || store.defeated || store.victory" :aria-label="store.paused ? 'Play' : 'Pause'"
            :title="drawerOpen ? 'Close the menu to play' : store.paused ? 'Play (Space)' : 'Pause (Space)'" @click="togglePause">
            {{ store.paused ? '▶' : '❚❚' }}
          </button>
          <label class="speed-control">
            <span class="sr-only">Playback speed</span>
            <select :value="store.speed" @change="setSpeed(Number(($event.target as HTMLSelectElement).value))">
              <option v-for="s in SPEED_OPTIONS" :key="s" :value="s">{{ s === 0.25 ? '¼' : s === 0.5 ? '½' : s }}×</option>
            </select>
          </label>
        </div>
      </div>

      <div v-if="store.message" class="toast">{{ store.message }}</div>
    </template>
  </div>
</template>

<style>
:root {
  color-scheme: dark;
  font-family: 'Segoe UI', system-ui, sans-serif;
}
html,
body,
#app {
  margin: 0;
  height: 100%;
  background: #05070d;
  overflow: hidden;
}
.game {
  --bar-height: calc(90px + env(safe-area-inset-bottom, 0px));
  position: relative;
  width: 100%;
  height: 100%;
  color: #cfe6ff;
  user-select: none;
}
.view {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
.fixed-camera .view {
  top: 190px;
  right: 56px;
  bottom: var(--bar-height);
  width: max(1px, calc(100% - 56px));
  height: max(1px, calc(100% - 190px - var(--bar-height)));
}
.hud {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  gap: 12px;
  padding: 10px 12px;
  pointer-events: none;
}
.stat {
  background: rgba(10, 20, 40, 0.7);
  border: 1px solid #1f8fff55;
  border-radius: 8px;
  padding: 6px 14px;
  display: flex;
  flex-direction: column;
  min-width: 90px;
  backdrop-filter: blur(6px);
  text-align: center;
}
.stat.wide {
  flex: 1;
  max-width: 360px;
}
.stat span {
  font-size: 11px;
  letter-spacing: 0.15em;
  color: #6aa8ff;
}
.stat b {
  font-size: 20px;
}
.bar {
  height: 10px;
  margin-top: 8px;
  background: #0a1426;
  border-radius: 5px;
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #2bffb0, #1fd0ff);
}
.drawer-shell {
  position: absolute;
  z-index: 1;
  top: 0;
  bottom: var(--bar-height);
  right: 0;
  width: min(340px, calc(100% - 60px));
  transform: translateX(100%);
}
.drawer-shell.open {
  transform: translateX(0);
}
.drawer-tab {
  position: absolute;
  top: 50%;
  right: 100%;
  transform: translateY(-50%);
  min-width: 56px;
  min-height: 48px;
  padding: 8px;
  color: #ffffff;
  background: #014bb3;
  border: 1px solid #1f8fff88;
  border-right: 0;
  border-radius: 8px 0 0 8px;
  cursor: pointer;
}
.drawer {
  box-sizing: border-box;
  height: 100%;
  padding: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: rgba(5, 14, 30, 0.97);
  border-left: 1px solid #1f8fff88;
}
.drawer-title {
  margin: 0 0 12px;
  font-size: 18px;
  color: #4dd2ff;
}
.send-wave {
  min-height: 44px;
  padding: 6px 12px;
  color: #cfe6ff;
  background: #10233e;
  border: 1px solid #1f8fff88;
  border-radius: 6px;
  cursor: pointer;
}
.drawer-section {
  margin-bottom: 12px;
  padding: 10px;
  background: rgba(10, 20, 40, 0.75);
  border: 1px solid #1f8fff55;
  border-radius: 8px;
}
.drawer-section > h3 {
  margin: 0 0 8px;
  font-size: 12px;
  color: #4dd2ff;
}
.panel h2 {
  margin: 0 0 8px;
  font-size: 15px;
  color: #4dd2ff;
  white-space: nowrap;
  overflow-x: auto;
}
.panel h3 {
  font-size: 12px;
  margin: 8px 0 2px;
  color: #ffd34d;
}
.panel p {
  margin: 4px 0;
  font-size: 13px;
}
.muted {
  color: #7c93b5;
}
.toggle {
  display: block;
  margin-top: 8px;
  font-size: 12px;
  color: #9fb8dc;
  cursor: pointer;
}
.prio {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.prio button {
  padding: 4px 8px;
  font-size: 12px;
  color: #cfe6ff;
  text-transform: capitalize;
  background: rgba(10, 20, 40, 0.8);
  border: 1px solid #1f8fff66;
  border-radius: 6px;
  cursor: pointer;
}
.prio button.active {
  border-color: #ffd34d;
  background: rgba(255, 211, 77, 0.2);
}
.upgrade-levels {
  display: flex;
  gap: 5px;
  margin: 6px 0;
}
.upgrade-levels span {
  width: 18px;
  height: 18px;
  box-sizing: border-box;
  border: 1px solid #6aa8ff;
  border-radius: 3px;
  background: #0a1426;
}
.upgrade-levels span.filled {
  border-color: #ffd34d;
  background: #ffd34d;
}
.construction-status {
  display: grid;
  gap: 4px;
  margin: 8px 0;
  padding: 8px;
  border: 1px solid #ffd34d88;
  border-radius: 6px;
  background: rgba(255, 211, 77, 0.08);
  overflow: hidden;
}
.construction-status span {
  color: #ffb84d;
  font-size: 12px;
}
.construction-status i {
  display: block;
  height: 4px;
  min-width: 0;
  border-radius: 2px;
  background: #ffd34d;
  transition: width 100ms linear;
}
.levels-button {
  margin-top: 10px;
  padding: 8px;
  color: #cfe6ff;
  background: #10233e;
  border: 1px solid #1f8fff88;
  border-radius: 6px;
  cursor: pointer;
}
.upgrades {
  display: grid;
  gap: 6px;
  margin: 6px 0;
}
.upgrades button {
  display: grid;
  gap: 4px;
  padding: 8px;
  text-align: left;
  color: #cfe6ff;
  background: rgba(10, 20, 40, 0.8);
  border: 1px solid #1f8fff88;
  border-radius: 6px;
  cursor: pointer;
}
.upgrades button span {
  color: #9fb8dc;
  font-size: 12px;
}
.upgrades button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.sell {
  margin: 6px 0;
  padding: 8px 12px;
  color: #fff;
  background: #8a2338;
  border: 1px solid #ff3b5c;
  border-radius: 6px;
  cursor: pointer;
}
.wavebar {
  position: absolute;
  top: 80px;
  left: 50%;
  transform: translateX(-50%);
  box-sizing: border-box;
  width: 220px;
  max-width: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px;
  border: 1px solid #1f8fff88;
  border-radius: 8px;
  background: rgba(10, 20, 40, 0.9);
  color: #9fe8ff;
}
.wave-countdown {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}
.wave-countdown strong {
  color: #fff;
  font-size: 26px;
  line-height: 1;
}
.wave-countdown small {
  margin-left: 2px;
  font-size: 13px;
}
.countdown-track {
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: #1b2c44;
}
.countdown-track div {
  height: 100%;
  background: #4dd2ff;
}
.countdown-paused {
  font-size: 12px;
  color: #ffd34d;
}
.wave-start {
  position: absolute;
  inset: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  cursor: pointer;
}
.wave-start:focus-visible,
.drawer-tab:focus-visible,
.playback button:focus-visible,
.playback select:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -3px;
}
.overlay.victory h1 {
  color: #5dffb0;
}
.banner {
  position: absolute;
  top: 130px;
  left: 12px;
  font-size: 13px;
  color: #ffd34d;
  pointer-events: none;
}
.overlay {
  position: absolute;
  z-index: 2;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: rgba(5, 7, 13, 0.78);
}
.overlay h1 {
  margin: 0;
  color: #ff3b5c;
}
.overlay button {
  padding: 12px 28px;
  font-size: 16px;
  color: #fff;
  background: #1f6fff;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.bottom-bar {
  position: absolute;
  z-index: 1;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  height: var(--bar-height);
  padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
  background: rgba(5, 14, 30, 0.97);
  border-top: 1px solid #1f8fff88;
}
.towers {
  display: flex;
  flex: 1;
  gap: 6px;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
}
.towers button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-sizing: border-box;
  min-width: 76px;
  min-height: 68px;
  padding: 4px;
  color: #cfe6ff;
  background: rgba(10, 20, 40, 0.8);
  border: 1px solid #1f8fff66;
  border-radius: 8px;
  cursor: pointer;
}
.towers button i {
  width: 12px;
  height: 12px;
  margin-bottom: 2px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 10px var(--c);
}
.towers button small {
  color: #7c93b5;
  font-size: 10px;
}
.towers button.active {
  border-color: #ffd34d;
  background: rgba(255, 211, 77, 0.18);
}
.towers button.poor {
  border-color: #a9685d;
}
.towers button .unaffordable {
  color: #ff9a89;
  font-size: 9px;
  line-height: 1;
}
.towers button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -3px;
}
.playback {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.playback button,
.playback select {
  box-sizing: border-box;
  min-width: 44px;
  min-height: 44px;
  color: #cfe6ff;
  background: #10233e;
  border: 1px solid #1f8fff88;
  border-radius: 8px;
  cursor: pointer;
}
.playback .play-toggle {
  color: #05190e;
  background: #4dff9a;
  border-color: #4dff9a;
  font-size: 18px;
}
.playback .reset-button {
  font-size: 20px;
}
.playback .play-toggle.running {
  color: #fff;
  background: #596575;
  border-color: #8491a1;
}
.playback .play-toggle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.playback select {
  max-width: 76px;
  padding: 0 4px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.toast {
  position: absolute;
  top: 84px;
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 16px;
  color: #ffd1d9;
  background: rgba(120, 20, 40, 0.85);
  border: 1px solid #ff3b5c;
  border-radius: 8px;
  pointer-events: none;
}
.fallback-notice {
  position: absolute;
  z-index: 3;
  left: 50%;
  bottom: calc(var(--bar-height) + 10px);
  transform: translateX(-50%);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  width: min(460px, calc(100% - 24px));
  padding: 10px 12px;
  border: 1px solid #ffd34d;
  border-radius: 8px;
  background: #231b0b;
  color: #fff0bf;
  font-size: 13px;
}
.fallback-notice button {
  flex-shrink: 0;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid #ffd34d;
  border-radius: 6px;
  background: #3a2b0d;
  color: #fff0bf;
  font: inherit;
  cursor: pointer;
}
.fallback-notice button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
.camera-info {
  margin-top: 10px;
  padding: 6px 8px;
  color: #cfe6ff;
  background: rgba(10, 20, 40, 0.9);
  border: 1px solid #1f8fff55;
  border-radius: 8px;
  font-size: 11px;
  user-select: text;
}
.camera-info pre {
  margin: 4px 0 0;
  font: inherit;
  white-space: pre-wrap;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.controls button {
  width: 44px;
  height: 44px;
  font-size: 20px;
  color: #cfe6ff;
  background: rgba(10, 20, 40, 0.75);
  border: 1px solid #1f8fff88;
  border-radius: 8px;
  cursor: pointer;
}
.controls button:hover {
  background: rgba(31, 143, 255, 0.3);
}
.controls .view-preset {
  width: auto;
  min-width: 76px;
  font-size: 14px;
}
.controls .view-preset.active {
  border-color: #ffd34d;
  background: rgba(255, 211, 77, 0.18);
}
.status {
  margin: 8px 0;
  font-size: 12px;
  color: #7c93b5;
}
.help {
  font-size: 12px;
  color: #7c93b5;
}
.error {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  background: #05070d;
}
.error h1 {
  color: #ff3b5c;
}
.error .hint {
  max-width: 520px;
  color: #7c93b5;
}
@media (max-width: 700px) {
  .hud {
    display: grid;
    grid-template-columns: minmax(0, 0.7fr) minmax(0, 0.85fr) minmax(0, 1.45fr) minmax(0, 1fr) minmax(0, 1fr);
    gap: 4px;
    padding: 8px;
  }
  .stat {
    min-width: 0;
    padding: 6px;
  }
  .stat span {
    font-size: 9px;
    letter-spacing: 0.04em;
  }
  .stat b {
    font-size: 14px;
  }
  .wavebar {
    top: 84px;
  }
  .towers {
    gap: 4px;
  }
  .towers button {
    min-width: 62px;
  }
  .towers .deselect {
    position: sticky;
    z-index: 1;
    left: 0;
    min-width: 44px;
    background: #10233e;
  }
}
@media (max-height: 440px) {
  .wavebar {
    max-width: calc(100% - 112px);
  }
  .fixed-camera .view {
    top: 84px;
    right: 132px;
    width: max(1px, calc(100% - 132px));
    height: max(1px, calc(100% - 84px - var(--bar-height)));
  }
  .fixed-camera .wavebar {
    top: 84px;
    right: 8px;
    left: auto;
    width: 116px;
    transform: none;
  }
  .fixed-camera .wave-countdown {
    font-size: 10px;
  }
  .fixed-camera .wave-countdown strong {
    font-size: 20px;
  }
  .fixed-camera .countdown-paused {
    display: none;
  }
}
@media (max-height: 300px) {
  .wavebar {
    top: 84px;
    gap: 3px;
    padding: 4px 8px;
  }
  .countdown-paused {
    display: none;
  }
  .wave-countdown strong {
    font-size: 20px;
  }
  .countdown-track {
    height: 4px;
  }
}
</style>
