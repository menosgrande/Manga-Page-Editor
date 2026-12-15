import type { Bubble } from './types';

// Hand-drawn wobble: a few low harmonics of the angle, fixed by seed so
// the outline never shimmers between renders. Amplitude stays near 3% of
// the radius — enough to break the perfect-ellipse look, not enough to
// eat into the text area.
function wobbleScale(angle: number, wobble: number, seed: number): number {
  if (wobble <= 0) return 1;
  const amount = Math.min(1, wobble);
  // Seed-derived coefficients and non-integer frequencies: integer
  // harmonics with fixed weights read as a regular, mechanical ripple
  // repeated on every bubble; varying them per seed makes each outline
  // irregular in its own way, like a hand-drawn line.
  const frac = (n: number) => { const v = Math.sin(seed * n) * 43758.5453; return v - Math.floor(v); };
  return 1 + amount * (
    (0.012 + 0.01 * frac(12.9898)) * Math.sin((2.6 + frac(3.7)) * angle + seed)
    + (0.007 + 0.009 * frac(78.233)) * Math.sin((4.2 + 1.4 * frac(5.3)) * angle + seed * 1.7 + 1.3)
    + (0.003 + 0.006 * frac(37.719)) * Math.sin((6.8 + 2.2 * frac(9.1)) * angle + seed * 2.3 + 4.1)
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
  // A perfect ellipse reads as pasted on; a drawn bubble's outline
  // wavers slightly. Catalog bubbles carry their own wobble, but
  // imported/hand-made ones default to a gentle hand-drawn waviness.
  return { wobble: bubble.wobble ?? 0.5, seed };
}

// Angular material-sheet shapes, as unit polygons: 'hex' points left and
// right like a tag, 'tag' is a rectangle with its corners cut off.
const POLYGON_VERTICES: Partial<Record<Bubble['kind'], [number, number][]>> = {
  hex: [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]],
  tag: [[1, 0.72], [0.72, 1], [-0.72, 1], [-1, 0.72], [-1, -0.72], [-0.72, -1], [0.72, -1], [1, -0.72]],
};

/** Default bluntness for bubbles that do not carry one: a little
 * blunter than the original pointy outlines, for body and tail alike. */
export const DEFAULT_BLUNTNESS = 0.35;

/** Tails default a little blunter than the body: a drawn manga tail is
 * a short, wide-based wedge, not a needle, but the tip still keeps a
 * slight acute angle. The wider base (see tailWedges) is what keeps it
 * from reading as a spike. */
export const DEFAULT_TAIL_BLUNTNESS = 0.45;

export function bubbleBluntness(bubble: Bubble): number {
  return Math.max(0, Math.min(1, bubble.bluntness ?? DEFAULT_BLUNTNESS));
}

export function tailBluntness(bubble: Bubble): number {
  return Math.max(0, Math.min(1, bubble.tailBluntness ?? DEFAULT_TAIL_BLUNTNESS));
}

// Trembling-voice wave: a fine, regular ripple around the outline,
// distinct from the low-harmonic hand-drawn wobble.
function waveScale(angle: number, wave: boolean, seed: number): number {
  if (!wave) return 1;
  return 1 + 0.011 * Math.sin(30 * angle + seed * 3.1) + 0.004 * Math.sin(47 * angle + seed);
}

function polygonPoint(
  cx: number, cy: number, rx: number, ry: number,
  angle: number, vertices: [number, number][], wobble: number, seed: number,
  bluntness = DEFAULT_BLUNTNESS,
  wave = false,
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
  const scale = (Number.isFinite(best) ? best : 1) * wobbleScale(angle, wobble, seed) * waveScale(angle, wave, seed);
  const px = cx + rx * dx * scale;
  const py = cy + ry * dy * scale;
  // Bluntness pulls the polygon toward the ellipse, rounding its corners
  // (the hex/tag points) instead of leaving them sharp.
  const blend = bluntness * 0.55;
  if (blend <= 0) return { x: px, y: py };
  const wob = wobbleScale(angle, wobble, seed) * waveScale(angle, wave, seed);
  return {
    x: px + (cx + rx * dx * wob - px) * blend,
    y: py + (cy + ry * dy * wob - py) * blend,
  };
}

