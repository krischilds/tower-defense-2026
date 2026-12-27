import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAPS } from '../src/data/maps';
import { completeLevel, isLevelUnlocked, loadCompletedLevels, saveCompletedLevels, scheduleLevelCompletion } from '../src/ui/levelProgress';

afterEach(() => vi.useRealTimers());

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}

describe('level progression', () => {
  it('pauses before showing completion, then returns to level selection', () => {
    vi.useFakeTimers();
    const show = vi.fn();
    const returnToLevels = vi.fn();
    scheduleLevelCompletion(show, returnToLevels);
    vi.advanceTimersByTime(2999);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledOnce();
    expect(returnToLevels).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2999);
    expect(returnToLevels).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(returnToLevels).toHaveBeenCalledOnce();
  });

  it.each([false, true])('cancels the completion sequence after message shown: %s', (messageShown) => {
    vi.useFakeTimers();
    const show = vi.fn();
    const returnToLevels = vi.fn();
    const cancel = scheduleLevelCompletion(show, returnToLevels);
    if (messageShown) vi.advanceTimersByTime(3000);
    cancel();
    vi.advanceTimersByTime(6000);
    expect(show).toHaveBeenCalledTimes(messageShown ? 1 : 0);
    expect(returnToLevels).not.toHaveBeenCalled();
  });

  it('unlocks levels sequentially, supports replay, and ends after the final level', () => {
    let completed: string[] = [];
    expect(MAPS.map((_, i) => isLevelUnlocked(MAPS, completed, i))).toEqual([true, false, false, false, false]);
    expect(() => completeLevel(MAPS, completed, 1)).toThrow();
    for (let i = 0; i < MAPS.length; i++) {
      const result = completeLevel(MAPS, completed, i);
      completed = result.completed;
      expect(result.nextIndex).toBe(i < MAPS.length - 1 ? i + 1 : null);
      if (result.nextIndex !== null) expect(isLevelUnlocked(MAPS, completed, result.nextIndex)).toBe(true);
    }
    expect(completeLevel(MAPS, completed, 0).completed).toEqual(completed);
    expect(isLevelUnlocked(MAPS, completed, -1)).toBe(false);
    expect(isLevelUnlocked(MAPS, completed, MAPS.length)).toBe(false);
    expect(isLevelUnlocked(MAPS, ['level-4'], 4)).toBe(false);
  });

  it('persists completions and rejects corrupted data without overwriting it', () => {
    const data = storage();
    expect(loadCompletedLevels(data)).toEqual([]);
    saveCompletedLevels(data, ['level-1', 'level-2']);
    expect(loadCompletedLevels(data)).toEqual(['level-1', 'level-2']);
    data.setItem('neon-bastion-completed-levels', '{invalid');
    expect(() => loadCompletedLevels(data)).toThrow();
    expect(data.getItem('neon-bastion-completed-levels')).toBe('{invalid');
  });

  it('surfaces storage read and write failures', () => {
    const data = storage();
    vi.spyOn(data, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => loadCompletedLevels(data)).toThrow('blocked');
    vi.spyOn(data, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveCompletedLevels(data, ['level-1'])).toThrow('full');
  });
});
