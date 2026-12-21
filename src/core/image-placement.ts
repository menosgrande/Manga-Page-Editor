import type { ImageAsset, ImageItem, Panel, PanelTopology, Point } from './types';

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
export function coverFit(aspect: number, bounds: Bounds, focalY = 0.22): Placement {
  const width = Math.max(bounds.width, bounds.height * aspect);
  const height = width / aspect;
  // Faces sit near the top of manga art, so a tall image cropped by a
  // shorter panel keeps the top and sacrifices the bottom instead of
  // centering (which decapitated the subject on first placement).
  return { x: bounds.left + (bounds.width - width) / 2, y: bounds.top + (bounds.height - height) * focalY, width, height };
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
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Focal point (image coords 0..1) currently at the panel center. */
export function deriveFocal(image: Placement, bounds: Bounds): { focalX: number; focalY: number } {
  return {
    focalX: clamp01((bounds.left + bounds.width / 2 - image.x) / Math.max(1, image.width)),
    focalY: clamp01((bounds.top + bounds.height / 2 - image.y) / Math.max(1, image.height)),
  };
}

/** Reposition a cover image so the focal point sits at the panel center
 * (pan-clamped so coverage is kept), and store the focal point. */
export function applyFocal(image: ImageItem, bounds: Bounds, focal: { focalX: number; focalY: number }): ImageItem {
  const focalX = clamp01(focal.focalX);
  const focalY = clamp01(focal.focalY);
  const placement = clampPan({
    x: bounds.left + bounds.width / 2 - focalX * image.width,
    y: bounds.top + bounds.height / 2 - focalY * image.height,
    width: image.width,
    height: image.height,
  }, bounds);
  return { ...image, ...placement, focalX, focalY };
}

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
  if (!coverIntent) return { ...image, ...placement };
  // Keep the focal point (face/subject) at the same relative position
  // in the panel across resize / re-layout, instead of drifting with
  // the image center when the crop aspect changes.
  const focal = image.focalX !== undefined && image.focalY !== undefined
    ? { focalX: clamp01(image.focalX), focalY: clamp01(image.focalY) }
    : deriveFocal(image, oldBounds);
  const relX = (image.x + focal.focalX * image.width - oldBounds.left) / oldBounds.width;
  const relY = (image.y + focal.focalY * image.height - oldBounds.top) / oldBounds.height;
  placement = clampPan({
    x: newBounds.left + relX * newBounds.width - focal.focalX * width,
    y: newBounds.top + relY * newBounds.height - focal.focalY * height,
    width,
    height,
  }, newBounds);
  return { ...image, ...placement, ...focal };
}


/**
 * The polygon a panel is actually framed and clipped with. Panels tile the
 * page edge to edge in the topology; with a gutter, each panel's frame is
 * offset inward so neighbouring frames are separated by the gutter width
 * and the page edge keeps the same margin. Internal edges offset by half
 * the gutter (both sides contribute), page edges by the full gutter.
 * Falls back to the panel polygon when the offset would collapse.
 */