// Shout spike radii, as ratios of the bubble body: outer (凸) is where
// the spike tips reach, inner (凹) is where the valleys sit. The two are
// independent, so tips can grow without deepening the valleys and vice
// versa. Legacy bubbles stored only the valley depth (inner = 1 - depth,
// outer fixed at 1), which this reproduces exactly.
export function shoutRadii(bubble: Bubble): { outer: number; inner: number } {
  const outer = Math.max(0.6, Math.min(1.5, bubble.shoutOuter ?? 1));
  const rawInner = bubble.shoutInner ?? (bubble.shoutDepth !== undefined ? 1 - bubble.shoutDepth : 0.75);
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
  shoutInner = 0.75,
  wobble = 0,
  seed = 0,
  bluntness = DEFAULT_BLUNTNESS,
  wave = false,
): { x: number; y: number } {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const vertices = POLYGON_VERTICES[kind];
  if (vertices) return polygonPoint(cx, cy, rx, ry, angle, vertices, wobble, seed, bluntness, wave);
  if (kind === 'rounded' || kind === 'rect') {
    // Bluntness lowers the superellipse exponent: corners round off
    // instead of meeting at a sharp angle.
    const exponent = kind === 'rounded' ? 4 - 1.2 * bluntness : 12 - 7 * bluntness;
    const scale = wobbleScale(angle, wobble, seed) * waveScale(angle, wave, seed);
    return {
      x: cx + rx * scale * Math.sign(cosine) * Math.pow(Math.abs(cosine), 2 / exponent),
      y: cy + ry * scale * Math.sign(sine) * Math.pow(Math.abs(sine), 2 / exponent),
    };
  }
  let scale = wobbleScale(angle, wobble, seed) * waveScale(angle, wave, seed);
  if (kind === 'shout') {
    // Triangular spikes with per-spike length variation, like a drawn
    // burst: sharp tips, deep valleys, no two spikes quite alike.
    const phase = (angle * bumps) / (Math.PI * 2);
    const index = Math.floor(phase);
    const frac = phase - index;
    const tri = 1 - Math.abs(2 * frac - 1);
    const hash = Math.sin(index * 127.1 + 311.7) * 43758.5453;
    const vary = 0.86 + 0.3 * (hash - Math.floor(hash));
    scale *= shoutInner + (shoutOuter - shoutInner) * Math.pow(tri, 1.35 - 0.55 * bluntness) * vary;
  }
  if (kind === 'cloud') {
    // Round lobes (semicircle profile) with inward cusps, so many bumps
    // still read as soft cloud, never as spikes.
    const phase = (angle * bumps) / (Math.PI * 2);
    const index = Math.floor(phase);
    const frac = phase - index;
    const lobe = Math.sqrt(Math.max(0, 1 - Math.pow(2 * frac - 1, 2)));
    // Lobes vary in height like a hand-drawn cloud; identical lobes
    // read as a machine-made caterpillar.
    const hash = Math.sin(index * 91.7 + seed * 13.3) * 43758.5453;
    const vary = 0.72 + 0.55 * (hash - Math.floor(hash));
    const amp = Math.min(0.14, 1.25 / bumps) * (1 - 0.45 * bluntness) * vary;
    scale *= 1 - amp + amp * lobe;
  }
  // Bluntness raises the superellipse exponent above the ellipse's 2:
  // the sides fill out and the poles stop coming to a point.
  const exponent = 1.55 + 2.9 * bluntness;
  const px = Math.sign(cosine) * Math.pow(Math.abs(cosine), 2 / exponent);
  const py = Math.sign(sine) * Math.pow(Math.abs(sine), 2 / exponent);
  return { x: cx + rx * px * scale, y: cy + ry * py * scale };
}

