import { describe, expect, it } from 'vitest';
import { PAGE_PRESETS, resizePageContents } from './page';
import { coverFit, coversBounds, panelBounds, panelDisplayBounds } from './image-placement';
import { buildPanelTopology, moveTopologyBoundary, splitPanelTopology, topologyToPanels, validatePanelTopology } from './topology';
import { normalizeProject } from './project';
import type { Bubble, ImageAsset, ImageItem, PageData, Panel } from './types';

const from = { width: 800, height: 1131 };
const to = { width: 728, height: 1031 };
const panels: Panel[] = [{
  id: 'page', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5,
}];
const images: ImageItem[] = [{
  id: 'image', assetId: 'asset', name: 'source.png', x: 100, y: 200, width: 300, height: 150, rotation: 0, panelId: 'page', opacity: 1,
}];
const bubbles: Bubble[] = [{
  id: 'bubble', x: 200, y: 300, width: 200, height: 100, tailX: 300, tailY: 450, text: 'test', fontSize: 24, vertical: false, kind: 'oval', tailWidth: 20, tailLength: 60,
}];

describe('page resizing', () => {
  it('keeps panel outer edges aligned to the new page bounds', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    const points = result.panels[0].points;
    expect(Math.min(...points.map((point) => point.x))).toBe(0);
    expect(Math.max(...points.map((point) => point.x))).toBe(to.width);
    expect(Math.min(...points.map((point) => point.y))).toBe(0);
    expect(Math.max(...points.map((point) => point.y))).toBe(to.height);
    expect(result.topology.page).toEqual(to);
  });

  it('preserves image aspect ratio while scaling its placement', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    expect(result.images[0].width / result.images[0].height).toBeCloseTo(2, 6);
  });

  it('keeps a cover image covering its panel across an aspect change', () => {
    const coverImages: ImageItem[] = [{
      id: 'cover', assetId: 'asset', name: 'cover.png', x: -100, y: 0, width: 1000, height: 1131, rotation: 0, panelId: 'page', opacity: 1,
    }];
    const landscape = { width: 1131, height: 800 };
    const result = resizePageContents(panels, coverImages, [], from, landscape);
    const bounds = panelBounds(result.panels[0].points);
    expect(coversBounds(result.images[0], bounds)).toBe(true);
    expect(result.images[0].width / result.images[0].height).toBeCloseTo(1000 / 1131, 6);
  });

  it('keeps a contained image anchored to its panel position', () => {
    const twoPanels: Panel[] = [
      { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ];
    const placed: ImageItem[] = [{
      id: 'img', assetId: 'asset', name: 'a.png', x: 500, y: 100, width: 200, height: 100, rotation: 0, panelId: 'right', opacity: 1,
    }];
    const result = resizePageContents(twoPanels, placed, [], from, { width: 1131, height: 800 });
    const bounds = panelBounds(result.panels[1].points);
    const image = result.images[0];
    const relX = (image.x + image.width / 2 - bounds.left) / bounds.width;
    const relY = (image.y + image.height / 2 - bounds.top) / bounds.height;
    expect(relX).toBeCloseTo(0.5, 6);
    expect(relY).toBeCloseTo(150 / 1131, 6);
  });

  it('scales extra bubble tails with the page', () => {
    const withExtra: Bubble[] = [{ ...bubbles[0], extraTails: [{ x: 100, y: 50 }] }];
    const result = resizePageContents(panels, [], withExtra, from, to);
    const scale = Math.min(to.width / from.width, to.height / from.height);
    const offsetX = (to.width - from.width * scale) / 2;
    const offsetY = (to.height - from.height * scale) / 2;
    expect(result.bubbles[0].extraTails?.[0].x).toBeCloseTo(100 * scale + offsetX, 6);
    expect(result.bubbles[0].extraTails?.[0].y).toBeCloseTo(50 * scale + offsetY, 6);
  });

  it('offers landscape and SNS presets', () => {
    const labels = PAGE_PRESETS.map((preset) => preset.label);
    expect(labels).toContain('A4 横');
    expect(labels).toContain('SNS 1:1');
    expect(labels).toContain('SNS 4:5');
    for (const preset of PAGE_PRESETS) {
      expect(preset.width).toBeGreaterThan(0);
      expect(preset.height).toBeGreaterThan(0);
    }
  });

  it('scales bubble typography and tail geometry', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    expect(result.bubbles[0].fontSize).toBeLessThan(bubbles[0].fontSize);
    expect(result.bubbles[0].tailWidth).toBeLessThan(bubbles[0].tailWidth!);
    expect(result.bubbles[0].tailLength).toBeLessThan(bubbles[0].tailLength!);
  });
});

