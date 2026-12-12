import type { Bubble } from './types';

// Hand-drawn wobble: a few low harmonics of the angle, fixed by seed so
// the outline never shimmers between renders. Amplitude stays near 3% of
// the radius — enough to break the perfect-ellipse look, not enough to
// eat into the text area.
function wobbleScale(angle: number, wobble: number, seed: number): number {
  if (wobble <= 0) return 1;
  const amount = Math.min(1, wobble);
  return 1 + amount * (
    0.017 * Math.sin(3 * angle + seed)
    + 0.012 * Math.sin(5 * angle + seed * 1.7 + 1.3)
    + 0.007 * Math.sin(8 * angle + seed * 2.3 + 4.1)
  );
}

function bubbleWobble(bubble: Bubble): { wobble: number; seed: number } {
  let seed = bubble.wobbleSeed;
  if (seed === undefined) {
    // Derive a stable per-bubble pattern from the id so two bubbles with
    // the same wobble amount do not share an identical outline.
    let hash = 0;
    for (let i = 0; i < bubble.id.length; i++) hash = (hash * 31 + bubble.id.charCodeAt(i)) % 997;
    seed = (hash / 997) * Math.PI * 2;
  }
  return { wobble: bubble.wobble ?? 0, seed };
}

// Angular material-sheet shapes, as unit polygons: 'hex' points left and
// right like a tag, 'tag' is a rectangle with its corners cut off.
const POLYGON_VERTICES: Partial<Record<Bubble['kind'], [number, number][]>> = {
  hex: [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]],
  tag: [[1, 0.72], [0.72, 1], [-0.72, 1], [-1, 0.72], [-1, -0.72], [-0.72, -1], [0.72, -1], [1, -0.72]],
};

function polygonPoint(
  cx: number, cy: number, rx: number, ry: number,
  angle: number, vertices: [number, number][], wobble: number, seed: number,
): { x: number; y: number } {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    const [ax, ay] = vertices[i];
    const [bx, by] = vertices[(i + 1) % vertices.length];
    const ex = bx - ax;
    const ey = by - ay;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const t = (ax * ey - ay * ex) / denom;
    const s = (ax * dy - ay * dx) / denom;
    if (t > 0 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) best = t;
  }
  const scale = (Number.isFinite(best) ? best : 1) * wobbleScale(angle, wobble, seed);
  return { x: cx + rx * dx * scale, y: cy + ry * dy * scale };
}

// Shout spike radii, as ratios of the bubble body: outer (凸) is where
// the spike tips reach, inner (凹) is where the valleys sit. The two are
// independent, so tips can grow without deepening the valleys and vice
// versa. Legacy bubbles stored only the valley depth (inner = 1 - depth,
// outer fixed at 1), which this reproduces exactly.
export function shoutRadii(bubble: Bubble): { outer: number; inner: number } {
  const outer = Math.max(0.6, Math.min(1.5, bubble.shoutOuter ?? 1));
  const rawInner = bubble.shoutInner ?? (bubble.shoutDepth !== undefined ? 1 - bubble.shoutDepth : 0.7);
  // Keep the valley inside the tips so the outline can never invert.
  const inner = Math.max(0.25, Math.min(rawInner, outer - 0.05));
  return { outer, inner };
}

function shapePoint(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  kind: Bubble['kind'],
  bumps = 8,
  shoutOuter = 1,
  shoutInner = 0.7,
  wobble = 0,
  seed = 0,
): { x: number; y: number } {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const vertices = POLYGON_VERTICES[kind];
  if (vertices) return polygonPoint(cx, cy, rx, ry, angle, vertices, wobble, seed);
  if (kind === 'rounded' || kind === 'rect') {
    const exponent = kind === 'rounded' ? 4 : 12;
    const scale = wobbleScale(angle, wobble, seed);
    return {
      x: cx + rx * scale * Math.sign(cosine) * Math.pow(Math.abs(cosine), 2 / exponent),
      y: cy + ry * scale * Math.sign(sine) * Math.pow(Math.abs(sine), 2 / exponent),
    };
  }
  let scale = wobbleScale(angle, wobble, seed);
  if (kind === 'shout') {
    // Triangular spikes with per-spike length variation, like a drawn
    // burst: sharp tips, deep valleys, no two spikes quite alike.
    const phase = (angle * bumps) / (Math.PI * 2);
    const index = Math.floor(phase);
    const frac = phase - index;
    const tri = 1 - Math.abs(2 * frac - 1);
    const hash = Math.sin(index * 127.1 + 311.7) * 43758.5453;
    const vary = 0.86 + 0.3 * (hash - Math.floor(hash));
    scale *= shoutInner + (shoutOuter - shoutInner) * Math.pow(tri, 1.35) * vary;
  }
  if (kind === 'cloud') {
    // Round lobes (semicircle profile) with inward cusps, so many bumps
    // still read as soft cloud, never as spikes.
    const phase = (angle * bumps) / (Math.PI * 2);
    const frac = phase - Math.floor(phase);
    const lobe = Math.sqrt(Math.max(0, 1 - Math.pow(2 * frac - 1, 2)));
    const amp = Math.min(0.14, 1.25 / bumps);
    scale *= 1 - amp + amp * lobe;
  }
  return { x: cx + rx * cosine * scale, y: cy + ry * sine * scale };
}