function ellipseRadiusAt(rx: number, ry: number, ux: number, uy: number): number {
  return 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
}

/**
 * Longest a tail (トゲ) may get, relative to the bubble body. A manga
 * tail is a short triangle that only indicates the speaker's direction;
 * letting it reach all the way to the speaker's mouth turns it into a
 * long needle across the panel (the stored tip can sit far away when
 * three people stand in a row, or after the bubble is moved). The drawn
 * tip therefore stops at this length while keeping its direction, so
 * no stored data, drag, or numeric input can stretch it further.
 * Thought-bubble circle trails read fine longer, so they get more room.
 */
export function maxTailLength(bubble: Bubble): number {
  const minSide = Math.min(bubble.width, bubble.height);
  return bubble.thoughtTail
    ? Math.max(40, Math.min(130, minSide * 0.7))
    : Math.max(24, Math.min(240, minSide * 1.4));
}

function clampTailLength(bubble: Bubble, length: number): number {
  return Math.max(4, Math.min(maxTailLength(bubble), length));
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
    tailWidth: Math.max(8, Math.min(16, Math.min(rx, ry) * 0.26)),
    tailLength: clampTailLength(bubble, Math.max(14, distance - radius)),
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
  const length = clampTailLength(bubble, useStoredLength && bubble.tailLength !== undefined
    ? bubble.tailLength
    : distance - radius);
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
  return clampTailLength(bubble, bubble.tailLength !== undefined ? bubble.tailLength : distance - radius);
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
  const tipDistance = radius + clampTailLength(bubble, length);
  return { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
}

/** Re-aim a bubble's tails after its body moved or resized, keeping each
 * tail's drawn length (and, via the stored tip in `after`, its direction)
 * instead of letting the length stretch or shrink with the body: typing
 * shorter dialogue used to shrink the body around a fixed tip and leave
 * a long needle, and a long drag back toward the speaker maxed the tail
 * out. A fixed tip (tailFixed) stays exactly where it was. */
export function preserveTailLengths(before: Bubble, after: Bubble): Bubble {
  if (before.tailFixed || after.tailHidden) return after;
  const lengthOf = (bubble: Bubble, tail: TailPoint, primary: boolean) => {
    const rx = Math.max(1, bubble.width / 2);
    const ry = Math.max(1, bubble.height / 2);
    const dx = tail.x - (bubble.x + rx);
    const dy = tail.y - (bubble.y + ry);
    const distance = Math.hypot(dx, dy);
    const radius = distance > 1e-4
      ? ellipseRadiusAt(rx, ry, dx / distance, dy / distance)
      : Math.min(rx, ry);
    return clampTailLength(bubble, primary && bubble.tailLength !== undefined
      ? bubble.tailLength
      : distance - radius);
  };
  const place = (tail: TailPoint, length: number): TailPoint => {
    const rx = Math.max(1, after.width / 2);
    const ry = Math.max(1, after.height / 2);
    const cx = after.x + rx;
    const cy = after.y + ry;
    let dx = tail.x - cx;
    let dy = tail.y - cy;
    let distance = Math.hypot(dx, dy);
    if (distance < 1e-4) { dx = 0; dy = 1; distance = 1; }
    const ux = dx / distance;
    const uy = dy / distance;
    const tipDistance = ellipseRadiusAt(rx, ry, ux, uy) + clampTailLength(after, length);
    return { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
  };
  const tip = place(
    { x: after.tailX, y: after.tailY },
    lengthOf(before, { x: before.tailX, y: before.tailY }, true),
  );
  const extraTails = after.extraTails?.map((tail, index) => {
    const origin = before.extraTails?.[index];
    if (!origin) return tail;
    const placed = place(tail, lengthOf(before, origin, false));
    return { ...tail, ...placed };
  });
  return { ...after, tailX: tip.x, tailY: tip.y, tailLength: undefined, extraTails };
}

type Wedge = {
  /** Base (つけ根) center angle, including the user's base offset. */
  angle: number;
  /** Tail axis angle (where the tip direction exits the body). */
  baseAngle0: number;
  delta: number;
  /** Outline junction angles where the tail sides meet the body. The
   * arc between them is replaced by the two tail sides, so it must
   * always contain the tail axis: if the base slides sideways and the
   * removed arc no longer straddles the axis, the kept outline bulges
   * into the tail and the shape folds over into a self-intersecting
   * π-like outline. Shifting the base therefore widens the removed
   * arc on the shifted side instead of moving both junctions. */
  startAngle: number;
  endAngle: number;
  tip: TailPoint; ux: number; uy: number; length: number; tailIndex: number;
};

/** How far the tail base may slide along the outline from the tail axis. */
export const TAIL_BASE_MAX = 0.7;

function tailWedges(bubble: Bubble): Wedge[] {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const defaults = defaultTailMetrics(bubble);
  // Tail bluntness widens the base, opening the tip angle; the legacy
  // sharpness setting still narrows it from there.
  const halfWidth = Math.min(54, Math.max(4, Math.min(40, (bubble.tailWidth ?? defaults.tailWidth) / 2)) * (1 + 0.25 * tailBluntness(bubble)));
  const sharpness = Math.max(0, Math.min(1, bubble.tailSharpness ?? 0));
  const tails: { point: TailPoint; primary: boolean; tailIndex: number; baseOffset: number }[] = [
    { point: { x: bubble.tailX, y: bubble.tailY }, primary: true, tailIndex: -1, baseOffset: bubble.tailBaseAngle ?? 0 },
    ...(bubble.extraTails ?? []).map((point, index) => ({ point, primary: false, tailIndex: index, baseOffset: point.baseAngle ?? 0 })),
  ];
  const wedges = tails.map(({ point, primary, tailIndex, baseOffset }) => {
    const tip = tailTip(bubble, point, primary);
    const dx = tip.x - cx;
    const dy = tip.y - cy;
    const distance = Math.max(1e-4, Math.hypot(dx, dy));
    const ux = dx / distance;
    const uy = dy / distance;
    let angle = Math.atan2(uy / ry, ux / rx);
    // Base half-width in outline-angle terms: divide by how fast the
    // outline point moves per radian at this angle, so the physical
    // base width stays at tailWidth. (Dividing by the tip distance
    // instead made the base shrink as the tail grew — a tall bubble
    // with a long tail got a needle on a pinhead base.)
    const tangentScale = Math.max(1, Math.hypot(rx * Math.sin(angle), ry * Math.cos(angle)));
    const baseDelta = Math.max(0.02, Math.min(0.42, halfWidth / tangentScale));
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
    const offset = Math.max(-TAIL_BASE_MAX, Math.min(TAIL_BASE_MAX, baseOffset));
    // A wide base slid far sideways folds over the body outline: the
    // removed arc grows on the shifted side while the tail side back to
    // the tip cuts across the kept outline. Narrow the base as it
    // slides so the wedge stays a wedge at any offset.
    delta *= 1 - 0.6 * Math.min(1, Math.abs(offset) / TAIL_BASE_MAX);
    return {
      angle: angle + offset,
      baseAngle0: angle,
      delta,
      startAngle: angle - delta + Math.min(0, offset),
      endAngle: angle + delta + Math.max(0, offset),
      tip, ux, uy, length: distance - ellipseRadiusAt(rx, ry, ux, uy), tailIndex,
    };
  });
  wedges.sort((a, b) => a.startAngle - b.startAngle);
  // Keep wedges from overlapping: shrink the removed arcs toward the
  // tail axis (never past it, or the outline folds over again).
  for (let index = 0; index < wedges.length; index++) {
    const current = wedges[index];
    const next = wedges[(index + 1) % wedges.length];
    const nextStart = index + 1 < wedges.length ? next.startAngle : next.startAngle + Math.PI * 2;
    if (current.endAngle > nextStart - 0.04) {
      const limit = nextStart - 0.04;
      current.endAngle = Math.max(current.baseAngle0 + 0.01, Math.min(current.endAngle, limit));
      if (index + 1 < wedges.length) {
        next.startAngle = Math.min(next.baseAngle0 - 0.01, Math.max(next.startAngle, current.endAngle + 0.04));
      }
    }
  }
  return wedges;
}


/** Cloud lobes sized to the body: a fixed bump count stretches each
 * lobe into a long sausage segment on a tall vertical bubble (the
 * classic 心の声 shape), so the default count follows the perimeter
 * and keeps lobes roughly round at any aspect. */
export function defaultCloudBumps(bubble: Bubble): number {
  const perimeter = Math.PI * (bubble.width + bubble.height) / 2;
  return Math.max(7, Math.min(18, Math.round(perimeter / 48)));
}

function bodyPointAt(bubble: Bubble): (angle: number) => TailPoint {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const bumps = bubble.kind === 'cloud' ? (bubble.cloudBumps ?? defaultCloudBumps(bubble)) : (bubble.shoutSpikes ?? 16);
  const { wobble, seed } = bubbleWobble(bubble);
  const { outer: shoutOuter, inner: shoutInner } = shoutRadii(bubble);
  return (angle) => shapePoint(cx, cy, rx, ry, angle, bubble.kind, bumps, shoutOuter, shoutInner, wobble, seed, bubbleBluntness(bubble), bubble.strokeStyle === 'wavy');
}

/** Center of a tail's base (つけ根) on the bubble outline: where the
 * draggable base handle sits. tailIndex -1 is the primary tail. */
export function tailBasePoint(bubble: Bubble, tailIndex = -1): TailPoint {
  const wedge = tailWedges(bubble).find((w) => w.tailIndex === tailIndex) ?? tailWedges(bubble)[0];
  return bodyPointAt(bubble)(wedge.angle);
}

/** Base offset that puts the tail base nearest the given point on the
 * outline (for dragging the base handle around the bubble). */
export function tailBaseOffsetForPoint(bubble: Bubble, point: TailPoint, tailIndex = -1): number {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const wedge = tailWedges(bubble).find((w) => w.tailIndex === tailIndex);
  if (!wedge) return 0;
  const paramAngle = Math.atan2((point.y - cy) / ry, (point.x - cx) / rx);
  let offset = paramAngle - wedge.baseAngle0;
  while (offset > Math.PI) offset -= Math.PI * 2;
  while (offset < -Math.PI) offset += Math.PI * 2;
  return Math.max(-TAIL_BASE_MAX, Math.min(TAIL_BASE_MAX, offset));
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
  const bumps = bubble.kind==='cloud' ? (bubble.cloudBumps??defaultCloudBumps(bubble)) : (bubble.shoutSpikes??16);
  const { wobble, seed } = bubbleWobble(bubble);
  const { outer: shoutOuter, inner: shoutInner } = shoutRadii(bubble);
  const pointAt = (angle: number) => shapePoint(cx, cy, rx, ry, angle, bubble.kind, bumps, shoutOuter, shoutInner, wobble, seed, bubbleBluntness(bubble), bubble.strokeStyle === 'wavy');
  const arc = (from: number, to: number, close: boolean) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / (Math.PI * 2) * (bubble.kind==='shout'||bubble.kind==='cloud'||bubble.strokeStyle==='wavy' ? 384 : 128)));
    const points: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const point = pointAt(from + (to - from) * i / steps);
      points.push(`${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
    }
    return points.join(' ') + (close ? ' Z' : '');
  };
  if (bubble.tailHidden || bubble.thoughtTail) return arc(0, Math.PI * 2, true);
  const spans = tailWedges(bubble)
    .map((wedge) => ({ start: wedge.startAngle - 0.03, end: wedge.endAngle + 0.03 }))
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
  const bumps = bubble.kind==='cloud' ? (bubble.cloudBumps??defaultCloudBumps(bubble)) : (bubble.shoutSpikes??16);
  const { wobble, seed } = bubbleWobble(bubble);
  const { outer: shoutOuter, inner: shoutInner } = shoutRadii(bubble);
  const pointAt = (angle: number) => shapePoint(cx, cy, rx, ry, angle, bubble.kind, bumps, shoutOuter, shoutInner, wobble, seed, bubbleBluntness(bubble), bubble.strokeStyle === 'wavy');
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
    // Cap the bow: proportional to length alone, a long tail with full
    // curve bent so far the sides crossed the body.
    const bend = curve * Math.min(22, Math.max(6, wedge.length) * 0.35) * (toTip ? 1 : -1);
    commands.push('Q', midX - wedge.uy * bend, midY + wedge.ux * bend, target.x, target.y);
  };

  const arcTo = (fromAngle: number, toAngle: number) => {
    const span = toAngle - fromAngle;
    const steps = Math.max(2, Math.ceil(Math.abs(span) / (Math.PI * 2) * (bubble.kind==='shout'||bubble.kind==='cloud'||bubble.strokeStyle==='wavy' ? 384 : 128)));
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
  const start = pointAt(first.startAngle);
  commands.push('M', start.x, start.y);
  wedges.forEach((wedge, index) => {
    const baseStart = pointAt(wedge.startAngle);
    const baseEnd = pointAt(wedge.endAngle);
    if (index > 0) commands.push('L', baseStart.x, baseStart.y);
    sideTo(baseStart, wedge, true);
    sideTo(baseEnd, wedge, false);
    const next = wedges[(index + 1) % wedges.length];
    const nextStart = index + 1 < wedges.length ? next.startAngle : next.startAngle + Math.PI * 2;
    arcTo(wedge.endAngle, nextStart);
  });
  commands.push('Z');
  return commands.join(' ');
}

// Keep a dragged tail tip on the side it started from: crossing the
// center cannot flip the tail to the opposite side, and dragging far
// away stops at the maximum tail length instead of stretching a needle
// across the panel.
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
  const radius = ellipseRadiusAt(rx, ry, ux, uy);
  const minDistance = radius + 8;
  const maxDistance = radius + maxTailLength(bubble);
  const clamped = Math.max(minDistance, Math.min(maxDistance, distance));
  if (clamped === distance) return { x: px, y: py };
  return { x: cx + ux * clamped, y: cy + uy * clamped };
}

/**
 * Orbit tail drag (クルクル＋境界スナップ): dragging the tail tip
 * normally only rotates the tail around the outline — the length stays
 * at its short default so it never stretches by accident. Only when
 * the pointer is dragged past a boundary outside the bubble does the
 * state snap (like a Windows window snap) into "extended", where the
 * length follows the pointer; bringing the pointer back inside snaps
 * it short again. The extend and retract boundaries differ
 * (hysteresis) so the state does not flicker near the boundary.
 */
export type TailOrbitState = {
  extended: boolean;
  /** Length kept while orbiting / returned to on retract. */
  shortLength: number;
  /** Last drag direction, kept when the pointer crosses the center. */
  direction: TailPoint;
};

/** Length a tail returns to when it snaps back from extended. */
export const DEFAULT_SHORT_TAIL_LENGTH = 14;
/** Tails at most this long count as "short" and keep their length. */
const SHORT_TAIL_MAX = 28;

function tailLengthOf(bubble: Bubble, tailIndex: number): number {
  if (tailIndex < 0) return effectiveTailLength(bubble);
  const tail = bubble.extraTails?.[tailIndex];
  if (!tail) return DEFAULT_SHORT_TAIL_LENGTH;
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const dx = tail.x - (bubble.x + rx);
  const dy = tail.y - (bubble.y + ry);
  const distance = Math.hypot(dx, dy);
  const radius = distance > 1e-4
    ? ellipseRadiusAt(rx, ry, dx / distance, dy / distance)
    : Math.min(rx, ry);
  return clampTailLength(bubble, distance - radius);
}

/** How far past the short tip the pointer must go to snap extended. */
export function tailOrbitExtendMargin(bubble: Bubble): number {
  return Math.max(22, Math.min(40, Math.min(bubble.width, bubble.height) * 0.22));
}

/** Pointer must come back within this of the short tip to snap short. */
const TAIL_ORBIT_RETRACT_MARGIN = 6;

export function tailOrbitStateFor(bubble: Bubble, tailIndex = -1): TailOrbitState {
  const current = tailLengthOf(bubble, tailIndex);
  // A thought bubble's circle trail is long by design; its current
  // length is the baseline instead of the wedge short default.
  const shortLength = bubble.thoughtTail || current <= SHORT_TAIL_MAX
    ? current
    : DEFAULT_SHORT_TAIL_LENGTH;
  const tip = tailIndex < 0
    ? tailTip(bubble)
    : tailTip(bubble, bubble.extraTails?.[tailIndex] ?? { x: bubble.tailX, y: bubble.tailY }, false);
  const dx = tip.x - (bubble.x + bubble.width / 2);
  const dy = tip.y - (bubble.y + bubble.height / 2);
  const distance = Math.hypot(dx, dy);
  return {
    extended: current > shortLength + 4,
    shortLength,
    direction: distance > 1e-4 ? { x: dx / distance, y: dy / distance } : { x: 0, y: 1 },
  };
}

export type TailOrbitResult = {
  point: TailPoint;
  extended: boolean;
  /** True on the move where the state snapped extended/short. */
  snapped: boolean;
  length: number;
  direction: TailPoint;
};

export function orbitTailPoint(bubble: Bubble, pointer: TailPoint, state: TailOrbitState): TailOrbitResult {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const dx = pointer.x - cx;
  const dy = pointer.y - cy;
  const distance = Math.hypot(dx, dy);
  // Near the center the angle is meaningless; keep the last direction
  // instead of letting the tail spin wildly.
  const direction = distance >= 6
    ? { x: dx / distance, y: dy / distance }
    : state.direction;
  const radius = ellipseRadiusAt(rx, ry, direction.x, direction.y);
  const beyond = distance - radius;
  let extended = state.extended;
  let snapped = false;
  if (!extended && beyond > state.shortLength + tailOrbitExtendMargin(bubble)) {
    extended = true;
    snapped = true;
  } else if (extended && beyond < state.shortLength + TAIL_ORBIT_RETRACT_MARGIN) {
    extended = false;
    snapped = true;
  }
  const length = extended
    ? clampTailLength(bubble, Math.max(state.shortLength, beyond))
    : state.shortLength;
  const tipDistance = radius + length;
  return {
    point: { x: cx + direction.x * tipDistance, y: cy + direction.y * tipDistance },
    extended,
    snapped,
    length,
    direction,
  };
}

/** Dashed boundary shown while dragging: crossing it snaps extended. */
export function tailOrbitBoundary(bubble: Bubble, state: TailOrbitState): { cx: number; cy: number; rx: number; ry: number } {
  const grow = state.shortLength + tailOrbitExtendMargin(bubble);
  return {
    cx: bubble.x + bubble.width / 2,
    cy: bubble.y + bubble.height / 2,
    rx: Math.max(1, bubble.width / 2) + grow,
    ry: Math.max(1, bubble.height / 2) + grow,
  };
}
