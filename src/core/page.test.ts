import { describe, expect, it } from 'vitest';
import { PAGE_PRESETS, resizePageContents } from './page';
import { coversBounds, panelBounds } from './image-placement';
import { buildPanelTopology, moveTopologyBoundary, splitPanelTopology, topologyToPanels, validatePanelTopology } from './topology';
import type { Bubble, ImageItem, Panel } from './types';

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
