import type { Bubble } from './types';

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
  const tipDistance = Math.max(distance, ellipseRadius + Math.max(18, Math.min(rx, ry) * 0.45));
  const tip = { x: cx + ux * tipDistance, y: cy + uy * tipDistance };
  const angle = Math.atan2(uy / ry, ux / rx);
  const halfWidth = Math.max(8, Math.min(20, Math.min(rx, ry) * 0.22));
  const delta = Math.max(0.06, Math.min(0.34, Math.atan2(halfWidth, tipDistance)));
  const first = { x: cx + rx * Math.cos(angle - delta), y: cy + ry * Math.sin(angle - delta) };
  const second = { x: cx + rx * Math.cos(angle + delta), y: cy + ry * Math.sin(angle + delta) };

  if (bubble.kind === 'shout') {
    const commands: (string | number)[] = ['M', first.x, first.y, 'L', tip.x, tip.y, 'L', second.x, second.y];
    const arcLength = Math.PI * 2 - delta * 2;
    const spikes = 40;
    for (let index = 1; index < spikes; index++) {
      const pointAngle = angle + delta + arcLength * index / spikes;
      const scale = index % 2 === 0 ? 1 : 0.88;
      commands.push(
        'L',
        cx + rx * scale * Math.cos(pointAngle),
        cy + ry * scale * Math.sin(pointAngle),
      );
    }
    commands.push('L', first.x, first.y, 'Z');
    return commands.join(' ');
  }

  return [
    'M', first.x, first.y,
    'L', tip.x, tip.y,
    'L', second.x, second.y,
    'A', rx, ry, 0, 1, 1, first.x, first.y,
    'Z',
  ].join(' ');
}
