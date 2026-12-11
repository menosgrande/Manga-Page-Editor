import { describe, expect, it } from 'vitest';
import { applyPresetToPage, PANEL_PRESETS, presetPanels, readingOrderPanels } from './presets';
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

  it('applying a preset remaps images by reading order and keeps cover', () => {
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
    const applied = applyPresetToPage(base, preset, createId);
    expect(applied.panels).toHaveLength(3);
    expect(validatePanelTopology(applied.topology!, { requireFullPageCoverage: true })).toEqual([]);
    const newOrder = readingOrderPanels(applied.panels);
    const topImage = applied.images.find((i) => i.id === 'img-top')!;
    expect(topImage.panelId).toBe(newOrder[0].id);
    expect(coversBounds(topImage, panelBounds(newOrder[0].points))).toBe(true);
    const bottomImage = applied.images.find((i) => i.id === 'img-bottom')!;
    expect(bottomImage.panelId).toBe(newOrder[1].id);
    expect(applied.images.find((i) => i.id === 'img-free')!.panelId).toBeNull();
    expect(applied.bubbles).toEqual(base.bubbles);
  });

  it('unclips images that have no counterpart panel', () => {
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
      id: `img-${i}`, assetId: 'a', name: 'x.png', x: 0, y: 0, width: 100, height: 100,
      rotation: 0, panelId: panel.id, opacity: 1,
    }));
    const applied = applyPresetToPage(base, PANEL_PRESETS.find((p) => p.name === '上下2分割')!, createId);
    expect(applied.images[0].panelId).not.toBeNull();
    expect(applied.images[1].panelId).not.toBeNull();
    expect(applied.images[2].panelId).toBeNull();
    expect(applied.images[3].panelId).toBeNull();
  });
});
