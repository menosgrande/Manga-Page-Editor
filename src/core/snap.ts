// Snap / alignment guides for dragging and resizing elements.
//
// A moving rectangle's edges and center snap to the edges and centers of
// target rectangles (the page, panel frames, and other elements). The
// result carries the guide lines to draw while the snap holds: each guide
// spans the moving rectangle and every target that shares the line, the
// way Canva/Figma alignment guides connect the aligned elements.

export type SnapRect = {
  x: number; y: number; width: number; height: number;
  /** Page/panel frames: only center-to-center and edge-to-edge snaps.
   * Without this, a bubble edge passing near the panel center line
   * sticks to it, which reads as a random jump while framing. */
  frame?: boolean;
  /** Stage-position lines for loose cutouts: center anchor only. */
  centerOnly?: boolean;
};

/** A guide line: axis 'x' is a vertical line at x=position spanning y in [from,to]. */
export type SnapGuide = { axis: 'x' | 'y'; position: number; from: number; to: number };

export type SnapMoveResult = { x: number; y: number; guides: SnapGuide[] };

type Line = { position: number; from: number; to: number; anchors?: number[] };

function targetLines(targets: SnapRect[], axis: 'x' | 'y'): Line[] {
  const lines: Line[] = [];
  for (const target of targets) {
    if (axis === 'x') {
      const from = target.y;
      const to = target.y + target.height;
      lines.push(
        { position: target.x, from, to, anchors: target.centerOnly ? [] : target.frame ? [0, 2] : undefined },
        { position: target.x + target.width / 2, from, to, anchors: target.frame || target.centerOnly ? [1] : undefined },
        { position: target.x + target.width, from, to, anchors: target.centerOnly ? [] : target.frame ? [0, 2] : undefined },
      );
    } else {
      const from = target.x;
      const to = target.x + target.width;
      lines.push(
        { position: target.y, from, to, anchors: target.centerOnly ? [] : target.frame ? [0, 2] : undefined },
        { position: target.y + target.height / 2, from, to, anchors: target.frame || target.centerOnly ? [1] : undefined },
        { position: target.y + target.height, from, to, anchors: target.centerOnly ? [] : target.frame ? [0, 2] : undefined },
      );
    }
  }
  return lines;
}

const EPS = 1e-6;

// Best snap delta for one axis: the smallest correction that puts one of
// the moving anchors (start / center / end) on a target line. Ties prefer
// the center anchor, then the start edge, so a centered element stays
// centered instead of jumping to an equally near edge line.
function bestDelta(anchors: [number, number, number], lines: Line[], threshold: number): number | null {
  let best: { delta: number; anchorIndex: number } | null = null;
  anchors.forEach((anchor, anchorIndex) => {
    for (const line of lines) {
      if (line.anchors && !line.anchors.includes(anchorIndex)) continue;
      const delta = line.position - anchor;
      if (Math.abs(delta) > threshold) continue;
      if (
        !best ||
        Math.abs(delta) < Math.abs(best.delta) - EPS ||
        (Math.abs(Math.abs(delta) - Math.abs(best.delta)) <= EPS &&
          anchorPriority(anchorIndex) < anchorPriority(best.anchorIndex))
      ) {
        best = { delta, anchorIndex };
      }
    }
  });
  return best ? (best as { delta: number }).delta : null;
}

function anchorPriority(index: number): number {
  return index === 1 ? 0 : index === 0 ? 1 : 2;
}

function guidesFor(
  axis: 'x' | 'y',
  anchors: [number, number, number],
  lines: Line[],
  spanFrom: number,
  spanTo: number,
): SnapGuide[] {
  const guides: SnapGuide[] = [];
  const seen = new Set<number>();
  anchors.forEach((anchor, anchorIndex) => {
    const matching = lines.filter(
      (line) => Math.abs(line.position - anchor) <= EPS && (!line.anchors || line.anchors.includes(anchorIndex)),
    );
    if (!matching.length) return;
    const key = Math.round(anchor * 1000);
    if (seen.has(key)) return;
    seen.add(key);
    guides.push({
      axis,
      position: anchor,
      from: Math.min(spanFrom, ...matching.map((line) => line.from)),
      to: Math.max(spanTo, ...matching.map((line) => line.to)),
    });
  });
  return guides;
}

