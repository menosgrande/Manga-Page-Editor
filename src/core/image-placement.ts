import type { ImageItem, Panel, Point } from './types';

// Pure placement math for images shown through a panel "window".
// The panel clips the image; moving and scaling the image is panning and
// zooming behind that window. When the image covers the panel bounds, pan
// and zoom are clamped so the panel can never reveal empty margins
// (the same constraint Instagram's Layout grid applies inside each cell).

export type Bounds = { left: number; top: number; right: number; bottom: number; width: number; height: number };
export type Placement = { x: number; y: number; width: number; height: number };

export function panelBounds(points: Point[]): Bounds {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

// Smallest placement with the given aspect (width / height) that covers the
// bounds, centered. Covering the bounding box also covers any panel polygon
// inside it, including diagonal panels.
export function coverFit(aspect: number, bounds: Bounds): Placement {
  const width = Math.max(bounds.width, bounds.height * aspect);
  const height = width / aspect;
  return { x: bounds.left + (bounds.width - width) / 2, y: bounds.top + (bounds.height - height) / 2, width, height };
}

// Largest placement with the given aspect that fits entirely in the bounds.
export function containFit(aspect: number, bounds: Bounds): Placement {
  const width = Math.min(bounds.width, bounds.height * aspect);
  const height = width / aspect;
  return { x: bounds.left + (bounds.width - width) / 2, y: bounds.top + (bounds.height - height) / 2, width, height };
}

// Whether the placement is at least cover-sized for the bounds. Rotation is
// intentionally excluded: rotated images keep free pan/zoom because a
// bounding-box coverage test would over-constrain diagonal placements.
export function coversBounds(placement: Placement, bounds: Bounds): boolean {
  return placement.width >= bounds.width - 1e-6 && placement.height >= bounds.height - 1e-6;
}

// Keeps a cover-sized placement covering the bounds while panning.
export function clampPan(placement: Placement, bounds: Bounds): Placement {
  if (!coversBounds(placement, bounds)) return placement;
  return {
    ...placement,
    x: Math.min(bounds.left, Math.max(bounds.right - placement.width, placement.x)),
    y: Math.min(bounds.top, Math.max(bounds.bottom - placement.height, placement.y)),
  };
}

const MAX_PLACEMENT_SIZE = 8000;

// Scales the placement around an anchor point (the point stays fixed on
// screen). With bounds and a cover-sized placement, zooming out stops at the
// cover size and the result is pan-clamped.
export function zoomAtPoint(placement: Placement, anchor: Point, factor: number, bounds?: Bounds): Placement {
  let applied = factor;
  if (bounds && coversBounds(placement, bounds)) {
    const minFactor = Math.max(bounds.width / placement.width, bounds.height / placement.height);
    applied = Math.max(applied, minFactor);
  }
  applied = Math.min(applied, MAX_PLACEMENT_SIZE / Math.max(placement.width, placement.height));
  if (!(applied > 0) || applied === 1) return placement;
  const width = placement.width * applied;
  const height = placement.height * applied;
  const next: Placement = {
    x: anchor.x - (anchor.x - placement.x) * applied,
    y: anchor.y - (anchor.y - placement.y) * applied,
    width,
    height,
  };
  return bounds ? clampPan(next, bounds) : next;
}

export type HandleId = 'nw' | 'ne' | 'sw' | 'se';

const HANDLE_SIGNS: Record<HandleId, { sx: number; sy: number }> = {
  nw: { sx: -1, sy: -1 },
  ne: { sx: 1, sy: -1 },
  sw: { sx: -1, sy: 1 },
  se: { sx: 1, sy: 1 },
};

const rotate = (point: Point, degrees: number): Point => {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
};

// Page-space positions of the four corner handles.
export function handlePositions(placement: Placement, rotation: number): { id: HandleId; x: number; y: number }[] {
  const center = { x: placement.x + placement.width / 2, y: placement.y + placement.height / 2 };
  return (Object.keys(HANDLE_SIGNS) as HandleId[]).map((id) => {
    const { sx, sy } = HANDLE_SIGNS[id];
    const local = rotate({ x: (sx * placement.width) / 2, y: (sy * placement.height) / 2 }, rotation);
    return { id, x: center.x + local.x, y: center.y + local.y };
  });
}

// Scales the placement by dragging a corner handle. The opposite corner is
// the anchor. With keepAspect, the scale follows the projection of the drag
// vector onto the anchor-to-handle diagonal. Rotation is handled by working
// in the image's local frame.
export function scaleFromHandle(
  placement: Placement,
  rotation: number,
  handle: HandleId,
  point: Point,
  options: { keepAspect?: boolean; bounds?: Bounds } = {},
): Placement {
  const keepAspect = options.keepAspect ?? true;
  const { sx, sy } = HANDLE_SIGNS[handle];
  const center = { x: placement.x + placement.width / 2, y: placement.y + placement.height / 2 };
  const anchorLocal = { x: (-sx * placement.width) / 2, y: (-sy * placement.height) / 2 };
  const anchorRotated = rotate(anchorLocal, rotation);
  const anchor = { x: center.x + anchorRotated.x, y: center.y + anchorRotated.y };

  const dragLocal = rotate({ x: point.x - anchor.x, y: point.y - anchor.y }, -rotation);
  const diagonal = { x: sx * placement.width, y: sy * placement.height };

  let width: number;
  let height: number;
  if (keepAspect) {
    const denominator = diagonal.x * diagonal.x + diagonal.y * diagonal.y;
    let scale = denominator ? (dragLocal.x * diagonal.x + dragLocal.y * diagonal.y) / denominator : 1;
    if (options.bounds && coversBounds(placement, options.bounds)) {
      scale = Math.max(scale, Math.max(options.bounds.width / placement.width, options.bounds.height / placement.height));
    }
    scale = Math.min(Math.max(scale, 0.02), MAX_PLACEMENT_SIZE / Math.max(placement.width, placement.height));
    width = placement.width * scale;
    height = placement.height * scale;
  } else {
    width = Math.max(8, Math.abs(dragLocal.x));
    height = Math.max(8, Math.abs(dragLocal.y));
  }

  const centerOffset = rotate({ x: (sx * width) / 2, y: (sy * height) / 2 }, rotation);
  const nextCenter = { x: anchor.x + centerOffset.x, y: anchor.y + centerOffset.y };
  const next: Placement = { x: nextCenter.x - width / 2, y: nextCenter.y - height / 2, width, height };
  return options.bounds && rotation === 0 ? clampPan(next, options.bounds) : next;
}

// Hit test in the image's local frame, so rotated images select correctly.
export function pointInPlacement(placement: Placement, rotation: number, point: Point): boolean {
  const center = { x: placement.x + placement.width / 2, y: placement.y + placement.height / 2 };
  const local = rotate({ x: point.x - center.x, y: point.y - center.y }, -rotation);
  return Math.abs(local.x) <= placement.width / 2 && Math.abs(local.y) <= placement.height / 2;
}

/**
 * Moves an image placement from one panel bounds to another (preset
 * application, page resize, boundary drags, panel merges). The center
 * keeps its relative position. An image that covered its old panel — or
 * carries cover intent (coverMode, set when the user framed it with
 * cover) — keeps covering the new bounds with the same zoom ratio, so
 * enlarging a panel never reveals empty margins. Other images scale
 * uniformly to stay inside proportionally.
 */
export function remapImageToBounds(image: ImageItem, oldBounds: Bounds, newBounds: Bounds): ImageItem {
  if (oldBounds.width <= 0 || oldBounds.height <= 0 || newBounds.width <= 0 || newBounds.height <= 0) {
    return image;
  }
  const aspect = image.width / image.height;
  const relativeCenterX = (image.x + image.width / 2 - oldBounds.left) / oldBounds.width;
  const relativeCenterY = (image.y + image.height / 2 - oldBounds.top) / oldBounds.height;
  const coverIntent = image.rotation === 0 && (image.coverMode === true || coversBounds(image, oldBounds));
  let width: number;
  if (coverIntent) {
    const oldBase = coverFit(aspect, oldBounds);
    const zoomRatio = oldBase.width > 0 ? Math.max(1, image.width / oldBase.width) : 1;
    width = coverFit(aspect, newBounds).width * zoomRatio;
  } else {
    width = image.width * Math.min(newBounds.width / oldBounds.width, newBounds.height / oldBounds.height);
  }
  const height = width / aspect;
  let placement = {
    x: newBounds.left + relativeCenterX * newBounds.width - width / 2,
    y: newBounds.top + relativeCenterY * newBounds.height - height / 2,
    width,
    height,
  };
  if (coverIntent) placement = clampPan(placement, newBounds);
  return { ...image, ...placement };
}

/** Remaps every clipped image whose panel bounds changed between two panel sets. */
export function remapImagesForPanelChange(images: ImageItem[], oldPanels: Panel[], newPanels: Panel[]): ImageItem[] {
  const oldBounds = new Map(oldPanels.map((panel) => [panel.id, panelBounds(panel.points)]));
  const newBounds = new Map(newPanels.map((panel) => [panel.id, panelBounds(panel.points)]));
  let changed = false;
  const next = images.map((image) => {
    if (!image.panelId) return image;
    const before = oldBounds.get(image.panelId);
    const after = newBounds.get(image.panelId);
    if (!before || !after) return image;
    if (before.left === after.left && before.top === after.top && before.width === after.width && before.height === after.height) return image;
    changed = true;
    return remapImageToBounds(image, before, after);
  });
  return changed ? next : images;
}

export type SpritePosition = 'left' | 'center' | 'right';

const SPRITE_CENTER_RATIO: Record<SpritePosition, number> = { left: 0.25, center: 0.5, right: 0.75 };

/** Cover placement for a page background image. */
export function backgroundPlacement(aspect: number, pageSize: { width: number; height: number }): Placement {
  return coverFit(aspect, { left: 0, top: 0, right: pageSize.width, bottom: pageSize.height, width: pageSize.width, height: pageSize.height });
}

/**
 * Standing-sprite placement: bottom-anchored on the page, centered at the
 * standard left/center/right stage positions, height a ratio of the page.
 */
export function spritePlacement(
  aspect: number,
  pageSize: { width: number; height: number },
  position: SpritePosition = 'center',
  heightRatio = 0.85,
): Placement {
  const height = pageSize.height * heightRatio;
  const width = height * aspect;
  return {
    x: pageSize.width * SPRITE_CENTER_RATIO[position] - width / 2,
    y: pageSize.height - height,
    width,
    height,
  };
}

/** Moves a placement to a standard sprite position, keeping its size. */
export function alignSprite(
  placement: Placement,
  pageSize: { width: number; height: number },
  position: SpritePosition,
): Placement {
  return {
    ...placement,
    x: pageSize.width * SPRITE_CENTER_RATIO[position] - placement.width / 2,
    y: pageSize.height - placement.height,
  };
}

/**
 * Snaps a dragged sprite: bottom edge to the page bottom, and horizontal
 * center to the standard stage positions, within the threshold.
 */
export function snapSprite(
  placement: Placement,
  pageSize: { width: number; height: number },
  threshold: number,
): Placement {
  let { x, y } = placement;
  if (Math.abs(y + placement.height - pageSize.height) <= threshold) {
    y = pageSize.height - placement.height;
  }
  const centerX = x + placement.width / 2;
  for (const ratio of Object.values(SPRITE_CENTER_RATIO)) {
    const target = pageSize.width * ratio;
    if (Math.abs(centerX - target) <= threshold) {
      x = target - placement.width / 2;
      break;
    }
  }
  return { ...placement, x, y };
}
