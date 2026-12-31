import { describe, expect, it } from 'vitest';
import { Grid } from '../src/sim/grid';
import { MAPS } from '../src/data/maps';
import { computeFlowField } from '../src/sim/pathfinding';

describe('Grid', () => {
  it('provides distinct playable maps for all five levels', () => {
    expect(MAPS).toHaveLength(5);
    expect(new Set(MAPS.map((map) => map.id)).size).toBe(5);
    expect(new Set(MAPS.map((map) => map.rows.join('\n'))).size).toBe(5);
    for (const map of MAPS) {
      const grid = Grid.fromMap(map);
      expect(grid.width).toBe(16);
      expect(grid.height).toBe(16);
      expect(grid.find('spawn')).toHaveLength(1);
      expect(grid.find('objective')).toHaveLength(1);
      const flow = computeFlowField(grid, grid.find('objective'), () => false);
      expect(flow.reachable(grid.find('spawn')[0])).toBe(true);
    }
  });

  it('builds from a map definition', () => {
    const g = Grid.fromMap(MAPS[0]);
    expect(g.width).toBe(16);
    expect(g.height).toBe(16);
    expect(g.find('spawn')).toHaveLength(1);
    expect(g.find('objective')).toHaveLength(1);
    expect(g.get(4, 2)?.type).toBe('blocked');
    expect(g.get(5, 2)).toMatchObject({ type: 'blocked', tall: true });
    expect(g.find('blocked').filter((tile) => tile.tall)).toHaveLength(3);
  });

  it('bounds checks', () => {
    const g = new Grid(3, 3);
    expect(g.get(-1, 0)).toBeUndefined();
    expect(g.get(3, 0)).toBeUndefined();
    expect(g.get(2, 2)?.type).toBe('buildable');
  });

  it('rejects malformed maps', () => {
    expect(() => Grid.fromMap({ id: 'x', name: 'x', rows: ['..', '.'] })).toThrow();
    expect(() => Grid.fromMap({ id: 'x', name: 'x', rows: ['.?'] })).toThrow();
  });
});
