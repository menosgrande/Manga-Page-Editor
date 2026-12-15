import { describe, expect, it } from 'vitest';
import { bubbleDoubleFramePath, bubbleOutlinePath, effectiveTailLength, tailPointForLength, tailTip, tailBasePoint, tailBaseOffsetForPoint, clampTailPoint, thoughtTailCircles, shoutRadii, maxTailLength, preserveTailLengths, orbitTailPoint, tailOrbitStateFor, tailOrbitExtendMargin, DEFAULT_SHORT_TAIL_LENGTH, DEFAULT_TAIL_BLUNTNESS, defaultCloudBumps } from './bubbles';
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
    expect(shoutRadii(shout)).toEqual({ outer: 1, inner: 0.75 });
    expect(radii(shout).min).toBeCloseTo(0.75, 1);
    // Outer alone grows the tips; the valleys stay put.
    const grown = radii({ ...shout, shoutOuter: 1.4 });
    expect(grown.max).toBeGreaterThan(radii(shout).max + 0.25);
    expect(grown.min).toBeCloseTo(0.75, 1);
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

  it('sizes cloud lobes to the body so tall bubbles do not sausage', () => {
    expect(defaultCloudBumps({ ...bubble, kind: 'cloud', width: 90, height: 240 }))
      .toBeGreaterThan(defaultCloudBumps({ ...bubble, kind: 'cloud', width: 90, height: 110 }));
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
    const hex = bubbleOutlinePath({ ...bubble, kind: 'hex', tailHidden: true, wobble: 0 });
    const points = [...hex.matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[2]), Number(m[3])]);
    const rightmost = points.reduce((best, point) => (point[0] > best[0] ? point : best));
    expect(rightmost[0]).toBeCloseTo(bubble.x + bubble.width, 0);
    expect(rightmost[1]).toBeCloseTo(bubble.y + bubble.height / 2, 0);
  });

  it('wobbles the outline deterministically when wobble is set', () => {
    const clean = bubbleOutlinePath({ ...bubble, wobble: 0 });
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
    expect(bubbleOutlinePath({ ...bubble, tailLength: 20 })).not.toBe(base);
  });

  it('keeps the handle tip in sync with an explicit tail length', () => {
    const longer = { ...bubble, tailLength: 26 };
    const tip = tailTip(longer);
    // Center is (210,155); the tail points straight down with ry=55.
    expect(tip.x).toBeCloseTo(210);
    expect(tip.y).toBeCloseTo(155 + 55 + 26);
    expect(bubbleOutlinePath(longer)).toContain(`L ${tip.x} ${tip.y}`);
    expect(effectiveTailLength(longer)).toBe(26);
    const moved = tailPointForLength(bubble, 26);
    expect(moved.y).toBeCloseTo(155 + 55 + 26);
  });

  it('allows a long tail drawn to the speaker, keeping direction', () => {
    // Tall bubble, stored tip far above at the speaker's mouth: the
    // drawn tail must stop short instead of becoming a needle.
    const tall: Bubble = { ...bubble, x: 312, y: 452, width: 146, height: 172, tailX: 355, tailY: 245, tailWidth: 26 };
    expect(effectiveTailLength(tall)).toBeCloseTo(maxTailLength(tall));
    expect(maxTailLength(tall)).toBeLessThanOrEqual(240);
    const tip = tailTip(tall);
    const center = { x: 385, y: 538 };
    // Same direction as the stored tip, much closer to the body.
    expect(tip.x).toBeLessThan(center.x);
    expect(tip.y).toBeGreaterThan(245);
    expect(bubbleOutlinePath(tall)).toContain(`L ${tip.x} ${tip.y}`);
    // An explicit over-long length and extra tails cap the same way.
    expect(effectiveTailLength({ ...bubble, tailLength: 400 })).toBeCloseTo(maxTailLength(bubble));
    const extra = tailTip(bubble, { x: 210, y: -500 }, false);
    expect(extra.y).toBeGreaterThan(155 - 55 - maxTailLength(bubble) - 1);
    // Thought-bubble circle trails may run longer.
    expect(maxTailLength({ ...bubble, width: 215, height: 200, thoughtTail: true })).toBeGreaterThan(90);
  });

  it('keeps the physical base width on a tall bubble', () => {
    const tall: Bubble = { ...bubble, x: 312, y: 452, width: 146, height: 172, tailX: 372, tailY: 407, tailWidth: 26 };
    const tip = tailTip(tall);
    const points = [...bubbleOutlinePath(tall).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
      .map((m) => [Number(m[2]), Number(m[3])] as const);
    const tipIndex = points.findIndex(([x, y]) => x === tip.x && y === tip.y);
    expect(tipIndex).toBeGreaterThan(0);
    const [ax, ay] = points[tipIndex - 1];
    const [bx, by] = points[tipIndex + 1];
    // Base chord stays near the requested 26px instead of pinching shut.
    expect(Math.hypot(bx - ax, by - ay)).toBeGreaterThan(20);
  });

  it('does not fold over when the base slides sideways', () => {
    const segmentsCross = (p1: number[], p2: number[], p3: number[], p4: number[]) => {
      const d = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      return d(p1, p2, p3) * d(p1, p2, p4) < 0 && d(p3, p4, p1) * d(p3, p4, p2) < 0;
    };
    for (const tailBaseAngle of [-0.7, -0.45, 0.45, 0.7]) {
      const shifted: Bubble = { ...bubble, width: 156, height: 242, tailX: 210, tailY: 40, tailWidth: 26, tailBaseAngle };
      const points = [...bubbleOutlinePath(shifted).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => [Number(m[2]), Number(m[3])]);
      let crossings = 0;
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 2; j < points.length; j++) {
          if (i === 0 && j === points.length - 1) continue;
          if (segmentsCross(points[i], points[(i + 1) % points.length], points[j], points[(j + 1) % points.length])) crossings++;
        }
      }
      expect(crossings).toBe(0);
    }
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

  it('bluntness fills out the body and widens the tail base', () => {
    // The default tail keeps a slight acute tip instead of a wide wedge.
    expect(DEFAULT_TAIL_BLUNTNESS).toBe(0.45);
    const diag = (b: Bubble) => {
      const points = [...bubbleOutlinePath({ ...b, tailHidden: true }).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => [Number(m[2]), Number(m[3])] as const);
      // Farthest point in the lower-right diagonal direction.
      return Math.max(...points.map(([x, y]) => (x - 210) / 110 + (y - 155) / 55));
    };
    expect(diag({ ...bubble, bluntness: 1 })).toBeGreaterThan(diag({ ...bubble, bluntness: 0 }) + 0.1);
    const baseChord = (b: Bubble) => {
      const tip = tailTip(b);
      const points = [...bubbleOutlinePath(b).matchAll(/([ML]) (-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => [Number(m[2]), Number(m[3])] as const);
      const i = points.findIndex(([x, y]) => x === tip.x && y === tip.y);
      return Math.hypot(points[i + 1][0] - points[i - 1][0], points[i + 1][1] - points[i - 1][1]);
    };
    expect(baseChord({ ...bubble, tailBluntness: 1 }))
      .toBeGreaterThan(baseChord({ ...bubble, tailBluntness: 0 }) * 1.1);
    // Rect corners round off and hex points soften with bluntness.
    expect(bubbleOutlinePath({ ...bubble, kind: 'rect', bluntness: 1 }))
      .not.toBe(bubbleOutlinePath({ ...bubble, kind: 'rect', bluntness: 0 }));
    expect(bubbleOutlinePath({ ...bubble, kind: 'hex', bluntness: 1 }))
      .not.toBe(bubbleOutlinePath({ ...bubble, kind: 'hex', bluntness: 0 }));
  });

  it('preserves tail length when the body shrinks or moves', () => {
    const before: Bubble = { ...bubble, width: 220, height: 220, tailX: 210, tailY: 345 };
    const lengthBefore = effectiveTailLength(before);
    // Body shrinks around its center, tip left where it was: without
    // preservation the tail would stretch to its maximum.
    const shrunk = preserveTailLengths(before, { ...before, x: 160, y: 110, width: 100, height: 130 });
    expect(effectiveTailLength(shrunk)).toBeCloseTo(Math.min(lengthBefore, maxTailLength(shrunk)), 0);
    expect(effectiveTailLength(shrunk)).toBeLessThanOrEqual(maxTailLength(shrunk));
    // Long move: tip re-aims at the original spot at the original length.
    const moved = preserveTailLengths(before, { ...before, x: 500, y: 500 });
    expect(effectiveTailLength(moved)).toBeCloseTo(lengthBefore, 0);
    expect(moved.tailX).toBeLessThan(500 + 110);
    expect(moved.tailY).toBeLessThan(500 + 110);
    // A fixed tip is left exactly in place.
    const fixed = preserveTailLengths({ ...before, tailFixed: true }, { ...before, x: 500, y: 500 });
    expect(fixed.tailX).toBe(before.tailX);
    expect(fixed.tailY).toBe(before.tailY);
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
    // Dragging far away stops at the maximum tail length.
    const far = clampTailPoint(bubble, { x: 210, y: 400 });
    expect(far.x).toBeCloseTo(210);
    expect(far.y).toBeCloseTo(155 + 55 + maxTailLength(bubble));
  });
});

describe('tail base offset (つけ根)', () => {
  it('slides the base along the outline while the tip stays put', () => {
    const centered = tailBasePoint(bubble);
    const shifted = tailBasePoint({ ...bubble, tailBaseAngle: 0.9 });
    // Tip points straight down from the center; a positive offset moves
    // the base toward the left side of the bubble.
    expect(centered.x).toBeCloseTo(210, 0);
    expect(shifted.x).toBeLessThan(centered.x - 40);
    expect(tailTip({ ...bubble, tailBaseAngle: 0.9 })).toEqual(tailTip(bubble));
    const path = bubbleOutlinePath({ ...bubble, tailBaseAngle: 0.9 });
    expect(path.endsWith('Z')).toBe(true);
    expect(path).toContain(`L ${tailTip(bubble).x} ${tailTip(bubble).y}`);
  });

  it('round-trips a dragged base point back to an offset', () => {
    const target = tailBasePoint({ ...bubble, tailBaseAngle: -0.7 });
    expect(tailBaseOffsetForPoint(bubble, target)).toBeCloseTo(-0.7, 1);
    // Dragging past the limit clamps instead of wrapping around.
    expect(tailBaseOffsetForPoint(bubble, { x: 210, y: 40 })).toBeLessThanOrEqual(0.7);
    expect(tailBaseOffsetForPoint(bubble, { x: 210, y: 40 })).toBeGreaterThanOrEqual(-0.7);
  });

  it('applies per-tail offsets to extra tails', () => {
    const withExtra: Bubble = { ...bubble, extraTails: [{ x: 60, y: 250, baseAngle: 0.8 }] };
    const plain: Bubble = { ...bubble, extraTails: [{ x: 60, y: 250 }] };
    expect(tailBasePoint(withExtra, 0).x).not.toBeCloseTo(tailBasePoint(plain, 0).x, 0);
    expect(bubbleOutlinePath(withExtra).endsWith('Z')).toBe(true);
  });
});

describe('trembling voice (wavy outline)', () => {
  it('ripples the outline radius compared with a solid bubble', () => {
    const solid = bubbleOutlinePath({ ...bubble, tailHidden: true, wobble: 0 });
    const wavy = bubbleOutlinePath({ ...bubble, tailHidden: true, wobble: 0, strokeStyle: 'wavy' });
    expect(wavy).not.toBe(solid);
    expect(wavy.endsWith('Z')).toBe(true);
    const radii = (path: string) => {
      const numbers = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      const points: number[] = [];
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        points.push(Math.hypot(numbers[i] - 210, numbers[i + 1] - 155));
      }
      return points;
    };
    const solidRadii = radii(solid);
    const wavyRadii = radii(wavy);
    // The wave adds many small direction changes around the outline.
    const signChanges = (values: number[]) => {
      let changes = 0;
      for (let i = 2; i < values.length; i++) {
        const a = values[i - 1] - values[i - 2];
        const b = values[i] - values[i - 1];
        if (a * b < 0) changes++;
      }
      return changes;
    };
    expect(signChanges(wavyRadii)).toBeGreaterThan(signChanges(solidRadii) + 20);
  });
});

