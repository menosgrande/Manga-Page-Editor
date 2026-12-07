import { describe, expect, it } from 'vitest';
import { buildPanelTopology, moveTopologyBoundary, splitPanelTopology, topologyToPanels, validatePanelTopology } from './topology';
import type { Panel } from './types';

const page = { width: 800, height: 1131 };
const panel = (id: string, points: { x: number; y: number }[]): Panel => ({ id, points, strokeWidth: 5 });

describe('panel topology', () => {
  it('creates a reciprocal shared edge for adjacent panels', () => {
    const result = buildPanelTopology([
      panel('left', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }]),
      panel('right', [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }]),
    ], page);

    expect(result.issues).toEqual([]);
    const shared = result.topology.edges.filter((edge) => edge.halfEdgeIds.length === 2);
    expect(shared).toHaveLength(1);
    const first = result.topology.halfEdges.find((item) => item.id === shared[0].halfEdgeIds[0]);
    const second = result.topology.halfEdges.find((item) => item.id === shared[0].halfEdgeIds[1]);
    expect(first?.twinId).toBe(second?.id);
    expect(second?.twinId).toBe(first?.id);
  });

  it('splits a long neighboring edge at a T-junction vertex', () => {
    const result = buildPanelTopology([
      panel('left-top', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 500 }, { x: 0, y: 500 }]),
      panel('left-bottom', [{ x: 0, y: 500 }, { x: 400, y: 500 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }]),
      panel('right', [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }]),
    ], page);

    expect(result.issues).toEqual([]);
    const sharedVertical = result.topology.edges.filter((edge) => {
      const a = result.topology.vertices.find((item) => item.id === edge.startVertexId)!;
      const b = result.topology.vertices.find((item) => item.id === edge.endVertexId)!;
      return Math.abs(a.x - 400) < 1e-5 && Math.abs(b.x - 400) < 1e-5 && edge.halfEdgeIds.length === 2;
    });
    expect(sharedVertical).toHaveLength(2);
  });

  it('moves a vertical boundary while preserving its diagonal intersection', () => {
    const result = buildPanelTopology([
      panel('a', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 300, y: 500 }, { x: 0, y: 500 }]),
      panel('b', [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 300, y: 500 }, { x: 400, y: 200 }]),
    ], { width: 800, height: 500 });

    expect(result.issues).toEqual([]);
    const vertical = result.topology.boundaries.find((item) => item.axis === 'vertical' && !item.fixed);
    expect(vertical).toBeDefined();
    const moved = moveTopologyBoundary(result.topology, vertical!.id, 40);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const intersection = moved.topology.vertices.find((item) => item.boundaryIds.includes(vertical!.id) && item.y > 1 && item.y < 499);
    expect(intersection?.x).toBeCloseTo(440, 4);
    expect(intersection?.y).toBeCloseTo(80, 4);
    expect(validatePanelTopology(moved.topology)).toEqual([]);
    expect(topologyToPanels(moved.topology)).toHaveLength(2);
  });

  it('rejects a boundary move that would push a panel outside the page', () => {
    const result = buildPanelTopology([
      panel('left', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 500 }, { x: 0, y: 500 }]),
      panel('right', [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 400, y: 500 }]),
    ], { width: 800, height: 500 });
    const vertical = result.topology.boundaries.find((item) => item.axis === 'vertical' && !item.fixed)!;
    const moved = moveTopologyBoundary(result.topology, vertical.id, 500);
    expect(moved.ok).toBe(false);
  });

  it('rejects moving a page boundary', () => {
    const result = buildPanelTopology([
      panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    const outer = result.topology.boundaries.find((item) => item.fixed)!;
    expect(moveTopologyBoundary(result.topology, outer.id, 10)).toEqual({
      ok: false,
      reason: 'ページ外周は移動できません',
    });
  });
  it('detects duplicate references in boundary edge indexes', () => {
    const result = buildPanelTopology([
      panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    const broken = {
      ...result.topology,
      boundaries: result.topology.boundaries.map((boundary, index) =>
        index === 0 ? { ...boundary, edgeIds: [...boundary.edgeIds, ...boundary.edgeIds.slice(0, 1)] } : boundary,
      ),
    };
    expect(validatePanelTopology(broken).some(issue => issue.code === 'duplicate-boundary-edge')).toBe(true);
    expect(validatePanelTopology(broken).some(issue => issue.code === 'boundary-edge-index-mismatch')).toBe(true);
  });

  it('detects vertices detached from their declared boundary equations', () => {
    const result = buildPanelTopology([
      panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    const broken = {
      ...result.topology,
      vertices: result.topology.vertices.map((vertex, index) =>
        index === 0 ? { ...vertex, x: vertex.x + 20 } : vertex,
      ),
    };
    expect(validatePanelTopology(broken).some(issue => issue.code === 'vertex-off-boundary')).toBe(true);
  });

  it('splits a single panel directly on the topology with a vertical line', () => {
    let counter = 0;
    const createId = () => 'new-' + (++counter);
    const built = buildPanelTopology([panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }])], page);
    const result = splitPanelTopology(built.topology, { x: 400, y: 0 }, { x: 400, y: 1131 }, createId);
    expect(result.issues).toEqual([]);
    expect(result.splits).toHaveLength(1);
    expect(result.splits[0].sourcePanelId).toBe('whole');
    expect(result.splits[0].panelIds[0]).not.toBe(result.splits[0].panelIds[1]);
    expect(validatePanelTopology(result.topology, { requireFullPageCoverage: true })).toEqual([]);
    const panels = topologyToPanels(result.topology);
    expect(panels).toHaveLength(2);
    const areas = panels.map((item) => Math.abs(item.points.reduce((sum, p, i) => { const n = item.points[(i + 1) % item.points.length]; return sum + p.x * n.y - n.x * p.y; }, 0) / 2)).sort((x, y) => x - y);
    expect(areas[0]).toBeCloseTo(400 * 1131, 3);
    expect(areas[1]).toBeCloseTo(400 * 1131, 3);
    // The new boundary is a single shared edge, not two coincident panel edges.
    const shared = result.topology.edges.filter((edge) => edge.halfEdgeIds.length === 2);
    expect(shared).toHaveLength(1);
  });

  it('splits across two stacked panels and keeps the T-junction connected', () => {
    let counter = 0;
    const createId = () => 'x-' + (++counter);
    const built = buildPanelTopology([
      panel('top', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 500 }]),
      panel('bottom', [{ x: 0, y: 500 }, { x: 800, y: 500 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    const result = splitPanelTopology(built.topology, { x: 400, y: 0 }, { x: 400, y: 1131 }, createId);
    expect(result.issues).toEqual([]);
    expect(result.splits.map((item) => item.sourcePanelId).sort()).toEqual(['bottom', 'top']);
    expect(validatePanelTopology(result.topology, { requireFullPageCoverage: true })).toEqual([]);
    expect(topologyToPanels(result.topology)).toHaveLength(4);
    // The vertical boundary can be dragged afterwards and stays valid.
    const vertical = result.topology.boundaries.find((item) => item.axis === 'vertical' && !item.fixed)!;
    const moved = moveTopologyBoundary(result.topology, vertical.id, 30);
    expect(moved.ok).toBe(true);
  });

  it('splits only the crossed panel when the line runs along a neighboring boundary, creating a T-junction', () => {
    let counter = 0;
    const createId = () => 't-' + (++counter);
    const built = buildPanelTopology([
      panel('left-top', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 500 }, { x: 0, y: 500 }]),
      panel('left-bottom', [{ x: 0, y: 500 }, { x: 400, y: 500 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }]),
      panel('right', [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }]),
    ], page);
    // The line y=500 coincides with the left panels' shared boundary (left
    // unchanged) and crosses only the right panel, ending at the existing
    // vertex (400, 500): a T-junction.
    const result = splitPanelTopology(built.topology, { x: 400, y: 500 }, { x: 800, y: 500 }, createId);
    expect(result.issues).toEqual([]);
    expect(result.splits).toHaveLength(1);
    expect(result.splits[0].sourcePanelId).toBe('right');
    expect(validatePanelTopology(result.topology, { requireFullPageCoverage: true })).toEqual([]);
    expect(topologyToPanels(result.topology)).toHaveLength(4);
  });

  it('splits with a diagonal line and supports repeated splits', () => {
    let counter = 0;
    const createId = () => 'd-' + (++counter);
    const built = buildPanelTopology([panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }])], page);
    const first = splitPanelTopology(built.topology, { x: 0, y: 200 }, { x: 800, y: 700 }, createId);
    expect(first.issues).toEqual([]);
    expect(first.splits).toHaveLength(1);
    expect(validatePanelTopology(first.topology, { requireFullPageCoverage: true })).toEqual([]);
    const second = splitPanelTopology(first.topology, { x: 200, y: 0 }, { x: 200, y: 1131 }, createId);
    expect(second.issues).toEqual([]);
    expect(second.splits).toHaveLength(2);
    expect(validatePanelTopology(second.topology, { requireFullPageCoverage: true })).toEqual([]);
    expect(topologyToPanels(second.topology)).toHaveLength(4);
  });

  it('leaves the topology unchanged when the line misses or grazes a panel', () => {
    let counter = 0;
    const createId = () => 'n-' + (++counter);
    const built = buildPanelTopology([panel('whole', [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }])], page);
    const miss = splitPanelTopology(built.topology, { x: 900, y: 0 }, { x: 900, y: 1131 }, createId);
    expect(miss.splits).toEqual([]);
    expect(miss.topology).toBe(built.topology);
    // A line that would leave a sliver below the minimum area is rejected.
    const sliver = splitPanelTopology(built.topology, { x: 1, y: 0 }, { x: 1, y: 1131 }, createId, { minArea: 1500 });
    expect(sliver.splits).toEqual([]);
    expect(sliver.topology).toBe(built.topology);
  });

  it('detects panel coverage gaps through total face area validation', () => {
    const result = buildPanelTopology([
      panel('left', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    expect(validatePanelTopology(result.topology).some(issue => issue.code === 'page-area-mismatch')).toBe(false);
    expect(validatePanelTopology(result.topology, { requireFullPageCoverage: true }).some(issue => issue.code === 'page-area-mismatch')).toBe(true);
  });

});
