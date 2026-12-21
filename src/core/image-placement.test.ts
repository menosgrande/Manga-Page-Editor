import { describe, expect, it } from 'vitest';
import { applyFocal, clampPan, deriveFocal, remapImageToBounds, containFit, coverFit, coversBounds, handlePositions, panelBounds, panelDisplayBounds, panelDisplayPolygon, placementForAsset, pointInPlacement, resolveImagePlacementTarget, scaleFromHandle, zoomAtPoint } from './image-placement';
import { buildPanelTopology, splitPanelTopology } from './topology';
import type { Panel } from './types';

const bounds = panelBounds([{ x: 100, y: 50 }, { x: 500, y: 50 }, { x: 500, y: 450 }, { x: 100, y: 450 }]);

describe('image placement', () => {
  it('computes panel bounds from polygon points', () => {
    expect(bounds).toEqual({ left: 100, top: 50, right: 500, bottom: 450, width: 400, height: 400 });
  });

  it('cover-fits a wide image by height and centers it', () => {
    const fit = coverFit(2, bounds);
    expect(fit.width).toBe(800);
    expect(fit.height).toBe(400);
    expect(fit.x).toBe(-100);
    expect(fit.y).toBe(50);
    expect(coversBounds(fit, bounds)).toBe(true);
  });

  it('cover-fits a tall image by width', () => {
    const fit = coverFit(0.5, bounds);
    expect(fit.width).toBe(400);
    expect(fit.height).toBe(800);
    // Top-biased focal point: the crop keeps the head, cuts the bottom.
    expect(fit.y).toBeCloseTo(50 - 400 * 0.22);
  });

  it('contain-fits inside the bounds', () => {
    const fit = containFit(2, bounds);
    expect(fit.width).toBe(400);
    expect(fit.height).toBe(200);
    expect(fit.y).toBe(150);
    expect(coversBounds(fit, bounds)).toBe(false);
  });

  it('clamps pan so a cover-sized image never reveals margins', () => {
    const fit = coverFit(2, bounds);
    expect(clampPan({ ...fit, x: 150 }, bounds).x).toBe(100);
    expect(clampPan({ ...fit, x: 50 }, bounds).x).toBe(50);
    expect(clampPan({ ...fit, x: -500 }, bounds).x).toBe(-300);
    expect(clampPan({ ...fit, y: 80 }, bounds).y).toBe(50);
  });

  it('leaves pan unclamped when the image is smaller than the panel', () => {
    const fit = containFit(2, bounds);
    expect(clampPan({ ...fit, x: 999 }, bounds).x).toBe(999);
  });

  it('zooms around the anchor point', () => {
    const fit = coverFit(1, bounds);
    const zoomed = zoomAtPoint(fit, { x: 300, y: 250 }, 2);
    expect(zoomed.width).toBe(800);
    // The anchor was the center, so it stays the center.
    expect(zoomed.x + zoomed.width / 2).toBe(300);
    expect(zoomed.y + zoomed.height / 2).toBe(250);
  });

  it('stops zooming out at the cover size and keeps coverage', () => {
    const fit = coverFit(2, bounds);
    const zoomed = zoomAtPoint(fit, { x: 300, y: 250 }, 0.1, bounds);
    expect(zoomed.width).toBe(800);
    expect(zoomed.height).toBe(400);
    expect(coversBounds(zoomed, bounds)).toBe(true);
    expect(zoomed.x).toBeLessThanOrEqual(bounds.left);
    expect(zoomed.x + zoomed.width).toBeGreaterThanOrEqual(bounds.right);
  });

  it('scales from a corner handle with the opposite corner anchored', () => {
    const placement = { x: 100, y: 50, width: 400, height: 400 };
    const scaled = scaleFromHandle(placement, 0, 'se', { x: 700, y: 650 });
    expect(scaled.x).toBe(100);
    expect(scaled.y).toBe(50);
    expect(scaled.width).toBe(600);
    expect(scaled.height).toBe(600);
  });

  it('does not shrink below cover size when bounds are given', () => {
    const placement = { x: 100, y: 50, width: 400, height: 400 };
    const scaled = scaleFromHandle(placement, 0, 'se', { x: 200, y: 150 }, { bounds });
    expect(scaled.width).toBe(400);
    expect(scaled.height).toBe(400);
  });

  it('scales a rotated image in its local frame', () => {
    const placement = { x: 100, y: 50, width: 400, height: 200 };
    // Rotated 90 degrees, the 'se' handle sits at page (200, 450)-ish;
    // dragging it further along the rotated diagonal doubles the size.
    const handles = handlePositions(placement, 90);
    const se = handles.find((handle) => handle.id === 'se')!;
    const scaled = scaleFromHandle(placement, 90, 'se', { x: se.x - 200, y: se.y + 400 });
    expect(scaled.width).toBeCloseTo(800, 4);
    expect(scaled.height).toBeCloseTo(400, 4);
  });

  it('hit-tests rotated placements in the local frame', () => {
    const placement = { x: 100, y: 50, width: 400, height: 200 };
    expect(pointInPlacement(placement, 90, { x: 300, y: 300 })).toBe(true);
    expect(pointInPlacement(placement, 90, { x: 480, y: 150 })).toBe(false);
    expect(pointInPlacement(placement, 0, { x: 480, y: 150 })).toBe(true);
  });
});

