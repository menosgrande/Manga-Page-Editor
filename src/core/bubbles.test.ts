import { describe, expect, it } from 'vitest';
import { bubbleDoubleFramePath, bubbleOutlinePath, effectiveTailLength, tailPointForLength, tailTip, clampTailPoint, thoughtTailCircles, shoutRadii } from './bubbles';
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

  it('adjusts shout spikes by count, outer (tips) and inner (valleys) radii', () => {
    const shout: Bubble = { ...bubble, kind: 'shout', tailHidden: true, shoutSpikes: 16 };
    const radii = (b: Bubble) => {
      const points = [...bubbleOutlinePath(b).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => Math.hypot((Number(m[2]) - 210) / 110, (Number(m[3]) - 155) / 55));
      return { min: Math.min(...points), max: Math.max(...points) };
    };
    // Defaults: tips at the body edge, valleys at 70% of it.
    expect(shoutRadii(shout)).toEqual({ outer: 1, inner: 0.7 });
    expect(radii(shout).min).toBeCloseTo(0.7, 1);
    // Outer alone grows the tips; the valleys stay put.
    const grown = radii({ ...shout, shoutOuter: 1.4 });
    expect(grown.max).toBeGreaterThan(radii(shout).max + 0.25);
    expect(grown.min).toBeCloseTo(0.7, 1);
    // Inner alone deepens the valleys; the tips stay put.
    const deepened = radii({ ...shout, shoutInner: 0.4 });
    expect(deepened.min).toBeCloseTo(0.4, 1);
    expect(Math.abs(deepened.max - radii(shout).max)).toBeLessThan(0.08);
    // The valley can never reach past the tips.
    expect(shoutRadii({ ...shout, shoutOuter: 0.8, shoutInner: 0.95 }).inner).toBeCloseTo(0.75);
    // Legacy depth-only bubbles render exactly as before.
    expect(bubbleOutlinePath({ ...shout, shoutDepth: 0.44 }))
      .toBe(bubbleOutlinePath({ ...shout, shoutOuter: 1, shoutInner: 0.56 }));
  });

  it('renders rounded, rectangular, and cloud outlines', () => {
    for (const kind of ['rounded', 'rect', 'cloud'] as const) {
      const path = bubbleOutlinePath({ ...bubble, kind });
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
      expect((path.match(/ L /g) ?? []).length).toBeGreaterThan(50);
    }
  });

  it('renders angular hex and tag outlines with tails', () => {
    for (const kind of ['hex', 'tag'] as const) {
      const path = bubbleOutlinePath({ ...bubble, kind });
      expect(path.startsWith('M')).toBe(true);
      expect(path.endsWith('Z')).toBe(true);
      const tip = tailTip({ ...bubble, kind });
      expect(path).toContain(`L ${tip.x} ${tip.y}`);
    }
    // Hexagon points at the sides: the widest points sit at mid-height.
    const hex = bubbleOutlinePath({ ...bubble, kind: 'hex', tailHidden: true });
    const points = [...hex.matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[2]), Number(m[3])]);
    const rightmost = points.reduce((best, point) => (point[0] > best[0] ? point : best));
    expect(rightmost[0]).toBeCloseTo(bubble.x + bubble.width, 0);
    expect(rightmost[1]).toBeCloseTo(bubble.y + bubble.height / 2, 0);
  });

  it('wobbles the outline deterministically when wobble is set', () => {
    const clean = bubbleOutlinePath(bubble);
    const wobbled = bubbleOutlinePath({ ...bubble, wobble: 0.9, wobbleSeed: 1.2 });
    expect(wobbled).not.toBe(clean);
    expect(bubbleOutlinePath({ ...bubble, wobble: 0.9, wobbleSeed: 1.2 })).toBe(wobbled);
    expect(bubbleOutlinePath({ ...bubble, wobble: 0.9, wobbleSeed: 3.4 })).not.toBe(wobbled);
    // The double frame follows the same wobble pattern.
    expect(bubbleDoubleFramePath({ ...bubble, wobble: 0.9, wobbleSeed: 1.2 }))
      .not.toBe(bubbleDoubleFramePath(bubble));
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

  it('points a rectangular bubble tail toward its tip', () => {
    // Catalog preview geometry: body centered (50,31), tip lower-left.
    const rect: Bubble = { id: 'preview', x: 14, y: 8, width: 72, height: 46, tailX: 26, tailY: 64, text: '', fontSize: 20, vertical: false, kind: 'rect' };
    const numbers = bubbleOutlinePath(rect).match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const [baseStartX, , tipX, , baseEndX] = numbers;
    // Base sits on the bottom edge to the right of the tip, so the tail
    // slants down-left instead of hooking back right.
    expect((baseStartX + baseEndX) / 2).toBeGreaterThan(tipX);
    expect(Math.abs(baseEndX - baseStartX)).toBeGreaterThan(8);
  });

  it('keeps a rectangular side tail base near the requested width', () => {
    // Tail pointing right from a tall rectangle (catalog 四角 geometry).
    const rect: Bubble = { id: 'preview', x: 0, y: 0, width: 180, height: 240, tailX: 230, tailY: 135, text: '', fontSize: 20, vertical: true, kind: 'rect', tailWidth: 24 };
    const tip = tailTip(rect);
    const points = [...bubbleOutlinePath(rect).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
      .map((m) => [Number(m[2]), Number(m[3])] as const);
    const tipIndex = points.findIndex(([x, y]) => x === tip.x && y === tip.y);
    expect(tipIndex).toBeGreaterThan(0);
    const baseSpan = Math.abs(points[tipIndex + 1][1] - points[tipIndex - 1][1]);
    expect(baseSpan).toBeGreaterThan(10);
    expect(baseSpan).toBeLessThan(48);
  });

  it('stops the double frame where the tail exits', () => {
    expect(bubbleDoubleFramePath(bubble)).not.toContain('Z');
    expect(bubbleDoubleFramePath({ ...bubble, tailHidden: true })).toContain('Z');
  });

  it('gives thought bubbles a shrinking circle trail instead of a wedge', () => {
    const thought = { ...bubble, kind: 'cloud' as const, thoughtTail: true, tailY: 420 };
    const circles = thoughtTailCircles(thought);
    expect(circles).toHaveLength(3);
    expect(circles[0].r).toBeGreaterThan(circles[1].r);
    expect(circles[1].r).toBeGreaterThan(circles[2].r);
    expect(circles[0].y).toBeGreaterThan(bubble.y + bubble.height);
    const tip = tailTip(thought);
    expect(bubbleOutlinePath(thought)).not.toContain(`L ${tip.x} ${tip.y}`);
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
