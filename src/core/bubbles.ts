import type { Bubble } from './types';

function shapePoint(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  kind: Bubble['kind'],
  bumps = 8,
): { x: number; y: number } {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  if (kind === 'rounded' || kind === 'rect') {
    const exponent = kind === 'rounded' ? 4 : 12;
    return {
      x: cx + rx * Math.sign(cosine) * Math.pow(Math.abs(cosine), 2 / exponent),
      y: cy + ry * Math.sign(sine) * Math.pow(Math.abs(sine), 2 / exponent),
    };
  }
  let scale = 1;
  if (kind === 'shout') scale = Math.cos(angle * bumps) >= 0 ? 1 : 0.88;
  if (kind === 'cloud') scale = 1 + 0.055 * Math.cos(angle * bumps);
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
    const angle = Math.atan2(uy / ry, ux / rx);
    const baseDelta = Math.max(0.06, Math.min(0.34, Math.atan2(halfWidth, distance)));
    return { angle, delta: baseDelta * (1 - 0.6 * sharpness), tip, ux, uy, length: distance - ellipseRadiusAt(rx, ry, ux, uy) };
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
// doubled.
export function bubbleDoubleFramePath(bubble: Bubble, gap = 7): string {
  const rx = Math.max(1, bubble.width / 2) + gap;
  const ry = Math.max(1, bubble.height / 2) + gap;
  const cx = bubble.x + bubble.width / 2;
  const cy = bubble.y + bubble.height / 2;
  const steps = 96;
  const points: string[] = [];
  for (let i = 0; i < steps; i++) {
    const point = shapePoint(cx, cy, rx, ry, (i / steps) * Math.PI * 2, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
    points.push(`${i === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`);
  }
  return points.join(' ') + ' Z';
}

export function bubbleOutlinePath(bubble: Bubble): string {
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const cx = bubble.x + rx;
  const cy = bubble.y + ry;
  const curve = Math.max(-1, Math.min(1, bubble.tailCurve ?? 0));
  const wedges = tailWedges(bubble);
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
    const steps = Math.max(2, Math.ceil(Math.abs(span) / (Math.PI * 2) * 96));
    for (let index = 1; index <= steps; index++) {
      const point = shapePoint(cx, cy, rx, ry, fromAngle + span * index / steps, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
      commands.push('L', point.x, point.y);
    }
  };

  if (bubble.tailHidden) {
    const start = shapePoint(cx, cy, rx, ry, 0, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
    commands.push('M', start.x, start.y);
    arcTo(0, Math.PI * 2);
    commands.push('Z');
    return commands.join(' ');
  }

  const first = wedges[0];
  const start = shapePoint(cx, cy, rx, ry, first.angle - first.delta, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
  commands.push('M', start.x, start.y);
  wedges.forEach((wedge, index) => {
    const baseStart = shapePoint(cx, cy, rx, ry, wedge.angle - wedge.delta, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
    const baseEnd = shapePoint(cx, cy, rx, ry, wedge.angle + wedge.delta, bubble.kind, bubble.kind==='cloud'?(bubble.cloudBumps??8):(bubble.shoutSpikes??20));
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