describe('page resizing topology integrity', () => {
  // Diagonal split plus a T-junction: the layout most likely to break when
  // the topology is rebuilt after a non-uniform scale.
  let counter = 0;
  const createId = () => `test-${++counter}`;
  const complexLayout = () => {
    const base = buildPanelTopology(panels, from).topology;
    const diagonal = splitPanelTopology(base, { x: 100, y: 0 }, { x: 700, y: 1131 }, createId);
    const tJunction = splitPanelTopology(diagonal.topology, { x: 400, y: 565 }, { x: 800, y: 565 }, createId);
    return topologyToPanels(tJunction.topology);
  };

  it('keeps a diagonal T-junction layout valid after resizing', () => {
    const layout = complexLayout();
    expect(layout.length).toBeGreaterThanOrEqual(3);
    for (const target of [{ width: 1131, height: 800 }, { width: 1080, height: 1080 }, { width: 1920, height: 1080 }]) {
      const result = resizePageContents(layout, [], [], from, target);
      expect(validatePanelTopology(result.topology)).toEqual([]);
      expect(result.panels.map((panel) => panel.id).sort()).toEqual(layout.map((panel) => panel.id).sort());
      expect(topologyToPanels(result.topology).map((panel) => panel.id).sort()).toEqual(layout.map((panel) => panel.id).sort());
    }
  });

  it('keeps boundaries draggable and panels splittable after resizing', () => {
    const layout = complexLayout();
    const result = resizePageContents(layout, [], [], from, { width: 1131, height: 800 });
    const internal = result.topology.boundaries.find((boundary) => boundary.edgeIds.some((edgeId) => {
      const edge = result.topology.edges.find((candidate) => candidate.id === edgeId);
      return edge && edge.kind === 'panel-border' && edge.halfEdgeIds.length === 2;
    }));
    expect(internal).toBeTruthy();
    const moved = moveTopologyBoundary(result.topology, internal!.id, 20);
    expect(moved.ok).toBe(true);
    if (moved.ok) expect(validatePanelTopology(moved.topology)).toEqual([]);
    const split = splitPanelTopology(result.topology, { x: 0, y: 400 }, { x: 1131, y: 400 }, createId);
    expect(split.splits.length).toBeGreaterThan(0);
    expect(validatePanelTopology(split.topology)).toEqual([]);
  });

  it('round-trips geometry when resizing back to the original size', () => {
    const layout = complexLayout();
    const away = resizePageContents(layout, [], [], from, { width: 1131, height: 800 });
    const back = resizePageContents(away.panels, [], [], { width: 1131, height: 800 }, from);
    expect(validatePanelTopology(back.topology)).toEqual([]);
    for (const panel of layout) {
      const restored = back.panels.find((candidate) => candidate.id === panel.id)!;
      expect(restored.points.length).toBe(panel.points.length);
      panel.points.forEach((point, index) => {
        expect(restored.points[index].x).toBeCloseTo(point.x, 4);
        expect(restored.points[index].y).toBeCloseTo(point.y, 4);
      });
    }
  });
});


