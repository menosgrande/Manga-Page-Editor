import type { EffectItem } from './types';

// Effect lines (効果線): concentration lines (集中線) radiating from a
// center with a clear middle, and speed lines (流線) running parallel
// across the box. Generation is deterministic per effect (seeded), so
// the pattern never shimmers between renders or exports; the seed is
// stored on the item and can be re-rolled from the inspector.

export type EffectLine = { x1: number; y1: number; x2: number; y2: number; width: number; cx?: number; cy?: number };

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
    // Off-center focus: a geometrically exact center reads as computed.
    // The seed shifts the focus inside the box, toward where a face or
    // the climax would sit, and re-rolling moves it.
    const fx = cx + (random() - 0.5) * effect.width * 0.34;
    const fy = cy + (random() - 0.5) * effect.height * 0.34;
    // Bundles and blanks: lines gather into a handful of clusters with
    // empty sectors between them, instead of covering every direction
    // evenly. Hand-drawn concentration lines never go all the way round
    // at equal density.
    const clusterCount = Math.max(4, Math.round(density / 5));
    const clusters = Array.from({ length: clusterCount }, () => random() * Math.PI * 2);
    for (let i = 0; i < density; i++) {
      const center = clusters[i % clusterCount];
      const angle = center + (random() + random() - 1) * 0.3;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const radius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
      // Ragged stopping: inner ends scatter widely so the clear middle
      // has no clean elliptical rim, and many lines stop well short of
      // the box edge (partial coverage by default).
      const inner = radius * innerRatio * (0.45 + random() * 0.95);
      const outer = Math.max(inner + radius * 0.18, radius * (0.7 + random() * 0.65));
      const x1 = fx + ux * inner;
      const y1 = fy + uy * inner;
      const x2 = fx + ux * outer;
      const y2 = fy + uy * outer;
      // Slight bend: the control point sits off the straight chord, so
      // lines bow a little instead of looking ruled.
      const bend = (random() - 0.5) * (outer - inner) * 0.09;
      lines.push({
        x1, y1, x2, y2,
        cx: (x1 + x2) / 2 - uy * bend,
        cy: (y1 + y2) / 2 + ux * bend,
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
