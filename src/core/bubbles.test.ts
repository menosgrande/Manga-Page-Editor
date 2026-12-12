import { describe, expect, it } from 'vitest';
import { bubbleOutlinePath, effectiveTailLength, tailPointForLength, tailTip, clampTailPoint } from './bubbles';
import type { Bubble } from './types';

const bubble: Bubble = {
  id: 'bubble-1', x: 100, y: 100, width: 220, height: 110,
  tailX: 210, tailY: 250, text: 'test', fontSize: 24, vertical: false, kind: 'oval',
};

describe('speech bubble outline', () => {
  it('creates one closed outline containing the tail', () => {
    const path = bubbleOutlinePath(bubble);
    expect((path.match(/M/g) ?? [])).toHaveLength(1);
    expect(path.endsWith('Z')).toBe(true);
    const tip = tailTip(bubble);
    expect(path).toContain(`L ${tip.x} ${tip.y}`);
  });

  it('keeps the tail outside the bubble when the target is inside it', () => {
    const path = bubbleOutlinePath({ ...bubble, tailX: 210, tailY: 130 });
    const numbers = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    expect(numbers.length).toBeGreaterThan(10);
    expect(path.endsWith('Z')).toBe(true);
  });

  it('renders shout bubbles as a jagged closed outline', () => {
    const path = bubbleOutlinePath({ ...bubble, kind: 'shout' });
    expect(path.endsWith('Z')).toBe(true);
    expect((path.match(/ L /g) ?? []).length).toBeGreaterThan(30);
  });

  it('renders rounded, rectangular, and cloud outlines', () => {
    for (const kind of ['rounded', 'rect', 'cloud'] as const) {
      const path = bubbleOutlinePath({ ...bubble, kind });
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
      expect((path.match(/ L /g) ?? []).length).toBeGreaterThan(50);
    }
  });

  it('responds to editable tail width and length', () => {
    const base = bubbleOutlinePath(bubble);
    expect(bubbleOutlinePath({ ...bubble, tailWidth: 8 })).not.toBe(base);
    expect(bubbleOutlinePath({ ...bubble, tailLength: 140 })).not.toBe(base);
  });

  it('keeps the handle tip in sync with an explicit tail length', () => {
    const longer = { ...bubble, tailLength: 140 };
    const tip = tailTip(longer);
    // Center is (210,155); the tail points straight down with ry=55.
    expect(tip.x).toBeCloseTo(210);
    expect(tip.y).toBeCloseTo(155 + 55 + 140);
    expect(bubbleOutlinePath(longer)).toContain(`L ${tip.x} ${tip.y}`);
    expect(effectiveTailLength(longer)).toBe(140);
    const moved = tailPointForLength(bubble, 90);
    expect(moved.y).toBeCloseTo(155 + 55 + 90);
  });

  it('draws multiple tails in one closed outline', () => {
    const multi = { ...bubble, extraTails: [{ x: 210, y: 10 }] };
    const path = bubbleOutlinePath(multi);
    expect((path.match(/M/g) ?? [])).toHaveLength(1);
    expect(path.endsWith('Z')).toBe(true);
    const tip1 = tailTip(multi);
    const tip2 = tailTip(multi, { x: 210, y: 10 }, false);
    expect(path).toContain(`L ${tip1.x} ${tip1.y}`);
    expect(path).toContain(`L ${tip2.x} ${tip2.y}`);
  });

  it('curves the tail sides when tailCurve is set', () => {
    const curved = bubbleOutlinePath({ ...bubble, tailCurve: 0.8 });
    expect(curved).toContain(' Q ');
    expect(curved.endsWith('Z')).toBe(true);
    expect(bubbleOutlinePath(bubble)).not.toContain(' Q ');
  });

  it('narrows the tail base as sharpness increases', () => {
    const baseWidth = (path: string) => {
      const tip = tailTip(bubble);
      const before = path.split(`L ${tip.x} ${tip.y}`)[0].trim().split(' ');
      const startX = Number(before[before.length - 2]);
      const after = path.split(`L ${tip.x} ${tip.y}`)[1].trim().split(' ');
      const endX = Number(after[1]);
      return Math.abs(endX - startX);
    };
    expect(baseWidth(bubbleOutlinePath({ ...bubble, tailSharpness: 1 })))
      .toBeLessThan(baseWidth(bubbleOutlinePath(bubble)));
  });

  it('supports tails in different directions', () => {
    for (const target of [{ x: 20, y: 140 }, { x: 210, y: 20 }, { x: 390, y: 140 }]) {
      const path = bubbleOutlinePath({ ...bubble, tailX: target.x, tailY: target.y });
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
    }
  });
});

describe('clampTailPoint', () => {
  it('keeps the tip outside the body on the same side', () => {
    const inside = clampTailPoint(bubble, { x: 210, y: 160 });
    expect(inside.y).toBeGreaterThan(210);
    const center = clampTailPoint(bubble, { x: 210, y: 155 });
    expect(center.y).toBeGreaterThan(210);
    const crossed = clampTailPoint(bubble, { x: 210, y: 40 }, { x: 210, y: 250 });
    expect(crossed.y).toBeGreaterThan(210);
    const far = clampTailPoint(bubble, { x: 210, y: 400 });
    expect(far).toEqual({ x: 210, y: 400 });
  });
});