describe('page resize and project round-trip', () => {
  it('preserves panels, clipped and free images, bubble geometry, and settings after a v3 save/load', () => {
    const gutter = 12;
    const sourcePanels: Panel[] = [
      {
        id: 'left',
        points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }],
        strokeWidth: 5,
        fill: '#eeeeee',
        borderColor: '#222222',
        borderWidth: 3,
      },
      {
        id: 'right',
        points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }],
        strokeWidth: 5,
      },
    ];
    const sourceTopology = buildPanelTopology(sourcePanels, from).topology;
    const oldLeftBounds = panelDisplayBounds(sourceTopology, 'left', gutter);
    const oldRightBounds = panelDisplayBounds(sourceTopology, 'right', gutter);
    const cover = coverFit(4 / 3, oldLeftBounds);
    const sourceImages: ImageItem[] = [
      {
        id: 'cover-image',
        assetId: 'asset-cover',
        name: 'cover.png',
        ...cover,
        rotation: 0,
        panelId: 'left',
        opacity: 1,
        coverMode: true,
        backgroundFixed: true,
        zIndex: -1,
      },
      {
        id: 'contained-image',
        assetId: 'asset-contained',
        name: 'contained.png',
        x: oldRightBounds.left + oldRightBounds.width * 0.2,
        y: oldRightBounds.top + oldRightBounds.height * 0.25,
        width: 110,
        height: 80,
        rotation: 12,
        panelId: 'right',
        opacity: 0.85,
      },
      {
        id: 'free-image',
        assetId: 'asset-free',
        name: 'free.png',
        x: 590,
        y: 260,
        width: 120,
        height: 180,
        rotation: 0,
        panelId: null,
        opacity: 0.9,
      },
    ];
    const sourceBubbles: Bubble[] = [{
      id: 'bubble-1',
      x: 180,
      y: 260,
      width: 220,
      height: 130,
      tailX: 330,
      tailY: 430,
      text: 'ページサイズ変更後も保持',
      fontSize: 24,
      vertical: true,
      kind: 'rounded',
      fill: '#ffffff',
      strokeColor: '#222222',
      strokeWidth: 3,
      tailWidth: 20,
      tailLength: 60,
      extraTails: [{ x: 130, y: 410 }, { x: 420, y: 390 }],
      letterSpacing: 1,
    }];
    const assets: ImageAsset[] = [
      { id: 'asset-cover', src: 'data:image/png;base64,cover', name: 'cover.png', width: 1200, height: 900 },
      { id: 'asset-contained', src: 'data:image/png;base64,contained', name: 'contained.png', width: 600, height: 400 },
      { id: 'asset-free', src: 'data:image/png;base64,free', name: 'free.png', width: 400, height: 600 },
    ];
    const result = resizePageContents(sourcePanels, sourceImages, sourceBubbles, from, to, gutter);
    const resizedPage: PageData = {
      id: 'page-1',
      page: {
        width: to.width,
        height: to.height,
        background: 'transparent',
        panelBorder: { color: '#ffffff', visible: true, width: 5, outerWidth: 5, gutter, fill: 'none' },
      },
      panels: result.panels,
      images: result.images,
      bubbles: result.bubbles,
      topology: result.topology,
    };
    const serialized = JSON.parse(JSON.stringify({
      version: 3,
      pages: [resizedPage],
      assets,
    }));
    const restored = normalizeProject(serialized);
    const restoredPage = restored.pages[0];

    expect(restored.version).toBe(3);
    expect(restored.assets).toEqual(assets);
    expect(restoredPage.page).toMatchObject({
      width: to.width,
      height: to.height,
      background: 'transparent',
      panelBorder: { color: '#ffffff', visible: true, gutter },
    });
    expect(validatePanelTopology(restoredPage.topology!)).toEqual([]);
    expect(restoredPage.topology!.page).toEqual(to);
    expect(restoredPage.panels.map((panel) => panel.id)).toEqual(['left', 'right']);
    expect(restoredPage.panels[0]).toMatchObject({
      fill: '#eeeeee',
      borderColor: '#222222',
      borderWidth: 3,
    });

    const newLeftBounds = panelDisplayBounds(restoredPage.topology!, 'left', gutter);
    const restoredCover = restoredPage.images.find((image) => image.id === 'cover-image')!;
    expect(restoredCover).toMatchObject({ panelId: 'left', assetId: 'asset-cover', coverMode: true, backgroundFixed: true });
    expect(coversBounds(restoredCover, newLeftBounds)).toBe(true);

    const oldCenterRatioX = (sourceImages[1].x + sourceImages[1].width / 2 - oldRightBounds.left) / oldRightBounds.width;
    const oldCenterRatioY = (sourceImages[1].y + sourceImages[1].height / 2 - oldRightBounds.top) / oldRightBounds.height;
    const restoredContained = restoredPage.images.find((image) => image.id === 'contained-image')!;
    const newRightBounds = panelDisplayBounds(restoredPage.topology!, 'right', gutter);
    expect(restoredContained).toMatchObject({ panelId: 'right', assetId: 'asset-contained', rotation: 12, opacity: 0.85 });
    expect((restoredContained.x + restoredContained.width / 2 - newRightBounds.left) / newRightBounds.width).toBeCloseTo(oldCenterRatioX, 6);
    expect((restoredContained.y + restoredContained.height / 2 - newRightBounds.top) / newRightBounds.height).toBeCloseTo(oldCenterRatioY, 6);

    const scale = Math.min(to.width / from.width, to.height / from.height);
    const offsetX = (to.width - from.width * scale) / 2;
    const offsetY = (to.height - from.height * scale) / 2;
    const restoredFree = restoredPage.images.find((image) => image.id === 'free-image')!;
    expect(restoredFree).toMatchObject({ panelId: null, assetId: 'asset-free', rotation: 0, opacity: 0.9 });
    expect(restoredFree.x).toBeCloseTo(sourceImages[2].x * scale + offsetX, 6);
    expect(restoredFree.y).toBeCloseTo(sourceImages[2].y * scale + offsetY, 6);

    const restoredBubble = restoredPage.bubbles[0];
    const sourceBubble = sourceBubbles[0];
    expect(restoredBubble).toMatchObject({
      id: sourceBubble.id,
      text: sourceBubble.text,
      kind: sourceBubble.kind,
      vertical: sourceBubble.vertical,
      fill: sourceBubble.fill,
      strokeColor: sourceBubble.strokeColor,
      strokeWidth: sourceBubble.strokeWidth,
    });
    expect(restoredBubble.x).toBeCloseTo(sourceBubble.x * scale + offsetX, 6);
    expect(restoredBubble.y).toBeCloseTo(sourceBubble.y * scale + offsetY, 6);
    expect(restoredBubble.width).toBeCloseTo(sourceBubble.width * scale, 6);
    expect(restoredBubble.height).toBeCloseTo(sourceBubble.height * scale, 6);
    expect(restoredBubble.tailX).toBeCloseTo(sourceBubble.tailX * scale + offsetX, 6);
    expect(restoredBubble.tailY).toBeCloseTo(sourceBubble.tailY * scale + offsetY, 6);
    expect(restoredBubble.extraTails).toEqual(sourceBubble.extraTails!.map((tail) => ({
      x: tail.x * scale + offsetX,
      y: tail.y * scale + offsetY,
    })));
  });
});
