import { buildPanelTopology } from './topology';
import type { PageData, PanelTopology } from './types';

export function createBlankPage(
  settings: PageData['page'],
  createId: () => string,
): PageData {
  const size = { width: settings.width, height: settings.height };
  const panel = {
    id: createId(),
    points: [
      { x: 0, y: 0 },
      { x: size.width, y: 0 },
      { x: size.width, y: size.height },
      { x: 0, y: size.height },
    ],
    strokeWidth: 5,
  };
  return {
    id: createId(),
    page: {
      ...settings,
      panelBorder: settings.panelBorder ? { ...settings.panelBorder } : undefined,
    },
    panels: [panel],
    images: [],
    bubbles: [],
    topology: buildPanelTopology([panel], size).topology,
  };
}

function remapTopology(
  topology: PanelTopology,
  panelIdMap: Map<string, string>,
  createId: () => string,
): PanelTopology {
  const vertexIds = new Map(topology.vertices.map((v) => [v.id, createId()]));
  const boundaryIds = new Map(topology.boundaries.map((b) => [b.id, createId()]));
  const edgeIds = new Map(topology.edges.map((e) => [e.id, createId()]));
  const halfEdgeIds = new Map(topology.halfEdges.map((h) => [h.id, createId()]));
  const faceIds = new Map(topology.faces.map((f) => [f.id, createId()]));
  return {
    version: 1,
    page: { ...topology.page },
    vertices: topology.vertices.map((v) => ({
      ...v,
      id: vertexIds.get(v.id)!,
      boundaryIds: v.boundaryIds.map((id) => boundaryIds.get(id) ?? id),
    })),
    boundaries: topology.boundaries.map((b) => ({
      ...b,
      id: boundaryIds.get(b.id)!,
      edgeIds: b.edgeIds.map((id) => edgeIds.get(id) ?? id),
    })),
    edges: topology.edges.map((e) => ({
      ...e,
      id: edgeIds.get(e.id)!,
      startVertexId: vertexIds.get(e.startVertexId) ?? e.startVertexId,
      endVertexId: vertexIds.get(e.endVertexId) ?? e.endVertexId,
      boundaryId: boundaryIds.get(e.boundaryId) ?? e.boundaryId,
      halfEdgeIds: e.halfEdgeIds.map((id) => halfEdgeIds.get(id) ?? id) as [string, string],
    })),
    halfEdges: topology.halfEdges.map((h) => ({
      ...h,
      id: halfEdgeIds.get(h.id)!,
      edgeId: edgeIds.get(h.edgeId) ?? h.edgeId,
      originVertexId: vertexIds.get(h.originVertexId) ?? h.originVertexId,
      twinId: h.twinId ? (halfEdgeIds.get(h.twinId) ?? h.twinId) : null,
      nextId: halfEdgeIds.get(h.nextId) ?? h.nextId,
      faceId: faceIds.get(h.faceId) ?? h.faceId,
    })),
    faces: topology.faces.map((f) => ({
      ...f,
      id: faceIds.get(f.id)!,
      panelId: panelIdMap.get(f.panelId) ?? f.panelId,
      outerHalfEdgeId: halfEdgeIds.get(f.outerHalfEdgeId) ?? f.outerHalfEdgeId,
    })),
  };
}

/**
 * Deep-copies a page with fresh ids for the page, its panels, images and
 * bubbles (and every topology-internal id), so the copy can live next to
 * the original without id collisions. Image assets are shared by reference.
 */
export function duplicatePage(page: PageData, createId: () => string): PageData {
  const panelIdMap = new Map(page.panels.map((panel) => [panel.id, createId()]));
  return {
    id: createId(),
    page: {
      ...page.page,
      panelBorder: page.page.panelBorder ? { ...page.page.panelBorder } : undefined,
    },
    panels: page.panels.map((panel) => ({
      ...panel,
      id: panelIdMap.get(panel.id)!,
      points: panel.points.map((point) => ({ ...point })),
    })),
    images: page.images.map((image) => ({
      ...image,
      id: createId(),
      panelId: image.panelId ? (panelIdMap.get(image.panelId) ?? null) : null,
    })),
    bubbles: page.bubbles.map((bubble) => ({
      ...bubble,
      id: createId(),
      extraTails: bubble.extraTails?.map((tail) => ({ ...tail })),
      panelId: bubble.panelId ? (panelIdMap.get(bubble.panelId) ?? null) : bubble.panelId,
    })),
    effects: (page.effects ?? []).map((effect) => ({
      ...effect,
      id: createId(),
      panelId: effect.panelId ? (panelIdMap.get(effect.panelId) ?? null) : null,
    })),
    ...(page.topology ? { topology: remapTopology(page.topology, panelIdMap, createId) } : {}),
  };
}