/**
 * Snaps a moving rectangle to target edges/centers within `threshold`
 * (in page units; callers scale it by zoom so the grab distance feels
 * constant on screen). Returns the corrected position and the guides to
 * draw. With no snap in reach the position is unchanged and guides empty.
 */
export function snapRectMove(rect: SnapRect, targets: SnapRect[], threshold: number): SnapMoveResult {
  if (threshold <= 0 || !targets.length) return { x: rect.x, y: rect.y, guides: [] };
  const xLines = targetLines(targets, 'x');
  const yLines = targetLines(targets, 'y');
  const dx = bestDelta([rect.x, rect.x + rect.width / 2, rect.x + rect.width], xLines, threshold) ?? 0;
  const dy = bestDelta([rect.y, rect.y + rect.height / 2, rect.y + rect.height], yLines, threshold) ?? 0;
  const x = rect.x + dx;
  const y = rect.y + dy;
  const guides: SnapGuide[] = [];
  if (dx !== 0 || xLines.some((line) => [x, x + rect.width / 2, x + rect.width].some((a) => Math.abs(a - line.position) <= EPS))) {
    guides.push(...guidesFor('x', [x, x + rect.width / 2, x + rect.width], xLines, y, y + rect.height));
  }
  if (dy !== 0 || yLines.some((line) => [y, y + rect.height / 2, y + rect.height].some((a) => Math.abs(a - line.position) <= EPS))) {
    guides.push(...guidesFor('y', [y, y + rect.height / 2, y + rect.height], yLines, x, x + rect.width));
  }
  return { x, y, guides };
}

export type SnapEdges = { left?: number; right?: number; top?: number; bottom?: number };

/**
 * Snaps individual rectangle edges (a resize drag) to target lines.
 * Only the edges present in `edges` move; the caller recomputes the
 * rectangle from the snapped edges.
 */
export function snapRectEdges(
  edges: SnapEdges,
  targets: SnapRect[],
  threshold: number,
  span: { x: number; y: number; width: number; height: number },
): { edges: SnapEdges; guides: SnapGuide[] } {
  if (threshold <= 0 || !targets.length) return { edges, guides: [] };
  const xLines = targetLines(targets, 'x');
  const yLines = targetLines(targets, 'y');
  const result: SnapEdges = { ...edges };
  const guides: SnapGuide[] = [];
  const snapOne = (value: number, lines: Line[]): number => {
    let best: number | null = null;
    for (const line of lines) {
      const delta = line.position - value;
      if (Math.abs(delta) <= threshold && (best === null || Math.abs(delta) < Math.abs(best))) best = delta;
    }
    return value + (best ?? 0);
  };
  if (result.left !== undefined) result.left = snapOne(result.left, xLines);
  if (result.right !== undefined) result.right = snapOne(result.right, xLines);
  if (result.top !== undefined) result.top = snapOne(result.top, yLines);
  if (result.bottom !== undefined) result.bottom = snapOne(result.bottom, yLines);
  const xAnchors = [result.left, result.right].filter((v): v is number => v !== undefined);
  const yAnchors = [result.top, result.bottom].filter((v): v is number => v !== undefined);
  for (const anchor of xAnchors) {
    guides.push(...guidesFor('x', [anchor, anchor, anchor], xLines, span.y, span.y + span.height));
  }
  for (const anchor of yAnchors) {
    guides.push(...guidesFor('y', [anchor, anchor, anchor], yLines, span.x, span.x + span.width));
  }
  // Dedupe guides that landed on the same line (left and right both snapped
  // to one target line when the rectangle is very narrow).
  const unique = guides.filter(
    (guide, index) =>
      guides.findIndex((other) => other.axis === guide.axis && Math.abs(other.position - guide.position) <= EPS) === index,
  );
  return { edges: result, guides: unique };
}