describe('orbit tail drag (クルクル＋境界スナップ)', () => {
  // Center (210,155), radii 110x55, tail straight down, short length.
  const short: Bubble = { ...bubble, tailX: 210, tailY: 155 + 55 + 13, tailLength: 13 };

  it('orbits around the outline at the short length without stretching', () => {
    const state = tailOrbitStateFor(short);
    expect(state.extended).toBe(false);
    expect(state.shortLength).toBe(13);
    // Pointer inside the bubble, to the right: direction only changes.
    const right = orbitTailPoint(short, { x: 280, y: 155 }, state);
    expect(right.extended).toBe(false);
    expect(right.snapped).toBe(false);
    expect(right.length).toBe(13);
    expect(right.point.x).toBeCloseTo(210 + 110 + 13);
    expect(right.point.y).toBeCloseTo(155);
    // Pointer a little outside the outline still does not stretch.
    const near = orbitTailPoint(short, { x: 210, y: 155 + 55 + 20 }, state);
    expect(near.extended).toBe(false);
    expect(near.length).toBe(13);
  });

  it('snaps extended past the boundary and short again back inside, with hysteresis', () => {
    const margin = tailOrbitExtendMargin(short);
    let state = tailOrbitStateFor(short);
    const out = orbitTailPoint(short, { x: 210, y: 155 + 55 + 13 + margin + 30 }, state);
    expect(out.extended).toBe(true);
    expect(out.snapped).toBe(true);
    expect(out.length).toBeCloseTo(13 + margin + 30);
    state = { ...state, extended: out.extended, direction: out.direction };
    // Between the retract and extend boundaries the state holds.
    const between = orbitTailPoint(short, { x: 210, y: 155 + 55 + 13 + margin - 4 }, state);
    expect(between.extended).toBe(true);
    expect(between.snapped).toBe(false);
    const back = orbitTailPoint(short, { x: 210, y: 180 }, state);
    expect(back.extended).toBe(false);
    expect(back.snapped).toBe(true);
    expect(back.length).toBe(13);
  });

  it('caps the extended length at the maximum', () => {
    const state = tailOrbitStateFor(short);
    const far = orbitTailPoint(short, { x: 210, y: 900 }, state);
    expect(far.extended).toBe(true);
    expect(far.length).toBe(maxTailLength(short));
  });

  it('starts extended for an already-long tail and retracts to the short default', () => {
    const long: Bubble = { ...bubble, tailX: 210, tailY: 155 + 55 + 90, tailLength: 90 };
    const state = tailOrbitStateFor(long);
    expect(state.extended).toBe(true);
    expect(state.shortLength).toBe(DEFAULT_SHORT_TAIL_LENGTH);
    // Orbiting at the same radius keeps the long length.
    const side = orbitTailPoint(long, { x: 210 + 110 + 90, y: 155 }, state);
    expect(side.extended).toBe(true);
    expect(side.length).toBeCloseTo(90);
    const back = orbitTailPoint(long, { x: 210, y: 170 }, state);
    expect(back.extended).toBe(false);
    expect(back.length).toBe(DEFAULT_SHORT_TAIL_LENGTH);
  });

  it('applies the same orbit to extra tails', () => {
    const withExtra: Bubble = { ...short, extraTails: [{ x: 210 - 110 - 13, y: 155, baseAngle: 0.2 }] };
    const state = tailOrbitStateFor(withExtra, 0);
    expect(state.extended).toBe(false);
    expect(state.shortLength).toBeCloseTo(13);
    const up = orbitTailPoint(withExtra, { x: 210, y: 90 }, state);
    expect(up.length).toBeCloseTo(13);
    expect(up.point.y).toBeLessThan(155 - 55);
  });

  it('keeps a thought bubble trail length as its baseline', () => {
    const thought: Bubble = { ...bubble, kind: 'cloud', thoughtTail: true, tailX: 210, tailY: 155 + 55 + 96, tailLength: 96 };
    const state = tailOrbitStateFor(thought);
    expect(state.extended).toBe(false);
    expect(state.shortLength).toBeGreaterThan(DEFAULT_SHORT_TAIL_LENGTH);
    const side = orbitTailPoint(thought, { x: 300, y: 155 }, state);
    expect(side.length).toBeCloseTo(state.shortLength);
  });
});
