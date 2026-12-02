import type { Bubble } from './types';

function shapePoint(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  kind: Bubble['kind'],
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
  if (kind === 'shout') scale = Math.cos(angle * 20) >= 0 ? 1 : 0.88;
  if (kind === 'cloud') scale = 1 + 0.055 * Math.cos(angle * 8);
  return { x: cx + rx * cosine * scale, y: cy + ry * sine * scale };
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
  const radius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
  return {
    tailWidth: Math.max(16, Math.min(40, Math.min(rx, ry) * 0.44)),
    tailLength: Math.max(18, distance - radius),
  };
}

export function bubbleOutlinePath(bubble: Bubble): string {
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
  const ellipseRadius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
  const defaults = defaultTailMetrics(bubble);
  const tailLength = Math.max(4, bubble.tailLength ?? defaults.tailLength);
  const tipDistance = ellipseRadius + tailLength;
  const tip = { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
  const angle = Math.atan2(uy / ry, ux / rx);
  const halfWidth = Math.max(4, Math.min(40, (bubble.tailWidth ?? defaults.tailWidth) / 2));
  const delta = Math.max(0.06, Math.min(0.34, Math.atan2(halfWidth, tipDistance)));
  const first = shapePoint(cx, cy, rx, ry, angle - delta, bubble.kind);
  const second = shapePoint(cx, cy, rx, ry, angle + delta, bubble.kind);

  if (bubble.kind === 'oval') {
    return [
      'M', first.x, first.y,
      'L', tip.x, tip.y,
      'L', second.x, second.y,
      'A', rx, ry, 0, 1, 1, first.x, first.y,
      'Z',
    ].join(' ');
  }

  const commands: (string | number)[] = ['M', first.x, first.y, 'L', tip.x, tip.y, 'L', second.x, second.y];
  const steps = bubble.kind === 'shout' ? 80 : 64;
  const arcLength = Math.PI * 2 - delta * 2;
  for (let index = 1; index < steps; index++) {
    const pointAngle = angle + delta + arcLength * index / steps;
    const point = shapePoint(cx, cy, rx, ry, pointAngle, bubble.kind);
    commands.push('L', point.x, point.y);
  }
  commands.push('L', first.x, first.y, 'Z');
  return commands.join(' ');
}