function ellipseRadiusAt(rx: number, ry: number, ux: number, uy: number): number {
  return 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
}

export function defaultTailMetrics(bubble: Bubble): { tailWidth: number; tailLength: number } {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const dx = bubble.tailX - cx;
  const dy = bubble.tailY - cy;
  const distance = Math.hypot(dx, dy);
  const ux = distance > 1e-4 ? dx / distance : 0;
  const uy = distance > 1e-4 ? dy / distance : 1;
  const radius = ellipseRadiusAt(rx, ry, ux, uy);
  return {
    tailWidth: Math.max(16, Math.min(40, Math.min(rx, ry) * 0.44)),
    tailLength: Math.max(18, distance - radius),
  };
}

export type TailPoint = { x: number; y: number };

// The drawn tip of a tail. For the primary tail an explicit tailLength
// wins over the stored tail point distance, so the handle (rendered at
// this tip) always matches the outline.
export function tailTip(bubble: Bubble, tail: TailPoint = { x: bubble.tailX, y: bubble.tailY }, useStoredLength = true): TailPoint {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  let dx = tail.x - cx;
  let dy = tail.y - cy;
  let distance = Math.hypot(dx, dy);
  if (distance < 1e-4) {
    dx = 0;
    dy = 1;
    distance = 1;
  }
  const ux = dx / distance;
  const uy = dy / distance;
  const radius = ellipseRadiusAt(rx, ry, ux, uy);
  const length = useStoredLength && bubble.tailLength !== undefined
    ? Math.max(4, bubble.tailLength)
    : Math.max(4, distance - radius);
  const tipDistance = radius + length;
  return { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
}

export function effectiveTailLength(bubble: Bubble): number {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const dx = bubble.tailX - cx;
  const dy = bubble.tailY - cy;
  const distance = Math.hypot(dx, dy);
  const ux = distance > 1e-4 ? dx / distance : 0;
  const uy = distance > 1e-4 ? dy / distance : 1;
  const radius = ellipseRadiusAt(rx, ry, ux, uy);
  return bubble.tailLength !== undefined ? Math.max(4, bubble.tailLength) : Math.max(4, distance - radius);
}

// Tail point that yields the requested length along the current direction.
export function tailPointForLength(bubble: Bubble, length: number): TailPoint {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  let dx = bubble.tailX - cx;
  let dy = bubble.tailY - cy;
  let distance = Math.hypot(dx, dy);
  if (distance < 1e-4) {
    dx = 0;
    dy = 1;
    distance = 1;
  }
  const ux = dx / distance;
  const uy = dy / distance;
  const radius = ellipseRadiusAt(rx, ry, ux, uy);
  const tipDistance = radius + Math.max(4, length);
  return { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
}

type Wedge = { angle: number; delta: number; tip: TailPoint; ux: number; uy: number; length: number };

function tailWedges(bubble: Bubble): Wedge[] {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const defaults = defaultTailMetrics(bubble);
  const halfWidth = Math.max(4, Math.min(40, (bubble.tailWidth ?? defaults.tailWidth) / 2));
  const sharpness = Math.max(0, Math.min(1, bubble.tailSharpness ?? 0));
  const tails: { point: TailPoint; primary: boolean }[] = [
    { point: { x: bubble.tailX, y: bubble.tailY }, primary: true },
    ...(bubble.extraTails ?? []).map((point) => ({ point, primary: false })),
  ];
  const wedges = tails.map(({ point, primary }) => {
    const tip = tailTip(bubble, point, primary);
    const dx = tip.x - cx;
    const dy = tip.y - cy;
    const distance = Math.max(1e-4, Math.hypot(dx, dy));
    const ux = dx / distance;
    const uy = dy / distance;
    let angle = Math.atan2(uy / ry, ux / rx);
    const baseDelta = Math.max(0.06, Math.min(0.34, Math.atan2(halfWidth, distance)));
    let delta = baseDelta * (1 - 0.6 * sharpness);
    if (bubble.kind === 'rect' || bubble.kind === 'rounded') {
      // The superellipse parameter angle is not the direction angle: base
      // points taken at angle±delta cluster near a corner, so the tail
      // leans away from where it points. Place the base symmetrically
      // around the point where the tail axis exits the body instead.
      const exponent = bubble.kind === 'rounded' ? 4 : 12;
      const project = (px: number, py: number) => {
        const s = 1 / Math.pow(Math.pow(Math.abs(px) / rx, exponent) + Math.pow(Math.abs(py) / ry, exponent), 1 / exponent);
        return { x: px * s, y: py * s };
      };
      const exit = project(ux, uy);
      const offset = halfWidth * (1 - 0.6 * sharpness);
      const toParam = (p: TailPoint) => Math.atan2(
        Math.sign(p.y) * Math.pow(Math.abs(p.y) / ry, exponent / 2),
        Math.sign(p.x) * Math.pow(Math.abs(p.x) / rx, exponent / 2),
      );
      const near = (a: number) => {
        let v = a;
        while (v < angle - Math.PI) v += Math.PI * 2;
        while (v > angle + Math.PI) v -= Math.PI * 2;
        return v;
      };
      const a1 = near(toParam(project(exit.x - uy * offset, exit.y + ux * offset)));
      const a2 = near(toParam(project(exit.x + uy * offset, exit.y - ux * offset)));
      angle = (a1 + a2) / 2;
      // No minimum delta: near a side center the parameter angle moves
      // very slowly, so even 0.0005 rad would spread the base over most
      // of the side. The converted angles already give the physical width.
      delta = Math.max(1e-6, Math.min(0.6, Math.abs(a2 - a1) / 2));
    }
    return { angle, delta, tip, ux, uy, length: distance - ellipseRadiusAt(rx, ry, ux, uy) };
  });
  wedges.sort((a, b) => a.angle - b.angle);
  // Keep wedges from overlapping: shrink deltas toward their centers.
  for (let index = 0; index < wedges.length; index++) {
    const current = wedges[index];
    const next = wedges[(index + 1) % wedges.length];
    const gap = (index + 1 < wedges.length ? next.angle : next.angle + Math.PI * 2) - current.angle;
    const total = current.delta + next.delta;
    if (total > gap * 0.9 && total > 0) {
      const scale = (gap * 0.9) / total;
      current.delta *= scale;
      next.delta *= scale;
    }
  }
  return wedges;
}

// Outer line of a double frame (like 「 vs 『): the bubble body shape grown
// by a fixed gap, drawn in the same color as the frame. The tail is not
// doubled: the outer line stops where the tail exits instead of crossing
// it, so the two lines read as one double frame.
export function bubbleDoubleFramePath(bubble: Bubble, gap = 10): string {
  const rx = Math.max(1, bubble.width / 2) + gap;
  const ry = Math.max(1, bubble.height / 2) + gap;
  const cx = bubble.x + bubble.width / 2;
  const cy = bubble.y + bubble.height / 2;
  const bumps = bubble.kind==='cloud' ? (bubble.cloudBumps??9) : (bubble.shoutSpikes??16);
  const { wobble, seed } = bubbleWobble(bubble);
  const { outer: shoutOuter, inner: shoutInner } = shoutRadii(bubble);
  const pointAt = (angle: number) => shapePoint(cx, cy, rx, ry, angle, bubble.kind, bumps, shoutOuter, shoutInner, wobble, seed);
  const arc = (from: number, to: number, close: boolean) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / (Math.PI * 2) * (bubble.kind==='shout'||bubble.kind==='cloud' ? 384 : 128)));
    const points: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const point = pointAt(from + (to - from) * i / steps);
      points.push(`${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
    }
    return points.join(' ') + (close ? ' Z' : '');
  };
  if (bubble.tailHidden || bubble.thoughtTail) return arc(0, Math.PI * 2, true);
  const spans = tailWedges(bubble)
    .map((wedge) => {
      const margin = wedge.delta * 1.15 + 0.02;
      return { start: wedge.angle - margin, end: wedge.angle + margin };
    })
    .sort((a, b) => a.start - b.start);
  const segments: string[] = [];
  for (let i = 0; i < spans.length; i++) {
    const from = spans[i].end;
    const to = (i + 1 < spans.length ? spans[i + 1].start : spans[0].start + Math.PI * 2);
    if (to - from > 0.01) segments.push(arc(from, to, false));
  }
  return segments.join(' ');
}

// Thought-bubble tail: a trail of shrinking circles from the body toward
// the tail tip (the classic 心の声 / thought bubble).
export function thoughtTailCircles(bubble: Bubble): { x: number; y: number; r: number }[] {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const tip = tailTip(bubble);
  const dx = tip.x - cx;
  const dy = tip.y - cy;
  const distance = Math.max(1e-4, Math.hypot(dx, dy));
  const ux = dx / distance;
  const uy = dy / distance;
  const boundary = ellipseRadiusAt(rx, ry, ux, uy);
  let base = Math.max(8, Math.min(26, Math.min(rx, ry) * 0.3));
  // Shrink the trail to fit between the body and the tail tip when the
  // tip is close (catalog preview, short dragged tail).
  const natural = base * 0.55 + 2.24 * base * (1 + 0.66 + 0.44);
  const available = Math.max(12, distance - boundary);
  if (natural > available) base *= available / natural;
  const circles: { x: number; y: number; r: number }[] = [];
  let travelled = boundary + base * 0.55;
  for (const scale of [1, 0.66, 0.44]) {
    const r = base * scale;
    travelled += r * 1.12;
    circles.push({ x: cx + ux * travelled, y: cy + uy * travelled, r });
    travelled += r * 1.12;
  }
  return circles;
}

export function bubbleOutlinePath(bubble: Bubble): string {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const curve = Math.max(-1, Math.min(1, bubble.tailCurve ?? 0));
  const wedges = tailWedges(bubble);
  const bumps = bubble.kind==='cloud' ? (bubble.cloudBumps??9) : (bubble.shoutSpikes??16);
  const { wobble, seed } = bubbleWobble(bubble);
  const { outer: shoutOuter, inner: shoutInner } = shoutRadii(bubble);
  const pointAt = (angle: number) => shapePoint(cx, cy, rx, ry, angle, bubble.kind, bumps, shoutOuter, shoutInner, wobble, seed);
  const commands: (string | number)[] = [];

  const sideTo = (from: TailPoint, wedge: Wedge, toTip: boolean) => {
    if (Math.abs(curve) < 0.01) {
      commands.push('L', toTip ? wedge.tip.x : from.x, toTip ? wedge.tip.y : from.y);
      return;
    }
    const target = toTip ? wedge.tip : from;
    const source = toTip ? from : wedge.tip;
    const midX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const bend = curve * Math.max(8, wedge.length) * 0.45 * (toTip ? 1 : -1);
    commands.push('Q', midX - wedge.uy * bend, midY + wedge.ux * bend, target.x, target.y);
  };

  const arcTo = (fromAngle: number, toAngle: number) => {
    const span = toAngle - fromAngle;
    const steps = Math.max(2, Math.ceil(Math.abs(span) / (Math.PI * 2) * (bubble.kind==='shout'||bubble.kind==='cloud' ? 384 : 128)));
    for (let index = 1; index <= steps; index++) {
      const point = pointAt(fromAngle + span * index / steps);
      commands.push('L', point.x, point.y);
    }
  };

  if (bubble.tailHidden || bubble.thoughtTail) {
    const start = pointAt(0);
    commands.push('M', start.x, start.y);
    arcTo(0, Math.PI * 2);
    commands.push('Z');
    return commands.join(' ');
  }

  const first = wedges[0];
  const start = pointAt(first.angle - first.delta);
  commands.push('M', start.x, start.y);
  wedges.forEach((wedge, index) => {
    const baseStart = pointAt(wedge.angle - wedge.delta);
    const baseEnd = pointAt(wedge.angle + wedge.delta);
    if (index > 0) commands.push('L', baseStart.x, baseStart.y);
    sideTo(baseStart, wedge, true);
    sideTo(baseEnd, wedge, false);
    const next = wedges[(index + 1) % wedges.length];
    const nextStart = (index + 1 < wedges.length ? next.angle : next.angle + Math.PI * 2) - next.delta;
    arcTo(wedge.angle + wedge.delta, nextStart);
  });
  commands.push('Z');
  return commands.join(' ');
}

// Keep a dragged tail tip on the side it started from: crossing the
// center cannot flip the tail to the opposite side.
export function clampTailPoint(bubble: Bubble, point: TailPoint, origin?: TailPoint): TailPoint {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  let px = point.x;
  let py = point.y;
  if (origin) {
    const ox = origin.x - cx;
    const oy = origin.y - cy;
    const od = Math.hypot(ox, oy);
    if (od > 1e-4) {
      const ux = ox / od;
      const uy = oy / od;
      const minProj = ellipseRadiusAt(rx, ry, ux, uy) + 8;
      const proj = (px - cx) * ux + (py - cy) * uy;
      if (proj < minProj) {
        px += (minProj - proj) * ux;
        py += (minProj - proj) * uy;
      }
    }
  }
  const dx = px - cx;
  const dy = py - cy;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-4) return { x: cx, y: cy + ry + 12 };
  const ux = dx / distance;
  const uy = dy / distance;
  const minDistance = ellipseRadiusAt(rx, ry, ux, uy) + 8;
  if (distance >= minDistance) return { x: px, y: py };
  return { x: cx + ux * minDistance, y: cy + uy * minDistance };
}
