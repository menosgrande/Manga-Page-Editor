import type { Bubble } from './types';

// Panel-balance placement defaults, after how a finished manga page
// actually reads: a bubble belongs in a corner of its panel, tucked
// against the frame in the panel's negative space, with its short tail
// pointing diagonally inward toward the speaker — not floating at the
// panel center over the character's face. The first bubble takes the
// reading-order corner (top right), the next the diagonal opposite
// (bottom left), so a two-bubble exchange balances across the panel
// instead of stacking. When the dialogue grows, an edge-anchored bubble
// keeps its frame edge and grows inward, the way the outline would be
// redrawn by hand, instead of expanding around its center and drifting
// over the art.

export type PanelBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

/** Placed bubbles bleed slightly over the panel frame, the way a
 * hand-lettered bubble is cut by the frame instead of floating
 * inside it with a uniform gap (the main source of the pasted-on,
 * artificial look measured against a finished page). */
export const PANEL_EDGE_INSET = -8;

/**
 * The part of a panel where a face most often sits: upper-middle.
 * There is no face detection here; this is only a soft placement
 * prior. Corner placement normally avoids it automatically, but a
 * large bubble can still reach into it, and then the opposite corner
 * (usually lower) is the better default.
 */
export function faceRiskZone(bounds: PanelBounds): { x: number; y: number; width: number; height: number } {
  return {
    x: bounds.left + bounds.width * 0.27,
    y: bounds.top + bounds.height * 0.1,
    width: bounds.width * 0.46,
    height: bounds.height * 0.48,
  };
}

/** How much of the face-risk zone a bubble rectangle covers, 0..1. */
export function bubbleFaceZoneCoverage(
  bubble: { x: number; y: number; width: number; height: number },
  bounds: PanelBounds,
): number {
  const zone = faceRiskZone(bounds);
  return overlapArea(bubble, zone) / Math.max(1, zone.width * zone.height);
}

type Corner = 'top-right' | 'bottom-left' | 'top-left' | 'bottom-right';

const CORNER_ORDER: Corner[] = ['top-right', 'bottom-left', 'top-left', 'bottom-right'];

// Tail direction from each corner: diagonally inward, toward where the
// speaker stands in the panel.
const CORNER_TAIL: Record<Corner, [number, number]> = {
  'top-right': [-0.55, 0.84],
  'bottom-left': [0.55, -0.84],
  'top-left': [0.55, 0.84],
  'bottom-right': [-0.55, -0.84],
};

function cornerPosition(
  corner: Corner,
  bubble: { width: number; height: number },
  bounds: PanelBounds,
  inset: number,
): { x: number; y: number } {
  const x = corner.endsWith('right')
    ? bounds.right - inset - bubble.width
    : bounds.left + inset;
  const y = corner.startsWith('bottom')
    ? bounds.bottom - inset - bubble.height
    : bounds.top + inset;
  return { x, y };
}

function overlapArea(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): number {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height;
}

function tailTipFor(
  bubble: Bubble,
  x: number,
  y: number,
  direction: [number, number],
): { tailX: number; tailY: number } {
  const cx = x + bubble.width / 2;
  const cy = y + bubble.height / 2;
  const distance = Math.hypot(direction[0], direction[1]) || 1;
  const ux = direction[0] / distance;
  const uy = direction[1] / distance;
  const rx = Math.max(1, bubble.width / 2);
  const ry = Math.max(1, bubble.height / 2);
  const radius = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uy * uy) / (ry * ry));
  // Keep the tail length the bubble was created with (catalog length),
  // clamped to the short indicating triangle of a lettered page.
  const oldCx = bubble.x + bubble.width / 2;
  const oldCy = bubble.y + bubble.height / 2;
  const oldDistance = Math.hypot(bubble.tailX - oldCx, bubble.tailY - oldCy);
  const oldUx = oldDistance > 1e-4 ? (bubble.tailX - oldCx) / oldDistance : ux;
  const oldUy = oldDistance > 1e-4 ? (bubble.tailY - oldCy) / oldDistance : uy;
  const oldRadius = 1 / Math.sqrt((oldUx * oldUx) / (rx * rx) + (oldUy * oldUy) / (ry * ry));
  const length = Math.max(18, Math.min(44, oldDistance - oldRadius || 36));
  return { tailX: cx + ux * (radius + length), tailY: cy + uy * (radius + length) };
}

/**
 * Place a fresh bubble in its panel's reading-order corner, avoiding
 * the bubbles already there. Used by the panel "add bubble" action,
 * which used to drop the bubble at the panel center — exactly where
 * the character's face usually is.
 */
