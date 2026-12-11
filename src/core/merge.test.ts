import { describe, expect, it } from 'vitest';
import { buildPanelTopology, mergeTopologyEdge, panelNeighbors, topologyToPanels, validatePanelTopology } from './topology';
import { applyPresetToPage, PANEL_PRESETS, presetPanels, readingOrderPanels, suggestPresetImageAssignments } from './presets';
import { coversBounds, panelBounds, remapImagesForPanelChange } from './image-placement';
import type { ImageItem, PageData } from './types';

let counter = 0;
const createId = () => `id-${++counter}`;
const size = { width: 800, height: 1131 };

const presetByName = (name: string) => PANEL_PRESETS.find((p) => p.name === name)!;

function topologyOf(name: string) {
  counter = 0;
  const panels = presetPanels(presetByName(name), size, createId);
  return { panels, topology: buildPanelTopology(panels, size).topology };
}

describe('panel merging', () => {
  it('merges two panels of a 2x2 grid into a valid 3-panel layout', () => {
    const { topology } = topologyOf('2×2');
    const internal = topology.edges.find((e) => e.halfEdgeIds.length === 2)!;
    const result = mergeTopologyEdge(topology, internal.id);
    expect(result).not.toBeNull();
    expect(result!.topology.faces).toHaveLength(3);
    expect(validatePanelTopology(result!.topology)).toEqual([]);
    const panels = topologyToPanels(result!.topology);
    const merged = panels.find((p) => p.id === result!.keptPanelId)!;
    const bounds = panelBounds(merged.points);
    expect(bounds.width * bounds.height).toBeGreaterThan(400 * 565);
  });

  it('keeps the requested panel id', () => {
    const { panels, topology } = topologyOf('上下2分割');
    const order = readingOrderPanels(panels);
    const internal = topology.edges.find((e) => e.halfEdgeIds.length === 2)!;
    const result = mergeTopologyEdge(topology, internal.id, order[1].id);
    expect(result!.keptPanelId).toBe(order[1].id);
    expect(result!.topology.faces).toHaveLength(1);
    expect(validatePanelTopology(result!.topology)).toEqual([]);
  });

  it('rejects outer edges and unknown edges', () => {
    const { topology } = topologyOf('2×2');
    const outer = topology.edges.find((e) => e.halfEdgeIds.length === 1)!;
    expect(mergeTopologyEdge(topology, outer.id)).toBeNull();
    expect(mergeTopologyEdge(topology, 'missing')).toBeNull();
  });

  it('merges across a T-junction and diagonal layouts', () => {
    for (const name of ['上1・下2', '斜め3分割', '交差斜め（X）', '凸型']) {
      const { topology } = topologyOf(name);
      const internal = topology.edges.find((e) => e.halfEdgeIds.length === 2)!;
      const result = mergeTopologyEdge(topology, internal.id);
      expect(result, name).not.toBeNull();
      expect(validatePanelTopology(result!.topology), name).toEqual([]);
      expect(result!.topology.faces, name).toHaveLength(topology.faces.length - 1);
    }
  });

  it('can merge repeatedly down to a single panel', () => {
    let { topology } = topologyOf('3×3');
    const order = readingOrderPanels(topologyToPanels(topology));
    const growId = order[0].id;
    const centerId = order[4].id;
    for (let i = 0; i < 8; i++) {
      const neighbors = panelNeighbors(topology, growId);
      // Absorb the center as soon as it is adjacent; growing around it
      // first would enclose it, which is rejected (see next test).
      const neighbor = neighbors.find((n) => n.panelId === centerId) ?? neighbors[0];
      const result = mergeTopologyEdge(topology, neighbor.edgeId, growId);
      expect(result).not.toBeNull();
      topology = result!.topology;
      expect(validatePanelTopology(topology)).toEqual([]);
    }
    expect(topology.faces).toHaveLength(1);
  });

  it('rejects enclosing a panel, but merges multi-edge neighbors', () => {
    let { topology } = topologyOf('3×3');
    const order = readingOrderPanels(topologyToPanels(topology));
    const growId = order[0].id;
    const centerId = order[4].id;
    // Grow around the center without absorbing it (3 faces remain).
    for (let i = 0; i < 6; i++) {
      const neighbor = panelNeighbors(topology, growId).find((n) => n.panelId !== centerId)!;
      const result = mergeTopologyEdge(topology, neighbor.edgeId, growId);
      expect(result).not.toBeNull();
      topology = result!.topology;
    }
    expect(topology.faces).toHaveLength(3);
    // Merging with the last outer panel would enclose the center: rejected.
    const outer = panelNeighbors(topology, growId).find((n) => n.panelId !== centerId)!;
    expect(mergeTopologyEdge(topology, outer.edgeId, growId)).toBeNull();
    // Merging with the center shares three edges and succeeds.
    const centerEdge = panelNeighbors(topology, growId).find((n) => n.panelId === centerId)!;
    const merged = mergeTopologyEdge(topology, centerEdge.edgeId, growId);
    expect(merged).not.toBeNull();
    expect(validatePanelTopology(merged!.topology)).toEqual([]);
  });

  it('lists neighbors with their shared edges', () => {
    const { panels, topology } = topologyOf('上1・下2');
    const order = readingOrderPanels(panels);
    const neighbors = panelNeighbors(topology, order[0].id);
    expect(neighbors).toHaveLength(2);
    expect(neighbors.map((n) => n.panelId).sort()).toEqual([order[1].id, order[2].id].sort());
    expect(panelNeighbors(topology, order[1].id)).toHaveLength(2);
  });
});

