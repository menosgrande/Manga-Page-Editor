import type { Point } from './types';

const cross = (a: Point, b: Point, p: Point) =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

const intersection = (s: Point, e: Point, a: Point, b: Point): Point => {
  const dx1 = e.x - s.x, dy1 = e.y - s.y, dx2 = b.x - a.x, dy2 = b.y - a.y;
  const den = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(den) < 1e-8) return e;
  const t = ((a.x - s.x) * dy2 - (a.y - s.y) * dx2) / den;
  return { x: s.x + t * dx1, y: s.y + t * dy1 };
};

// Clips a polygon to one side of an infinite line without rasterizing it.
export function clipPolygon(poly: Point[], a: Point, b: Point, keepPositive: boolean): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const s = poly[i], e = poly[(i + 1) % poly.length];
    const cs = cross(a, b, s), ce = cross(a, b, e);
    const insideS = keepPositive ? cs >= -1e-6 : cs <= 1e-6;
    const insideE = keepPositive ? ce >= -1e-6 : ce <= 1e-6;
    if (insideS && insideE) out.push(e);
    else if (insideS && !insideE) out.push(intersection(s, e, a, b));
    else if (!insideS && insideE) { out.push(intersection(s, e, a, b)); out.push(e); }
  }
  return out.filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 0.5);
}

export const polygonArea = (p: Point[]) =>
  Math.abs(p.reduce((sum, a, i) => {
    const b = p[(i + 1) % p.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0) / 2);

export const pointsToPath = (p: Point[]) =>
  p.length ? `M ${p.map(v => `${v.x} ${v.y}`).join(' L ')} Z` : '';

export const SPLIT_SNAP_THRESHOLD_DEG = 6;

export type SnappedSplitLine = { end: Point; snapped: 'horizontal' | 'vertical' | null };

// Snaps a split-line drag to exactly horizontal or vertical when its angle
// is within the threshold of an axis, so hand-drawn panel divisions come out
// clean without forbidding intentional diagonal cuts.
export function snapSplitLine(start: Point, end: Point, thresholdDeg = SPLIT_SNAP_THRESHOLD_DEG): SnappedSplitLine {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 1e-9) return { end, snapped: null };
  const angleFromHorizontal = Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI;
  if (angleFromHorizontal <= thresholdDeg) return { end: { x: end.x, y: start.y }, snapped: 'horizontal' };
  if (angleFromHorizontal >= 90 - thresholdDeg) return { end: { x: start.x, y: end.y }, snapped: 'vertical' };
  return { end, snapped: null };
}