export function placeBubbleInPanel(
  bubble: Bubble,
  bounds: PanelBounds,
  existing: Bubble[],
  inset = PANEL_EDGE_INSET,
  focalPoint?: { x: number; y: number } | null,
): Bubble {
  let best: { corner: Corner; x: number; y: number; score: number } | null = null;
  // When the panel image carries a focal point (face/subject), avoid
  // that spot specifically; otherwise fall back to the upper-middle
  // face-risk prior.
  const zone = focalPoint
    ? {
        x: focalPoint.x - bounds.width * 0.23,
        y: focalPoint.y - bounds.height * 0.24,
        width: bounds.width * 0.46,
        height: bounds.height * 0.48,
      }
    : faceRiskZone(bounds);
  CORNER_ORDER.forEach((corner, index) => {
    const cornerPos = cornerPosition(corner, bubble, bounds, inset);
    // A bubble larger than the panel cannot be made to fit by corner
    // choice; keep its top-left inside rather than letting a right or
    // bottom corner push it off the page.
    const x = Math.max(bounds.left + inset, Math.min(cornerPos.x, bounds.right - inset - bubble.width));
    const y = Math.max(bounds.top + inset, Math.min(cornerPos.y, bounds.bottom - inset - bubble.height));
    const rect = { x, y, width: bubble.width, height: bubble.height };
    const overlap = existing
      .filter((other) => !other.hidden)
      .reduce((sum, other) => sum + overlapArea(rect, other), 0);
    // Reading order breaks ties. Overlap with an existing bubble is
    // worth far more than the corner preference, and reaching into
    // the upper-middle face area is worth enough that a large first
    // bubble starts from the lower diagonal instead of covering the
    // face. A normal compact bubble reaches neither, so the usual
    // top-right → bottom-left reading balance is unchanged.
    const score = overlap * 4 + overlapArea(rect, zone) * 1.15 + index * 900;
    if (!best || score < best.score) best = { corner, x, y, score };
  });
  const chosen = best!;
  const dx = chosen.x - bubble.x;
  const dy = chosen.y - bubble.y;
  const tip = bubble.tailHidden
    ? { tailX: bubble.tailX + dx, tailY: bubble.tailY + dy }
    : tailTipFor(bubble, chosen.x, chosen.y, CORNER_TAIL[chosen.corner]);
  return {
    ...bubble,
    x: chosen.x,
    y: chosen.y,
    ...tip,
    extraTails: bubble.extraTails?.map((tail) => ({ ...tail, x: tail.x + dx, y: tail.y + dy })),
  };
}

/**
 * Initial position for a fresh bubble added from the panel action:
 * near the panel center, where the user is looking, so typing can
 * start immediately and the bubble is dragged to its final corner
 * afterwards. Successive bubbles cascade a little so they do not
 * stack exactly on top of each other. (The corner placement above
 * remains the explicit re-seat repair, not the starting point.)
 */
export function centerBubbleInPanel(
  bubble: Bubble,
  bounds: PanelBounds,
  existingCount = 0,
  inset = PANEL_EDGE_INSET,
): Bubble {
  const step = existingCount % 4;
  const cx = bounds.left + bounds.width / 2 + step * 28;
  const cy = bounds.top + bounds.height / 2 + step * 20;
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(value, Math.max(min, max)));
  const x = clamp(cx - bubble.width / 2, bounds.left + inset, bounds.right - bubble.width - inset);
  const y = clamp(cy - bubble.height / 2, bounds.top + inset, bounds.bottom - bubble.height - inset);
  const dx = x - bubble.x;
  const dy = y - bubble.y;
  return {
    ...bubble,
    x,
    y,
    tailX: bubble.tailX + dx,
    tailY: bubble.tailY + dy,
    extraTails: bubble.extraTails?.map((tail) => ({ ...tail, x: tail.x + dx, y: tail.y + dy })),
  };
}

/**
 * Re-seat a panel's framed bubbles in reading-order corners. This is
 * an explicit repair action, not an automatic rearrangement: locked
 * bubbles stay where they are and act as obstacles, frameless text is
 * left alone, and sizes/text do not change. The first bubble takes
 * the best corner, the next the diagonal, and so on, with the same
 * face-area avoidance as fresh placement.
 */
