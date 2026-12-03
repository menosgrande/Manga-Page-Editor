import { describe, expect, it } from 'vitest';
import { buildPanelTopology, moveTopologyBoundary, topologyToPanels, validatePanelTopology } from './topology';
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

  it('detects panel coverage gaps through total face area validation', () => {
    const result = buildPanelTopology([
      panel('left', [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }]),
    ], page);
    expect(validatePanelTopology(result.topology).some(issue => issue.code === 'page-area-mismatch')).toBe(false);
    expect(validatePanelTopology(result.topology, { requireFullPageCoverage: true }).some(issue => issue.code === 'page-area-mismatch')).toBe(true);
  });

});
