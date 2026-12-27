import type { EffectItem } from './types';

// Effect lines (効果線): concentration lines (集中線) radiating from a
// center with a clear middle, and speed lines (流線) running parallel
// across the box. Generation is deterministic per effect (seeded), so
// the pattern never shimmers between renders or exports; the seed is
// stored on the item and can be re-rolled from the inspector.

export type EffectLine = { x1: number; y1: number; x2: number; y2: number; width: number };

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rng(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function effectLines(effect: EffectItem): EffectLine[] {
  const random = rng(hashSeed(effect.id) ^ Math.round((effect.seed ?? 0) * 100000));
  const density = Math.max(4, Math.min(240, Math.round(effect.density ?? 60)));
  const baseWidth = Math.max(0.5, Math.min(12, effect.lineWidth ?? 2));
  const cx = effect.x + effect.width / 2;
  const cy = effect.y + effect.height / 2;
  const lines: EffectLine[] = [];

  if (effect.kind === 'concentration') {
    const innerRatio = Math.max(0.02, Math.min(0.9, effect.innerRadius ?? 0.32));
    const rx = effect.width / 2;
    const ry = effect.height / 2;
    for (let i = 0; i < density; i++) {
      // Clustered spacing: jitter wider than one slot leaves real gaps
      // and bunches, the way hand-drawn lines gather instead of
      // marching at equal angles (the computed look).
      const angle = (i / density) * Math.PI * 2 + (random() - 0.5) * (Math.PI * 2 / density) * 2.2;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      // Ellipse radius in this direction; lines start at the clear
      // center's edge (with jitter) and run past the box edge, where
      // the panel/rect clip cuts them.
      const radius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
      const inner = radius * innerRatio * (0.72 + random() * 0.68);
      const outer = radius * (0.78 + random() * 0.55);
      lines.push({
        x1: cx + ux * inner,
        y1: cy + uy * inner,
        x2: cx + ux * outer,
        y2: cy + uy * outer,
        width: baseWidth * (random() < 0.12 ? 1.1 + random() * 0.9 : 0.25 + random() * 0.75),
      });
    }
    return lines;
  }

  // Speed lines: parallel streaks along `angle` degrees, spread across
  // the box's perpendicular extent with varied lengths and gaps.
  const angle = ((effect.angle ?? 0) * Math.PI) / 180;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const px = -uy;
  const py = ux;
  const halfAlong = (Math.abs(ux) * effect.width + Math.abs(uy) * effect.height) / 2;
  const halfAcross = (Math.abs(px) * effect.width + Math.abs(py) * effect.height) / 2;
  for (let i = 0; i < density; i++) {
    const across = -halfAcross + (2 * halfAcross * (i + (random() - 0.5) * 2.4)) / density;
    const length = halfAlong * 2 * (0.16 + random() * 0.84);
    const startAlong = -halfAlong + random() * Math.max(0, halfAlong * 2 - length);
    const sx = cx + px * across + ux * startAlong;
    const sy = cy + py * across + uy * startAlong;
    lines.push({
      x1: sx,
      y1: sy,
      x2: sx + ux * length,
      y2: sy + uy * length,
      width: baseWidth * (random() < 0.12 ? 1.2 + random() * 1.0 : 0.3 + random() * 0.8),
    });
  }
  return lines;
}

export const EFFECT_LABELS: Record<EffectItem['kind'], string> = {
  concentration: '集中線',
  speed: '流線',
};