export function repositionBubblesInPanel(bubbles: Bubble[], bounds: PanelBounds): Bubble[] {
  const isFrameless = (bubble: Bubble) => bubble.fill === 'none' && !(bubble.strokeWidth ?? 3);
  const movable = bubbles
    .filter((bubble) => !bubble.hidden && !bubble.locked && !isFrameless(bubble))
    .sort((a, b) => {
      const rowTolerance = Math.max(24, bounds.height * 0.18);
      const rowA = Math.round((a.y + a.height / 2 - bounds.top) / rowTolerance);
      const rowB = Math.round((b.y + b.height / 2 - bounds.top) / rowTolerance);
      if (rowA !== rowB) return rowA - rowB;
      return b.x + b.width / 2 - (a.x + a.width / 2);
    });
  const placed: Bubble[] = bubbles.filter((bubble) => !bubble.hidden && bubble.locked);
  const replacements = new Map<string, Bubble>();
  for (const bubble of movable) {
    const next = placeBubbleInPanel(bubble, bounds, placed);
    replacements.set(bubble.id, next);
    placed.push(next);
  }
  return bubbles.map((bubble) => replacements.get(bubble.id) ?? bubble);
}

/**
 * Snap a click-placed bubble flush to a nearby panel edge (within
 * `threshold`), so a bubble aimed at the panel's negative space sits
 * against the frame instead of hovering a few pixels off it. The tail
 * travels with the body, keeping its direction and length.
 */
export function snapBubbleToPanelEdges(
  bubble: Bubble,
  bounds: PanelBounds,
  threshold = 36,
  inset = PANEL_EDGE_INSET,
): Bubble {
  let { x, y } = bubble;
  // Proximity is judged against the frame itself; the resting
  // position bleeds over it by the inset.
  if (Math.abs(x - bounds.left) <= threshold) x = bounds.left + inset;
  else if (Math.abs(x + bubble.width - bounds.right) <= threshold) {
    x = bounds.right - inset - bubble.width;
  }
  if (Math.abs(y - bounds.top) <= threshold) y = bounds.top + inset;
  else if (Math.abs(y + bubble.height - bounds.bottom) <= threshold) {
    y = bounds.bottom - inset - bubble.height;
  }
  const dx = x - bubble.x;
  const dy = y - bubble.y;
  if (!dx && !dy) return bubble;
  return {
    ...bubble,
    x,
    y,
    tailX: bubble.tailX + dx,
    tailY: bubble.tailY + dy,
    extraTails: bubble.extraTails?.map((tail) => ({ ...tail, x: tail.x + dx, y: tail.y + dy })),
  };
}

/**
 * Position for a bubble resized to `width`×`height` by a text edit.
 * A bubble living in a panel's outer margin keeps its distance from
 * the nearest frame edge and grows inward; only a genuinely central
 * bubble keeps its center. Either way the result is clamped inside
 * the panel when the bubble already lives there, so typing longer
 * dialogue does not expand the outline symmetrically over the face.
 */
export function anchoredBubblePosition(
  before: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
  bounds: PanelBounds | null,
  inset = 4,
): { x: number; y: number } {
  const cx = before.x + before.width / 2;
  const cy = before.y + before.height / 2;
  let x = cx - width / 2;
  let y = cy - height / 2;
  if (!bounds) return { x, y };
  const inside = cx >= bounds.left && cx <= bounds.right && cy >= bounds.top && cy <= bounds.bottom;
  if (!inside) return { x, y };
  const leftGap = before.x - bounds.left;
  const rightGap = bounds.right - (before.x + before.width);
  const topGap = before.y - bounds.top;
  const bottomGap = bounds.bottom - (before.y + before.height);
  // Preserve the margin the creator chose, not just a flush edge:
  // a bubble 40px off the right frame stays 40px off it and grows
  // leftward. The outer-quarter test keeps a deliberately centered
  // bubble centered instead of dragging it to a frame.
  if (rightGap <= bounds.width * 0.24 && rightGap <= leftGap) {
    x = bounds.right - Math.max(PANEL_EDGE_INSET, rightGap) - width;
  } else if (leftGap <= bounds.width * 0.24) {
    x = bounds.left + Math.max(PANEL_EDGE_INSET, leftGap);
  }
  if (bottomGap <= bounds.height * 0.24 && bottomGap <= topGap) {
    y = bounds.bottom - Math.max(PANEL_EDGE_INSET, bottomGap) - height;
  } else if (topGap <= bounds.height * 0.24) {
    y = bounds.top + Math.max(PANEL_EDGE_INSET, topGap);
  }
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(value, Math.max(min, max)));
  return {
    x: clamp(x, bounds.left + inset, bounds.right - width - inset),
    y: clamp(y, bounds.top + inset, bounds.bottom - height - inset),
  };
}