describe('cover maintenance', () => {
  it('re-covers a coverMode image when its panel grows', () => {
    counter = 0;
    const panels = presetPanels(presetByName('上下2分割'), size, createId);
    const order = readingOrderPanels(panels);
    const topBounds = panelBounds(order[0].points);
    const image: ImageItem = {
      id: 'img', assetId: 'a', name: 'x.png',
      x: topBounds.left, y: topBounds.top, width: topBounds.width, height: topBounds.width * 0.75,
      rotation: 0, panelId: order[0].id, opacity: 1, coverMode: true,
    };
    // Simulate a boundary drag that grew the top panel, leaving a gap.
    const grownPanels = panels.map((panel) => panel.id === order[0].id
      ? { ...panel, points: panel.points.map((pt) => pt.y > 0 ? { ...pt, y: pt.y + 200 } : pt) }
      : panel);
    const [remapped] = remapImagesForPanelChange([image], panels, grownPanels);
    const grownBounds = panelBounds(grownPanels.find((p) => p.id === order[0].id)!.points);
    expect(coversBounds(remapped, grownBounds)).toBe(true);
  });

  it('preset remap re-covers coverMode images that had a gap', () => {
    counter = 0;
    const page: PageData = {
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: presetPanels(presetByName('上下2分割'), size, createId),
      images: [],
      bubbles: [],
    };
    page.topology = buildPanelTopology(page.panels, size).topology;
    const order = readingOrderPanels(page.panels);
    // Image framed with cover but currently leaving margins (e.g. after a
    // boundary drag enlarged the panel).
    page.images = [{
      id: 'img', assetId: 'a', name: 'x.png', x: 100, y: 0, width: 600, height: 450,
      rotation: 0, panelId: order[0].id, opacity: 1, coverMode: true,
    }];
    const preset = presetByName('斜め3分割');
    const applied = applyPresetToPage(page, preset, createId, suggestPresetImageAssignments(page, preset));
    const target = readingOrderPanels(applied.panels)[0];
    const image = applied.images[0];
    expect(image.panelId).toBe(target.id);
    expect(coversBounds(image, panelBounds(target.points))).toBe(true);
  });
});
