import type { MapDefinition } from '../sim/grid';

const STORAGE_KEY = 'neon-bastion-completed-levels';
const COMPLETION_DELAY_MS = 3000;
const COMPLETION_MESSAGE_MS = 3000;

export function scheduleLevelCompletion(showMessage: () => void, returnToLevels: () => void): () => void {
  let timer = setTimeout(() => {
    showMessage();
    timer = setTimeout(returnToLevels, COMPLETION_MESSAGE_MS);
  }, COMPLETION_DELAY_MS);
  return () => clearTimeout(timer);
}

export function loadCompletedLevels(storage: Storage): string[] {
  const saved = storage.getItem(STORAGE_KEY);
  if (saved === null) return [];
  const value: unknown = JSON.parse(saved);
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string')) {
    throw new Error('Saved level progress has an invalid format.');
  }
  return [...new Set(value)];
}

export function saveCompletedLevels(storage: Storage, completed: readonly string[]) {
  storage.setItem(STORAGE_KEY, JSON.stringify(completed));
}

export function isLevelUnlocked(levels: readonly MapDefinition[], completed: readonly string[], index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < levels.length
    && levels.slice(0, index).every((level) => completed.includes(level.id));
}

export function completeLevel(levels: readonly MapDefinition[], completed: readonly string[], index: number) {
  if (!isLevelUnlocked(levels, completed, index)) throw new Error('Cannot complete a locked or unknown level.');
  const id = levels[index].id;
  return {
    completed: completed.includes(id) ? [...completed] : [...completed, id],
    nextIndex: index + 1 < levels.length ? index + 1 : null,
  };
}
