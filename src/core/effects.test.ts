import { describe, expect, it } from 'vitest';
import { effectLines } from './effects';
import type { EffectItem } from './types';

const base: EffectItem = {
  id: 'effect-1', kind: 'concentration',
  x: 100, y: 100, width: 400, height: 300, panelId: null,
  density: 60, innerRadius: 0.32, seed: 1,
};

describe('effectLines', () => {
  it('generates concentration lines radiating from a clear center', () => {
    const lines = effectLines(base);
    expect(lines).toHaveLength(60);
    const cx = 300;
    const cy = 250;
    for (const line of lines) {
      const inner = Math.hypot(line.x1 - cx, line.y1 - cy);
      const outer = Math.hypot(line.x2 - cx, line.y2 - cy);
      expect(outer).toBeGreaterThan(inner);
      // Nothing crosses the clear middle.
      expect(inner).toBeGreaterThan(4);
    }
  });

  it('is deterministic for the same seed and changes when re-rolled', () => {
    expect(effectLines(base)).toEqual(effectLines({ ...base }));
    expect(effectLines({ ...base, seed: 2 })).not.toEqual(effectLines(base));
  });

  it('generates parallel speed lines along the angle', () => {
    const lines = effectLines({ ...base, kind: 'speed', angle: 0, density: 40 });
    expect(lines).toHaveLength(40);
    for (const line of lines) {
      expect(line.y2).toBeCloseTo(line.y1, 6);
      expect(line.x2).toBeGreaterThan(line.x1);
    }
    const vertical = effectLines({ ...base, kind: 'speed', angle: 90, density: 10 });
    for (const line of vertical) {
      expect(line.x2).toBeCloseTo(line.x1, 6);
      expect(line.y2).toBeGreaterThan(line.y1);
    }
  });

  it('varies line length and width widely (hand-drawn jitter)', () => {
    const lines = effectLines({ ...base, density: 80, lineWidth: 2 });
    const lengths = lines.map(l => Math.hypot(l.x2 - l.x1, l.y2 - l.y1));
    const widths = lines.map(l => l.width);
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeGreaterThan(2);
    expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(3);
    const speed = effectLines({ ...base, kind: 'speed', density: 80, lineWidth: 2 });
    const sl = speed.map(l => Math.hypot(l.x2 - l.x1, l.y2 - l.y1));
    expect(Math.max(...sl) / Math.min(...sl)).toBeGreaterThan(3);
  });

  it('clusters with blank sectors, ragged stops and slight bends', () => {
    const lines = effectLines({ ...base, density: 80, innerRadius: 0.5 });
    // Every concentration line carries a bend control point off its chord.
    const bends = lines.map(l => {
      const mx = (l.x1 + l.x2) / 2, my = (l.y1 + l.y2) / 2;
      return Math.hypot((l.cx ?? mx) - mx, (l.cy ?? my) - my);
    });
    expect(Math.max(...bends)).toBeGreaterThan(2);
    // Inner stopping distances scatter widely (no clean elliptical rim).
    const inners = lines.map(l => Math.hypot(l.x1 - 300, l.y1 - 250));
    expect(Math.max(...inners) / Math.min(...inners)).toBeGreaterThan(1.8);
    // Angular coverage has a real blank sector.
    const angles = lines.map(l => Math.atan2(l.y1 - 250, l.x1 - 300)).sort((a, b) => a - b);
    let maxGap = 0;
    for (let i = 0; i < angles.length; i++) {
      const next = angles[(i + 1) % angles.length] + (i === angles.length - 1 ? Math.PI * 2 : 0);
      maxGap = Math.max(maxGap, next - angles[i]);
    }
    expect(maxGap).toBeGreaterThan(0.35);
  });

  it('clamps density to a sane range', () => {
    expect(effectLines({ ...base, density: 10000 })).toHaveLength(240);
    expect(effectLines({ ...base, density: 1 })).toHaveLength(4);
  });
});
