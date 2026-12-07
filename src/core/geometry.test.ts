import { describe, expect, it } from 'vitest';
import { snapSplitLine } from './geometry';

const at = (deg: number, length = 400) => ({
  x: 100 + length * Math.cos(deg * Math.PI / 180),
  y: 100 + length * Math.sin(deg * Math.PI / 180),
});

describe('snapSplitLine', () => {
  it('snaps near-horizontal drags to exactly horizontal', () => {
    const result = snapSplitLine({ x: 100, y: 100 }, at(4));
    expect(result.snapped).toBe('horizontal');
    expect(result.end.y).toBe(100);
    expect(result.end.x).toBeCloseTo(at(4).x, 6);
  });

  it('snaps near-vertical drags to exactly vertical', () => {
    const result = snapSplitLine({ x: 100, y: 100 }, at(86));
    expect(result.snapped).toBe('vertical');
    expect(result.end.x).toBe(100);
    expect(result.end.y).toBeCloseTo(at(86).y, 6);
  });

  it('snaps in all four quadrants', () => {
    expect(snapSplitLine({ x: 100, y: 100 }, at(176)).snapped).toBe('horizontal');
    expect(snapSplitLine({ x: 100, y: 100 }, at(-86)).snapped).toBe('vertical');
    expect(snapSplitLine({ x: 100, y: 100 }, at(94)).snapped).toBe('vertical');
  });

  it('leaves intentional diagonal cuts untouched', () => {
    const end = at(30);
    const result = snapSplitLine({ x: 100, y: 100 }, end);
    expect(result.snapped).toBeNull();
    expect(result.end).toEqual(end);
    expect(snapSplitLine({ x: 100, y: 100 }, at(45)).snapped).toBeNull();
    expect(snapSplitLine({ x: 100, y: 100 }, at(10)).snapped).toBeNull();
  });

  it('respects the threshold boundary and degenerate drags', () => {
    expect(snapSplitLine({ x: 100, y: 100 }, at(6)).snapped).toBe('horizontal');
    expect(snapSplitLine({ x: 100, y: 100 }, at(84)).snapped).toBe('vertical');
    expect(snapSplitLine({ x: 100, y: 100 }, { x: 100, y: 100 })).toEqual({ end: { x: 100, y: 100 }, snapped: null });
  });
});