describe('panel display polygon (gutters)', () => {
  const page = { width: 800, height: 1131 };
  const twoPanels: Panel[] = [
    { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
    { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
  ];
  const topology = buildPanelTopology(twoPanels, page).topology;

  it('insets page edges by the full gutter and shared edges by half', () => {
    const left = panelDisplayBounds(topology, 'left', 12);
    expect(left).toEqual({ left: 12, top: 12, right: 394, bottom: 1119, width: 382, height: 1107 });
    const right = panelDisplayBounds(topology, 'right', 12);
    expect(right.left).toBe(406);
    expect(right.right).toBe(788);
    // The visible gap between the two frames is exactly the gutter.
    expect(right.left - left.right).toBe(12);
  });

  it('returns the panel polygon unchanged without a gutter', () => {
    expect(panelDisplayBounds(topology, 'left', 0)).toEqual(panelBounds(twoPanels[0].points));
  });

  it('offsets diagonal panels without collapsing', () => {
    let counter = 0;
    const split = splitPanelTopology(topology, { x: 0, y: 900 }, { x: 800, y: 200 }, () => `t-${++counter}`);
    expect(split.splits.length).toBeGreaterThan(0);
    for (const face of split.topology.faces) {
      const polygon = panelDisplayPolygon(split.topology, face.panelId, 16);
      expect(polygon.length).toBeGreaterThanOrEqual(3);
      expect(polygon.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
      const bounds = panelBounds(polygon);
      expect(bounds.width).toBeGreaterThan(0);
      expect(bounds.height).toBeGreaterThan(0);
    }
  });

  it('falls back to the panel polygon when the gutter would collapse it', () => {
    const thin: Panel[] = [
      { id: 'thin', points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'rest', points: [{ x: 30, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 30, y: 1131 }], strokeWidth: 5 },
    ];
    const thinTopology = buildPanelTopology(thin, page).topology;
    const polygon = panelDisplayPolygon(thinTopology, 'thin', 64);
    expect(panelBounds(polygon).width).toBe(30);
  });
});

describe('placementForAsset (shared initial-fit rule)', () => {
  const pageSize = { width: 800, height: 1131 };
  const opaque = { width: 400, height: 400, hasAlpha: false };
  const cutout = { width: 200, height: 400, hasAlpha: true };

  it('covers an empty panel with an opaque image', () => {
    const placed = placementForAsset(opaque, { bounds, panelImageCount: 0, pageSize });
    expect(placed.kind).toBe('cover');
    expect(placed.coverMode).toBe(true);
    expect(coversBounds(placed, bounds)).toBe(true);
  });

  it('grounds a transparent cutout inside an empty panel instead of cover-cropping it', () => {
    const placed = placementForAsset(cutout, { bounds, panelImageCount: 0, pageSize });
    expect(placed.kind).toBe('front');
    expect(placed.coverMode).toBeUndefined();
    expect(placed.y + placed.height).toBe(bounds.bottom);
    expect(placed.x).toBeGreaterThanOrEqual(bounds.left);
    expect(placed.x + placed.width).toBeLessThanOrEqual(bounds.right);
  });

  it('shrinks a wide cutout to fit inside the panel width', () => {
    const wide = { width: 1600, height: 400, hasAlpha: true };
    const placed = placementForAsset(wide, { bounds, panelImageCount: 0, pageSize });
    expect(placed.kind).toBe('front');
    expect(placed.width).toBeLessThanOrEqual(bounds.width);
    expect(placed.y + placed.height).toBe(bounds.bottom);
  });

  it('grounds a transparent cutout in front inside an occupied panel', () => {
    const placed = placementForAsset(cutout, { bounds, panelImageCount: 1, pageSize });
    expect(placed.kind).toBe('front');
    expect(placed.coverMode).toBeUndefined();
    expect(placed.y + placed.height).toBe(bounds.bottom);
    expect(placed.height).toBeCloseTo(bounds.height * 0.85);
  });

  it('makes an opaque image the background of an occupied panel', () => {
    const placed = placementForAsset(opaque, { bounds, panelImageCount: 2, pageSize });
    expect(placed.kind).toBe('background');
    expect(placed.coverMode).toBe(true);
    expect(placed.backgroundFixed).toBe(true);
    expect(coversBounds(placed, bounds)).toBe(true);
  });

  it('stands a transparent cutout on the page bottom without a panel', () => {
    const placed = placementForAsset(cutout, { pageSize });
    expect(placed.kind).toBe('loose');
    expect(placed.y + placed.height).toBe(pageSize.height);
    expect(placed.x + placed.width / 2).toBe(pageSize.width / 2);
  });

  it('contains an opaque image at the page center without a panel', () => {
    const placed = placementForAsset({ width: 1600, height: 800, hasAlpha: false }, { pageSize });
    expect(placed.kind).toBe('loose');
    expect(placed.width).toBe(420);
    expect(placed.height).toBe(210);
    expect(placed.x + placed.width / 2).toBe(pageSize.width / 2);
    expect(placed.y + placed.height / 2).toBe(pageSize.height / 2);
  });

  it('centers a loose drop on the drop point', () => {
    const placed = placementForAsset(opaque, { pageSize, dropPoint: { x: 200, y: 300 } });
    expect(placed.kind).toBe('loose');
    expect(placed.x + placed.width / 2).toBe(200);
    expect(placed.y + placed.height / 2).toBe(300);
  });

  it('centers a dropped cutout on the drop point and snaps its feet to the page bottom', () => {
    const placed = placementForAsset(cutout, { pageSize, dropPoint: { x: 200, y: 300 } });
    expect(placed.x + placed.width / 2).toBe(200);
    expect(placed.y + placed.height / 2).toBe(300);
    // Drop so the feet land within the snap band of the page bottom.
    const height = pageSize.height * 0.85;
    const snapped = placementForAsset(cutout, { pageSize, dropPoint: { x: 200, y: pageSize.height - height / 2 - 20 } });
    expect(snapped.y + snapped.height).toBe(pageSize.height);
  });

  it('ignores the drop point for panel fits so cover stays predictable', () => {
    const withPoint = placementForAsset(opaque, { bounds, panelImageCount: 0, pageSize, dropPoint: { x: 120, y: 80 } });
    const without = placementForAsset(opaque, { bounds, panelImageCount: 0, pageSize });
    expect(withPoint).toEqual(without);
  });

  // The full exception matrix: transparent cutouts are front material
  // in any panel (empty or occupied), opaque images cover. The drop
  // point never changes a panel fit, so all entry points agree.
  it('matches the empty/occupied x transparent/opaque matrix', () => {
    const matrix = [
      { asset: opaque, count: 0, kind: 'cover', covers: true },
      { asset: cutout, count: 0, kind: 'front', covers: false },
      { asset: opaque, count: 1, kind: 'background', covers: true },
      { asset: cutout, count: 1, kind: 'front', covers: false },
      { asset: opaque, count: 3, kind: 'background', covers: true },
      { asset: cutout, count: 3, kind: 'front', covers: false },
    ] as const;
    for (const { asset, count, kind, covers } of matrix) {
      const placed = placementForAsset(asset, { bounds, panelImageCount: count, pageSize });
      expect(placed.kind).toBe(kind);
      expect(coversBounds(placed, bounds)).toBe(covers);
      const dropped = placementForAsset(asset, { bounds, panelImageCount: count, pageSize, dropPoint: { x: 120, y: 80 } });
      expect(dropped).toEqual(placed);
    }
  });
});

describe('resolveImagePlacementTarget', () => {
  const panels = ['p1', 'p2'];
  it('explicit panel wins over the selected panel', () => {
    expect(resolveImagePlacementTarget('p2', 'p1', panels)).toBe('p2');
  });
  it('selected panel is the target when nothing is explicit', () => {
    expect(resolveImagePlacementTarget(null, 'p1', panels)).toBe('p1');
    expect(resolveImagePlacementTarget(undefined, 'p2', panels)).toBe('p2');
  });
  it('no selection means page placement, never a first-empty guess', () => {
    expect(resolveImagePlacementTarget(null, null, panels)).toBeNull();
  });
  it('stale ids fall through to the next rule', () => {
    expect(resolveImagePlacementTarget('gone', 'p1', panels)).toBe('p1');
    expect(resolveImagePlacementTarget('gone', 'also-gone', panels)).toBeNull();
  });
});

describe('focal point retention', () => {
  const coverImage = (partial = {}) => ({
    id: 'img', name: 'a.png', x: -100, y: 50, width: 800, height: 400,
    rotation: 0, panelId: 'panel-1', opacity: 1, coverMode: true, ...partial,
  });

  it('placementForAsset stores a focal point for cover placements', () => {
    const placed = placementForAsset({ width: 400, height: 800, hasAlpha: false }, { bounds, panelImageCount: 0, pageSize: { width: 800, height: 1131 } });
    expect(placed.focalX).toBeCloseTo(0.5);
    expect(placed.focalY).toBeGreaterThan(0);
    expect(placed.focalY).toBeLessThan(0.5);
  });

  it('remap keeps the focal point at the same relative panel position', () => {
    // Focal face at image x=25%: screen x = -100 + 200 = 100 (panel left edge area, rel 0).
    const image = coverImage({ focalX: 0.25, focalY: 0.5 });
    const wide = panelBounds([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 600 }, { x: 0, y: 600 }]);
    const moved = remapImageToBounds(image, bounds, wide);
    expect(moved.focalX).toBe(0.25);
    const relX = (moved.x + 0.25 * moved.width - wide.left) / wide.width;
    expect(relX).toBeCloseTo(0, 1);
    expect(coversBounds(moved, wide)).toBe(true);
  });

  it('remap derives and stores focal for legacy images without one', () => {
    const wide = panelBounds([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 300 }, { x: 0, y: 300 }]);
    const moved = remapImageToBounds(coverImage(), bounds, wide);
    expect(moved.focalX).toBeCloseTo(0.5);
    expect(moved.focalY).toBeCloseTo(0.5);
  });

  it('applyFocal centers the focal point and keeps coverage', () => {
    const moved = applyFocal(coverImage(), bounds, { focalX: 0.25, focalY: 0.5 });
    expect(moved.x + 0.25 * moved.width).toBeCloseTo(bounds.left + bounds.width / 2);
    expect(moved.focalX).toBe(0.25);
    expect(coversBounds(moved, bounds)).toBe(true);
    expect(deriveFocal(moved, bounds).focalX).toBeCloseTo(0.25);
  });
});
