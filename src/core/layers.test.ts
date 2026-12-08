import { describe, expect, it } from 'vitest';
import { BORDERS_Z, layerEntries, movedZ } from './layers';
import type { Bubble, ImageItem } from './types';

const image = (id: string, zIndex?: number): ImageItem => ({
  id, name: id, x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: null, opacity: 1, zIndex,
});
const bubble = (id: string, zIndex?: number): Bubble => ({
  id, x: 0, y: 0, width: 100, height: 50, tailX: 50, tailY: 100, text: '', fontSize: 20, vertical: false, kind: 'oval', zIndex,
});

describe('layer ordering', () => {
  it('defaults to images below borders below bubbles', () => {
    const entries = layerEntries([image('i1'), image('i2')], [bubble('b1')]);
    expect(entries.map((e) => e.id)).toEqual(['i1', 'i2', 'borders', 'b1']);
  });

  it('moves a bubble behind the borders one step at a time', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    const z1 = movedZ(entries, 'b1', 'down');
    expect(z1).not.toBeNull();
    expect(z1!).toBeLessThan(BORDERS_Z);
    expect(z1!).toBeGreaterThan(0);
    const moved = layerEntries([image('i1')], [bubble('b1', z1!)]);
    expect(moved.map((e) => e.id)).toEqual(['i1', 'b1', 'borders']);
    const z2 = movedZ(moved, 'b1', 'down');
    expect(z2!).toBeLessThan(0);
  });

  it('moves an image in front of the borders', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    const z = movedZ(entries, 'i1', 'up');
    expect(z!).toBeGreaterThan(BORDERS_Z);
    expect(z!).toBeLessThan(10000);
  });

  it('returns null at the extremes and for unknown ids', () => {
    const entries = layerEntries([image('i1')], [bubble('b1')]);
    expect(movedZ(entries, 'b1', 'up')).toBeNull();
    expect(movedZ(entries, 'i1', 'down')).toBeNull();
    expect(movedZ(entries, 'missing', 'up')).toBeNull();
  });

  it('honors explicit zIndex values', () => {
    const entries = layerEntries([image('i1', 20000)], [bubble('b1', -5)]);
    expect(entries.map((e) => e.id)).toEqual(['b1', 'borders', 'i1']);
  });
});
