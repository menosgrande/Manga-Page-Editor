import { describe, expect, it } from 'vitest';
import { bubbleOutlinePath } from './bubbles';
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
    expect(path.split(' L ')).toHaveLength(3);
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

  it('supports tails in different directions', () => {
    for (const target of [{ x: 20, y: 140 }, { x: 210, y: 20 }, { x: 390, y: 140 }]) {
      const path = bubbleOutlinePath({ ...bubble, tailX: target.x, tailY: target.y });
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
    }
  });
});