export function panelDisplayPolygon(topology: PanelTopology, panelId: string, gutter: number): Point[] {
  const face = topology.faces.find((candidate) => candidate.panelId === panelId);
  if (!face) return [];
  const halfEdges = new Map(topology.halfEdges.map((halfEdge) => [halfEdge.id, halfEdge]));
  const edges = new Map(topology.edges.map((edge) => [edge.id, edge]));
  const vertices = new Map(topology.vertices.map((vertex) => [vertex.id, vertex]));
  const points: Point[] = [];
  const kinds: string[] = [];
  let current = halfEdges.get(face.outerHalfEdgeId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const vertex = vertices.get(current.originVertexId);
    const edge = edges.get(current.edgeId);
    if (!vertex || !edge) return [];
    points.push({ x: vertex.x, y: vertex.y });
    kinds.push(edge.kind);
    current = halfEdges.get(current.nextId);
  }
  if (points.length < 3 || !(gutter > 0)) return points;

  const centroid = points.reduce(
    (sum, point) => ({ x: sum.x + point.x / points.length, y: sum.y + point.y / points.length }),
    { x: 0, y: 0 },
  );
  const signedArea = (polygon: Point[]) => polygon.reduce((sum, point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0) / 2;

  // Shifted line per edge: a point on the line plus its direction.
  const lines = points.map((point, index) => {
    const next = points[(index + 1) % points.length];
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const length = Math.hypot(dx, dy) || 1;
    let nx = -dy / length;
    let ny = dx / length;
    const midX = (point.x + next.x) / 2;
    const midY = (point.y + next.y) / 2;
    if (nx * (centroid.x - midX) + ny * (centroid.y - midY) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const distance = kinds[index] === 'page-border' ? gutter : gutter / 2;
    return { x: point.x + nx * distance, y: point.y + ny * distance, dx: dx / length, dy: dy / length, nx, ny, distance };
  });

  const offset = points.map((point, index) => {
    const previous = lines[(index + lines.length - 1) % lines.length];
    const line = lines[index];
    const cross = previous.dx * line.dy - previous.dy * line.dx;
    if (Math.abs(cross) < 1e-9) {
      return { x: point.x + line.nx * line.distance, y: point.y + line.ny * line.distance };
    }
    const t = ((line.x - previous.x) * line.dy - (line.y - previous.y) * line.dx) / cross;
    return { x: previous.x + previous.dx * t, y: previous.y + previous.dy * t };
  });

  const originalArea = signedArea(points);
  const offsetArea = signedArea(offset);
  if (!offset.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) return points;
  if (Math.sign(offsetArea) !== Math.sign(originalArea) || Math.abs(offsetArea) < 1) return points;
  return offset;
}

/** Bounds of the framed/clipped area of a panel (see panelDisplayPolygon). */
export function panelDisplayBounds(topology: PanelTopology, panelId: string, gutter: number): Bounds {
  return panelBounds(panelDisplayPolygon(topology, panelId, gutter));
}

/** Remaps every clipped image whose panel bounds changed between two panel sets. */
export function remapImagesForPanelChange(
  images: ImageItem[],
  oldPanels: Panel[],
  newPanels: Panel[],
  oldTopology?: PanelTopology,
  newTopology?: PanelTopology,
  gutter = 0,
): ImageItem[] {
  const boundsOf = (panel: Panel, topology?: PanelTopology) =>
    topology && gutter > 0 ? panelDisplayBounds(topology, panel.id, gutter) : panelBounds(panel.points);
  const oldBounds = new Map(oldPanels.map((panel) => [panel.id, boundsOf(panel, oldTopology)]));
  const newBounds = new Map(newPanels.map((panel) => [panel.id, boundsOf(panel, newTopology)]));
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

/**
 * Placement for a foreground cutout inside a panel: grounded on the
 * panel's bottom edge, centered, at 85% of the panel height.
 */
export function groundedPlacement(aspect: number, bounds: Bounds): Placement {
  // Grounded on the panel's bottom edge at 85% of its height, but never
  // wider than the panel: a wide cutout shrinks to fit inside instead of
  // spilling over the frame.
  const height = Math.min(bounds.height * 0.85, (bounds.width * 0.92) / aspect);
  const width = height * aspect;
  return {
    x: bounds.left + (bounds.width - width) / 2,
    y: bounds.bottom - height,
    width,
    height,
  };
}

/**
 * The one target rule for every image entry point (material-library
 * click, file picker, paste, drag & drop, the panel "add image"
 * buttons): an explicitly pointed-at panel wins (the panel under the
 * drop point, the panel whose button was pressed), otherwise the
 * selected panel, otherwise the page itself (null). There is no
 * first-empty-panel fallback: the same action must land in the same
 * place no matter which entry point was used, and an unselected state
 * means a page placement, never a guess at some other panel.
 */
export function resolveImagePlacementTarget(
  explicitPanelId: string | null | undefined,
  selectedPanelId: string | null | undefined,
  panelIds: readonly string[],
): string | null {
  if (explicitPanelId && panelIds.includes(explicitPanelId)) return explicitPanelId;
  if (selectedPanelId && panelIds.includes(selectedPanelId)) return selectedPanelId;
  return null;
}

export type AssetPlacementKind = 'cover' | 'front' | 'background' | 'loose';
export type AssetPlacement = Placement & {
  kind: AssetPlacementKind;
  coverMode?: boolean;
  backgroundFixed?: boolean;
  focalX?: number;
  focalY?: number;
};

/**
 * The one initial-placement rule shared by every way an image enters the
 * page: material-library click, external file drop / picker, paste, and
 * sequential placement into empty panels. Keeping it in one place stops
 * the same image landing differently depending on the entry point.
 *
 * - Empty panel: cover the panel (top-biased focal point via coverFit).
 * - Occupied panel + transparent cutout: grounded front material.
 * - Occupied panel + opaque image: cover as the panel background.
 * - No panel + transparent cutout: standing sprite on the page bottom.
 * - No panel + opaque image: contained in 420x620 at the page center.
 *
 * A drop point (library drag onto the gutter / page margin) only moves
 * the loose case: the placement centers on where it was dropped, and a
 * cutout whose feet land near the page bottom snaps onto it. Panel
 * drops ignore the point so the fit stays predictable; composition is
 * adjusted afterwards with pan/zoom.
 */
export function placementForAsset(
  asset: Pick<ImageAsset, 'width' | 'height' | 'hasAlpha'>,
  target: { bounds?: Bounds; panelImageCount?: number; pageSize: { width: number; height: number }; dropPoint?: Point },
): AssetPlacement {
  const aspect = asset.width / asset.height;
  if (target.bounds) {
    // A transparent cutout is front material even in an empty panel:
    // grounding it inside the panel beats cover-cropping its head off.
    if (asset.hasAlpha) {
      return { ...groundedPlacement(aspect, target.bounds), kind: 'front' };
    }
    const fit = coverFit(aspect, target.bounds);
    const focal = deriveFocal(fit, target.bounds);
    if (!target.panelImageCount) {
      return { ...fit, ...focal, kind: 'cover', coverMode: true };
    }
    return { ...fit, ...focal, kind: 'background', coverMode: true, backgroundFixed: true };
  }
  if (asset.hasAlpha) {
    const sprite = spritePlacement(aspect, target.pageSize, 'center');
    if (!target.dropPoint) return { ...sprite, kind: 'loose' };
    let y = target.dropPoint.y - sprite.height / 2;
    // Feet near the page bottom mean "stand here": snap onto the bottom
    // edge instead of hovering a few pixels above it.
    if (Math.abs(y + sprite.height - target.pageSize.height) <= 48) {
      y = target.pageSize.height - sprite.height;
    }
    return { ...sprite, x: target.dropPoint.x - sprite.width / 2, y, kind: 'loose' };
  }
  const scale = Math.min(1, 420 / asset.width, 620 / asset.height);
  const width = asset.width * scale;
  const height = asset.height * scale;
  const center = target.dropPoint ?? { x: target.pageSize.width / 2, y: target.pageSize.height / 2 };
  return {
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    kind: 'loose',
  };
}
