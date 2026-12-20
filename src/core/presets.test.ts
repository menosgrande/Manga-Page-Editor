import { describe, expect, it } from 'vitest';
import { applyPresetToPage, PANEL_PRESETS, presetPanels, readingOrderPanels, suggestPresetImageAssignments } from './presets';
import { buildPanelTopology, validatePanelTopology } from './topology';
import { coversBounds, panelBounds } from './image-placement';
import type { PageData } from './types';

let counter = 0;
const createId = () => `id-${++counter}`;

const size = { width: 800, height: 1131 };

describe('panel presets', () => {
  it('offers about forty presets with unique ids and names', () => {
    expect(PANEL_PRESETS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(PANEL_PRESETS.map((p) => p.id)).size).toBe(PANEL_PRESETS.length);
    expect(new Set(PANEL_PRESETS.map((p) => p.name)).size).toBe(PANEL_PRESETS.length);
  });

  it('every preset builds a valid shared topology that tiles the page', () => {
    for (const preset of PANEL_PRESETS) {
      counter = 0;
      const panels = presetPanels(preset, size, createId);
      expect(panels).toHaveLength(preset.panels.length);
      const topology = buildPanelTopology(panels, size).topology;
      expect(validatePanelTopology(topology, { requireFullPageCoverage: true }), preset.name).toEqual([]);
      expect(topology.faces, preset.name).toHaveLength(preset.panels.length);
    }
  });

  it('presets also work on a landscape page', () => {
    const landscape = { width: 1131, height: 800 };
    for (const preset of PANEL_PRESETS) {
      counter = 0;
      const panels = presetPanels(preset, landscape, createId);
      const topology = buildPanelTopology(panels, landscape).topology;
      expect(validatePanelTopology(topology, { requireFullPageCoverage: true }), preset.name).toEqual([]);
    }
  });

  it('reading order goes top row first, right to left', () => {
    counter = 0;
    const preset = PANEL_PRESETS.find((p) => p.name === '2×2')!;
    const panels = presetPanels(preset, size, createId);
    const order = readingOrderPanels(panels);
    const bounds = order.map((panel) => panelBounds(panel.points));
    expect(bounds[0].left).toBeGreaterThan(bounds[1].left); // top-right first
    expect(bounds[0].top).toBe(bounds[1].top);
    expect(bounds[2].top).toBeGreaterThan(bounds[0].top);
  });

  it('reading order is scale-independent on small and large custom pages', () => {
    for (const pageSize of [{ width: 200, height: 300 }, { width: 4000, height: 6000 }]) {
      counter = 0;
      const panels = presetPanels(PANEL_PRESETS.find((p) => p.name === '2×2')!, pageSize, createId);
      const bounds = readingOrderPanels(panels).map((panel) => panelBounds(panel.points));
      expect(bounds[0].left).toBeGreaterThan(bounds[1].left);
      expect(bounds[0].top).toBe(bounds[1].top);
      expect(bounds[2].top).toBeGreaterThan(bounds[0].top);
    }
  });

  it('reading order finishes the right column before a tall left panel', () => {
    const panel = (id: string, x: number, y: number, w: number, h: number) => ({
      id,
      strokeWidth: 5,
      points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
    });
    const panels = [
      panel('left-tall', 0, 0, 400, 1131),
      panel('right-bottom', 400, 565, 400, 566),
      panel('right-top', 400, 0, 400, 565),
    ];
    expect(readingOrderPanels(panels).map((p) => p.id)).toEqual(['right-top', 'right-bottom', 'left-tall']);
  });

  it('reading order does not flip when the right panel top is slightly lower', () => {
    const panel = (id: string, x: number, y: number, w: number, h: number) => ({
      id,
      strokeWidth: 5,
      points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
    });
    const panels = [panel('left', 0, 0, 400, 600), panel('right', 400, 25, 400, 600)];
    expect(readingOrderPanels(panels).map((p) => p.id)).toEqual(['right', 'left']);
  });

  it('suggests the former order only as an editable starting assignment', () => {
    counter = 0;
    const base: PageData = {
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: presetPanels(PANEL_PRESETS.find((p) => p.name === '上下2分割')!, size, createId),
      images: [],
      bubbles: [],
    };
    base.topology = buildPanelTopology(base.panels, size).topology;
    const [top, bottom] = readingOrderPanels(base.panels);
    base.images = [
      { id: 'img-top', assetId: 'a1', name: 't.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: top.id, opacity: 1 },
      { id: 'img-bottom', assetId: 'a2', name: 'b.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: bottom.id, opacity: 1 },
      { id: 'img-free', assetId: 'a3', name: 'f.png', x: 10, y: 10, width: 50, height: 50, rotation: 0, panelId: null, opacity: 1 },
    ];
    const preset = PANEL_PRESETS.find((p) => p.name === '上1・下2')!;
    expect(suggestPresetImageAssignments(base, preset)).toEqual({ 'img-top': 0, 'img-bottom': 1 });
  });

  it('applies reviewed per-image destinations and keeps cover', () => {
    counter = 0;
    const base: PageData = {
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: presetPanels(PANEL_PRESETS.find((p) => p.name === '上下2分割')!, size, createId),
      images: [],
      bubbles: [{
        id: 'bub-1', x: 100, y: 100, width: 200, height: 100, tailX: 200, tailY: 250,
        text: 'hi', fontSize: 24, vertical: false, kind: 'oval',
      }],
    };
    base.topology = buildPanelTopology(base.panels, size).topology;
    const [top, bottom] = readingOrderPanels(base.panels);
    base.images = [
      { id: 'img-top', assetId: 'a1', name: 't.png', x: -100, y: 0, width: 1000, height: 565.5, rotation: 0, panelId: top.id, opacity: 1 },
      { id: 'img-bottom', assetId: 'a2', name: 'b.png', x: 300, y: 700, width: 200, height: 100, rotation: 0, panelId: bottom.id, opacity: 1 },
      { id: 'img-free', assetId: 'a3', name: 'f.png', x: 10, y: 10, width: 50, height: 50, rotation: 0, panelId: null, opacity: 1 },
    ];

    const preset = PANEL_PRESETS.find((p) => p.name === '上1・下2')!;
    // Deliberately reverse the suggestions to prove the user's mapping wins.
    const applied = applyPresetToPage(base, preset, createId, { 'img-top': 2, 'img-bottom': 0 });
    expect(applied.panels).toHaveLength(3);
    expect(validatePanelTopology(applied.topology!, { requireFullPageCoverage: true })).toEqual([]);
    const newOrder = readingOrderPanels(applied.panels);
    const topImage = applied.images.find((i) => i.id === 'img-top')!;
    expect(topImage.panelId).toBe(newOrder[2].id);
    expect(coversBounds(topImage, panelBounds(newOrder[2].points))).toBe(true);
    const bottomImage = applied.images.find((i) => i.id === 'img-bottom')!;
    expect(bottomImage.panelId).toBe(newOrder[0].id);
    expect(applied.images.find((i) => i.id === 'img-free')!.panelId).toBeNull();
    expect(applied.bubbles).toEqual(base.bubbles);
  });

  it('unclips explicitly unassigned images without changing their geometry', () => {
    counter = 0;
    const base: PageData = {
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: presetPanels(PANEL_PRESETS.find((p) => p.name === '2×2')!, size, createId),
      images: [],
      bubbles: [],
    };
    base.topology = buildPanelTopology(base.panels, size).topology;
    const order = readingOrderPanels(base.panels);
    base.images = order.map((panel, i) => ({
      id: `img-${i}`, assetId: 'a', name: 'x.png', x: i * 11, y: i * 17, width: 100, height: 100,
      rotation: 0, panelId: panel.id, opacity: 1,
    }));
    const originalUnassigned = base.images.slice(2).map(({ x, y, width, height }) => ({ x, y, width, height }));
    const assignments: Record<string, number | null> = {};
    order.forEach((_panel, i) => { assignments[`img-${i}`] = i < 2 ? i : null; });
    const applied = applyPresetToPage(base, PANEL_PRESETS.find((p) => p.name === '上下2分割')!, createId, assignments);
    expect(applied.images[0].panelId).not.toBeNull();
    expect(applied.images[1].panelId).not.toBeNull();
    expect(applied.images[2].panelId).toBeNull();
    expect(applied.images[3].panelId).toBeNull();
    expect(applied.images.slice(2).map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual(originalUnassigned);
  });

  it('does not silently reassign images when no assignments are supplied', () => {
    counter = 0;
    const base: PageData = {
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: presetPanels(PANEL_PRESETS.find((p) => p.name === '上下2分割')!, size, createId),
      images: [],
      bubbles: [],
    };
    base.topology = buildPanelTopology(base.panels, size).topology;
    const panel = base.panels[0];
    const original = { id: 'img-1', assetId: 'a', name: 'x.png', x: 31, y: 47, width: 120, height: 80, rotation: 0, panelId: panel.id, opacity: 1 };
    base.images = [original];
    const applied = applyPresetToPage(base, PANEL_PRESETS.find((p) => p.name === '上下2分割')!, createId);
    expect(applied.images[0]).toEqual({ ...original, panelId: null });
  });
});

describe('title-band preset and emphasis ratios', () => {
  it('タイトル＋2×2 reserves a frameless title strip over four even panels', () => {
    counter = 0;
    const preset = PANEL_PRESETS.find((p) => p.name === 'タイトル＋2×2')!;
    const panels = presetPanels(preset, size, createId);
    expect(panels).toHaveLength(5);
    const [title, ...rest] = panels;
    expect(title.borderVisible).toBe(false);
    expect(panelBounds(title.points).height).toBeCloseTo(size.height * 0.13, 5);
    const areas = rest.map((panel) => {
      const b = panelBounds(panel.points);
      return b.width * b.height;
    });
    expect(Math.max(...areas) / Math.min(...areas)).toBeCloseTo(1, 5);
    const topology = buildPanelTopology(panels, size).topology;
    expect(validatePanelTopology(topology, { requireFullPageCoverage: true })).toEqual([]);
  });

  it('emphasis presets give the large panel about 1.4x, not 1.6x+', () => {
    counter = 0;
    const preset = PANEL_PRESETS.find((p) => p.name === '上大・下小')!;
    const panels = presetPanels(preset, size, createId);
    const heights = panels.map((panel) => panelBounds(panel.points).height);
    expect(Math.max(...heights) / Math.min(...heights)).toBeLessThan(1.45);
    expect(Math.max(...heights) / Math.min(...heights)).toBeGreaterThan(1.25);
  });
});
