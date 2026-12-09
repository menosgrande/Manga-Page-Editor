import type { Panel, Point, PanelTopology, TopologyBoundary, TopologyEdge, TopologyFace, TopologyHalfEdge, TopologyVertex } from './types';

export type TopologyIssue = {
  code: string;
  message: string;
  elementId?: string;
};

export type TopologyBuildResult = {
  topology: PanelTopology;
  issues: TopologyIssue[];
};

const EPSILON = 1e-5;
const KEY_PRECISION = 1e4;

function pointKey(p: Point): string {
  return Math.round(p.x * KEY_PRECISION) + ':' + Math.round(p.y * KEY_PRECISION);
}

function lineFor(a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < EPSILON) return null;
  let nx = -dy / length;
  let ny = dx / length;
  if (nx < -EPSILON || (Math.abs(nx) <= EPSILON && ny < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const offset = nx * a.x + ny * a.y;
  const qx = Math.round(nx * KEY_PRECISION) / KEY_PRECISION;
  const qy = Math.round(ny * KEY_PRECISION) / KEY_PRECISION;
  const qo = Math.round(offset * KEY_PRECISION) / KEY_PRECISION;
  const id = 'boundary:' + qx + ':' + qy + ':' + qo;
  return { id, normal: { x: nx, y: ny }, offset };
}

function isPageBorder(a: Point, b: Point, width: number, height: number): boolean {
  return (
    (Math.abs(a.x) <= EPSILON && Math.abs(b.x) <= EPSILON) ||
    (Math.abs(a.x - width) <= EPSILON && Math.abs(b.x - width) <= EPSILON) ||
    (Math.abs(a.y) <= EPSILON && Math.abs(b.y) <= EPSILON) ||
    (Math.abs(a.y - height) <= EPSILON && Math.abs(b.y - height) <= EPSILON)
  );
}

function pointsOnSegment(a: Point, b: Point, points: Point[]): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 < EPSILON * EPSILON) return [];
  return points
    .map((p) => {
      const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2;
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      const distance = Math.hypot(p.x - px, p.y - py);
      return { point: p, t, distance };
    })
    .filter((item) => item.t >= -EPSILON && item.t <= 1 + EPSILON && item.distance <= EPSILON)
    .sort((left, right) => left.t - right.t)
    .map((item) => item.point);
}

export function buildPanelTopology(
  panels: Panel[],
  page: { width: number; height: number },
): TopologyBuildResult {
  const issues: TopologyIssue[] = [];
  const uniquePoints = new Map<string, Point>();
  for (const panel of panels) {
    for (const point of panel.points) uniquePoints.set(pointKey(point), point);
  }
  const allPoints = Array.from(uniquePoints.values());
  const vertices = new Map<string, TopologyVertex>();
  const boundaries = new Map<string, TopologyBoundary>();
  const edges = new Map<string, TopologyEdge>();
  const halfEdges: TopologyHalfEdge[] = [];
  const faces: TopologyFace[] = [];

  const getVertex = (point: Point): TopologyVertex => {
    const key = pointKey(point);
    let vertex = vertices.get(key);
    if (!vertex) {
      vertex = { id: 'vertex:' + key, x: point.x, y: point.y, boundaryIds: [] };
      vertices.set(key, vertex);
    }
    return vertex;
  };

  for (const panel of panels) {
    if (panel.points.length < 3) {
      issues.push({ code: 'invalid-panel', message: 'コマの頂点が3点未満です', elementId: panel.id });
      continue;
    }
    const faceId = 'face:' + panel.id;
    const faceHalfEdges: TopologyHalfEdge[] = [];

    for (let i = 0; i < panel.points.length; i++) {
      const a = panel.points[i];
      const b = panel.points[(i + 1) % panel.points.length];
      const line = lineFor(a, b);
      if (!line) {
        issues.push({ code: 'zero-length-edge', message: '長さゼロの辺があります', elementId: panel.id });
        continue;
      }

      let boundary = boundaries.get(line.id);
      if (!boundary) {
        const vertical = Math.abs(line.normal.x) > 1 - 1e-4;
        const horizontal = Math.abs(line.normal.y) > 1 - 1e-4;
        boundary = {
          id: line.id,
          normal: line.normal,
          offset: line.offset,
          axis: vertical ? 'vertical' : horizontal ? 'horizontal' : 'diagonal',
          fixed: isPageBorder(a, b, page.width, page.height),
          edgeIds: [],
        };
        boundaries.set(line.id, boundary);
      }

      const splitPoints = pointsOnSegment(a, b, allPoints);
      for (let j = 0; j < splitPoints.length - 1; j++) {
        const start = getVertex(splitPoints[j]);
        const end = getVertex(splitPoints[j + 1]);
        if (start.id === end.id) continue;
        if (!start.boundaryIds.includes(line.id)) start.boundaryIds.push(line.id);
        if (!end.boundaryIds.includes(line.id)) end.boundaryIds.push(line.id);

        const ordered = start.id < end.id ? [start, end] : [end, start];
        const edgeId = 'edge:' + ordered[0].id + '|' + ordered[1].id;
        let edge = edges.get(edgeId);
        if (!edge) {
          edge = {
            id: edgeId,
            startVertexId: ordered[0].id,
            endVertexId: ordered[1].id,
            boundaryId: line.id,
            strokeWidth: panel.strokeWidth,
            kind: boundary.fixed ? 'page-border' : 'panel-border',
            halfEdgeIds: [],
          };
          edges.set(edgeId, edge);
          boundary.edgeIds.push(edgeId);
        } else if (edge.boundaryId !== line.id) {
          issues.push({ code: 'edge-boundary-conflict', message: '同じ辺に異なる境界が割り当てられています', elementId: edgeId });
        }

        const halfEdgeId = 'half:' + panel.id + ':' + i + ':' + j;
        const halfEdge: TopologyHalfEdge = {
          id: halfEdgeId,
          edgeId,
          originVertexId: start.id,
          twinId: null,
          nextId: '',
          faceId,
        };
        edge.halfEdgeIds.push(halfEdgeId);
        faceHalfEdges.push(halfEdge);
      }
    }

    if (faceHalfEdges.length < 3) {
      issues.push({ code: 'incomplete-face', message: 'コマの境界を構築できません', elementId: panel.id });
      continue;
    }
    for (let i = 0; i < faceHalfEdges.length; i++) {
      faceHalfEdges[i].nextId = faceHalfEdges[(i + 1) % faceHalfEdges.length].id;
      halfEdges.push(faceHalfEdges[i]);
    }
    faces.push({ id: faceId, panelId: panel.id, outerHalfEdgeId: faceHalfEdges[0].id });
  }

  for (const edge of edges.values()) {
    if (edge.halfEdgeIds.length > 2) {
      issues.push({ code: 'non-manifold-edge', message: '3つ以上のコマが同じ辺を共有しています', elementId: edge.id });
    }
    if (edge.halfEdgeIds.length === 2) {
      const first = halfEdges.find((item) => item.id === edge.halfEdgeIds[0]);
      const second = halfEdges.find((item) => item.id === edge.halfEdgeIds[1]);
      if (first && second) {
        first.twinId = second.id;
        second.twinId = first.id;
        if (first.originVertexId === second.originVertexId) {
          issues.push({ code: 'same-direction-twins', message: '共有辺の向きが一致しています', elementId: edge.id });
        }
      }
    }
  }

  const topology: PanelTopology = {
    version: 1,
    page: { ...page },
    vertices: Array.from(vertices.values()),
    boundaries: Array.from(boundaries.values()),
    edges: Array.from(edges.values()),
    halfEdges,
    faces,
  };
  issues.push(...validatePanelTopology(topology));
  return { topology, issues };
}

function signedArea(points: Point[]): number {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0) / 2;
}

function orientation(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const abC = orientation(a, b, c);
  const abD = orientation(a, b, d);
  const cdA = orientation(c, d, a);
  const cdB = orientation(c, d, b);
  return ((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON)) &&
    ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON));
}

const OVERLAP_TOLERANCE = 0.01;

// Length of the overlapping part when two segments lie on the same line.
// Zero when they merely touch at an endpoint or are disjoint / not collinear.
function collinearOverlapLength(a: Point, b: Point, c: Point, d: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < EPSILON) return 0;
  const distanceToLine = (p: Point) => Math.abs(orientation(a, b, p)) / length;
  if (distanceToLine(c) > OVERLAP_TOLERANCE || distanceToLine(d) > OVERLAP_TOLERANCE) return 0;
  const project = (p: Point) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / length;
  const start = Math.max(0, Math.min(project(c), project(d)));
  const end = Math.min(length, Math.max(project(c), project(d)));
  return Math.max(0, end - start);
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 < EPSILON * EPSILON ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// Strict interior test: points on (or within tolerance of) the boundary do
// not count, so vertices and edge midpoints shared between adjacent faces
// are never mistaken for overlaps.
function pointStrictlyInPolygon(p: Point, points: Point[]): boolean {
  let inside = false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (distanceToSegment(p, a, b) <= OVERLAP_TOLERANCE) return false;
    if ((a.y > p.y) !== (b.y > p.y)) {
      const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (p.x < x) inside = !inside;
    }
  }
  return inside;
}

function facesOverlap(first: Point[], second: Point[]): boolean {
  const probes = (points: Point[]): Point[] => {
    const result: Point[] = [...points];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      result.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    return result;
  };
  return probes(first).some((p) => pointStrictlyInPolygon(p, second)) ||
    probes(second).some((p) => pointStrictlyInPolygon(p, first));
}

// Minimum width of a polygon: the smallest distance between parallel
// supporting lines, approximated per edge direction. Catches sliver panels
// that an area threshold alone would allow.
export function faceMinWidth(points: Point[]): number {
  if (points.length < 3) return 0;
  let min = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < EPSILON) continue;
    let maxDistance = 0;
    for (const p of points) {
      maxDistance = Math.max(maxDistance, Math.abs(orientation(a, b, p)) / length);
    }
    min = Math.min(min, maxDistance);
  }
  return Number.isFinite(min) ? min : 0;
}

export const MIN_PANEL_AREA = 1500;
export const MIN_PANEL_WIDTH = 24;

export type FaceSize = { area: number; width: number };

export function faceSizes(topology: PanelTopology): Map<string, FaceSize> {
  const vertexMap = new Map(topology.vertices.map((item) => [item.id, item]));
  const sizes = new Map<string, FaceSize>();
  for (const face of topology.faces) {
    const loop = faceLoop(topology, face);
    const points = loop.map((item) => vertexMap.get(item.originVertexId)).filter((item): item is TopologyVertex => Boolean(item));
    sizes.set(face.id, { area: Math.abs(signedArea(points)), width: faceMinWidth(points) });
  }
  return sizes;
}

// A face violates the editing size limits when it ends below a minimum and
// shrank compared to before the edit. Faces that were already small may
// still be enlarged or left alone, so pre-existing small panels never lock
// the whole page against further boundary moves.
export function shrinksBelowMinimum(before: FaceSize | undefined, after: FaceSize): boolean {
  const areaViolation = after.area < MIN_PANEL_AREA && (!before || after.area < before.area);
  const widthViolation = after.width < MIN_PANEL_WIDTH && (!before || after.width < before.width);
  return areaViolation || widthViolation;
}

export function validatePanelTopology(topology: PanelTopology, options: { requireFullPageCoverage?: boolean } = {}): TopologyIssue[] {
  const issues: TopologyIssue[] = [];
  const checkUniqueIds = (items: { id: string }[], code: string, label: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.id || seen.has(item.id)) issues.push({ code, message: label + 'のIDが空または重複しています', elementId: item.id });
      seen.add(item.id);
    }
  };
  checkUniqueIds(topology.vertices, 'duplicate-vertex-id', '頂点');
  checkUniqueIds(topology.boundaries, 'duplicate-boundary-id', '境界');
  checkUniqueIds(topology.edges, 'duplicate-edge-id', '辺');
  checkUniqueIds(topology.halfEdges, 'duplicate-halfedge-id', 'HalfEdge');
  checkUniqueIds(topology.faces, 'duplicate-face-id', '面');

  if (!Number.isFinite(topology.page.width) || !Number.isFinite(topology.page.height) || topology.page.width <= 0 || topology.page.height <= 0) {
    issues.push({ code: 'invalid-page-size', message: 'ページサイズが不正です' });
  }
  const vertexMap = new Map(topology.vertices.map((item) => [item.id, item]));
  const vertexIds = new Set(topology.vertices.map((item) => item.id));
  const edgeIds = new Set(topology.edges.map((item) => item.id));
  const halfEdgeMap = new Map(topology.halfEdges.map((item) => [item.id, item]));
  const faceIds = new Set(topology.faces.map((item) => item.id));
  const boundaryIds = new Set(topology.boundaries.map((item) => item.id));

  for (const boundary of topology.boundaries) {
    const normalLength = Math.hypot(boundary.normal.x, boundary.normal.y);
    if (!Number.isFinite(boundary.offset) || !Number.isFinite(normalLength) || Math.abs(normalLength - 1) > 1e-4) {
      issues.push({ code: 'invalid-boundary-equation', message: '境界線の法線またはオフセットが不正です', elementId: boundary.id });
    }
    if (new Set(boundary.edgeIds).size !== boundary.edgeIds.length) {
      issues.push({ code: 'duplicate-boundary-edge', message: '境界に同じ辺が複数回登録されています', elementId: boundary.id });
    }
  }

  for (const vertex of topology.vertices) {
    if (new Set(vertex.boundaryIds).size !== vertex.boundaryIds.length) {
      issues.push({ code: 'duplicate-vertex-boundary', message: '頂点に同じ境界が複数回登録されています', elementId: vertex.id });
    }
    for (const boundaryId of vertex.boundaryIds) {
      const boundary = topology.boundaries.find(item => item.id === boundaryId);
      if (!boundary) issues.push({ code: 'missing-vertex-boundary', message: '頂点が存在しない境界を参照しています', elementId: vertex.id });
      else if (Math.abs(boundary.normal.x * vertex.x + boundary.normal.y * vertex.y - boundary.offset) > 0.01) {
        issues.push({ code: 'vertex-off-boundary', message: '頂点が所属する境界線上にありません', elementId: vertex.id });
      }
    }
    if (vertex.x < -EPSILON || vertex.y < -EPSILON || vertex.x > topology.page.width + EPSILON || vertex.y > topology.page.height + EPSILON) {
      issues.push({ code: 'vertex-out-of-page', message: 'コマの頂点がページ範囲を超えています', elementId: vertex.id });
    }
  }

  for (const edge of topology.edges) {
    if (!vertexIds.has(edge.startVertexId) || !vertexIds.has(edge.endVertexId)) {
      issues.push({ code: 'missing-edge-vertex', message: '辺の頂点が存在しません', elementId: edge.id });
    }
    if (!boundaryIds.has(edge.boundaryId)) {
      issues.push({ code: 'missing-edge-boundary', message: '辺の境界が存在しません', elementId: edge.id });
    }
    if (edge.startVertexId === edge.endVertexId) {
      issues.push({ code: 'edge-same-endpoints', message: '辺の始点と終点が同じです', elementId: edge.id });
    }
    if (new Set(edge.halfEdgeIds).size !== edge.halfEdgeIds.length) {
      issues.push({ code: 'duplicate-edge-halfedge', message: '辺に同じHalfEdgeが複数回登録されています', elementId: edge.id });
    }
    if (edge.halfEdgeIds.length < 1 || edge.halfEdgeIds.length > 2) {
      issues.push({ code: 'invalid-edge-incidence', message: '辺に接続する面の数が不正です', elementId: edge.id });
    }
    for (const halfEdgeId of edge.halfEdgeIds) {
      const halfEdge = halfEdgeMap.get(halfEdgeId);
      if (!halfEdge || halfEdge.edgeId !== edge.id) issues.push({ code: 'invalid-edge-halfedge', message: '辺とHalfEdgeの対応が不正です', elementId: edge.id });
    }
    const a = vertexMap.get(edge.startVertexId);
    const b = vertexMap.get(edge.endVertexId);
    const boundary = topology.boundaries.find((item) => item.id === edge.boundaryId);
    if (a && b && boundary) {
      const errorA = Math.abs(boundary.normal.x * a.x + boundary.normal.y * a.y - boundary.offset);
      const errorB = Math.abs(boundary.normal.x * b.x + boundary.normal.y * b.y - boundary.offset);
      if (errorA > 0.01 || errorB > 0.01) issues.push({ code: 'edge-off-boundary', message: '辺が所属する境界線上にありません', elementId: edge.id });
      if (Math.hypot(a.x - b.x, a.y - b.y) < EPSILON) issues.push({ code: 'zero-length-edge', message: '長さゼロの辺があります', elementId: edge.id });
    }
  }

  for (let i = 0; i < topology.edges.length; i++) {
    const first = topology.edges[i];
    const a = vertexMap.get(first.startVertexId), b = vertexMap.get(first.endVertexId);
    if (!a || !b) continue;
    for (let j = i + 1; j < topology.edges.length; j++) {
      const second = topology.edges[j];
      const c = vertexMap.get(second.startVertexId), d = vertexMap.get(second.endVertexId);
      if (!c || !d) continue;
      if (collinearOverlapLength(a, b, c, d) > OVERLAP_TOLERANCE) {
        issues.push({ code: 'collinear-overlapping-edges', message: '同一直線上の辺同士が重なっています', elementId: second.id });
        continue;
      }
      if (first.startVertexId === second.startVertexId || first.startVertexId === second.endVertexId || first.endVertexId === second.startVertexId || first.endVertexId === second.endVertexId) continue;
      if (segmentsCross(a, b, c, d)) issues.push({ code: 'crossing-edges', message: '境界線同士が交差しています', elementId: second.id });
    }
  }

  for (const halfEdge of topology.halfEdges) {
    if (!edgeIds.has(halfEdge.edgeId) || !vertexIds.has(halfEdge.originVertexId) || !faceIds.has(halfEdge.faceId)) {
      issues.push({ code: 'dangling-half-edge', message: 'HalfEdgeの参照先が存在しません', elementId: halfEdge.id });
    }
    const edge = topology.edges.find((item) => item.id === halfEdge.edgeId);
    if (edge && halfEdge.originVertexId !== edge.startVertexId && halfEdge.originVertexId !== edge.endVertexId) {
      issues.push({ code: 'invalid-halfedge-origin', message: 'HalfEdgeの始点が所属辺の端点ではありません', elementId: halfEdge.id });
    }
    const destination = edge ? (halfEdge.originVertexId === edge.startVertexId ? edge.endVertexId : edge.startVertexId) : null;
    const next = halfEdgeMap.get(halfEdge.nextId);
    if (!next || next.faceId !== halfEdge.faceId) {
      issues.push({ code: 'invalid-next', message: 'nextが同じ面のHalfEdgeを参照していません', elementId: halfEdge.id });
    } else if (destination && next.originVertexId !== destination) {
      issues.push({ code: 'disconnected-face-loop', message: '隣接するHalfEdgeの端点が接続していません', elementId: halfEdge.id });
    }
    if (halfEdge.twinId) {
      const twin = halfEdgeMap.get(halfEdge.twinId);
      if (!twin || twin.twinId !== halfEdge.id || twin.edgeId !== halfEdge.edgeId || twin.originVertexId !== destination) {
        issues.push({ code: 'invalid-twin', message: 'twin参照が相互または逆向きになっていません', elementId: halfEdge.id });
      }
    } else if (edge?.halfEdgeIds.length === 2) {
      issues.push({ code: 'missing-twin', message: '共有辺にtwinがありません', elementId: halfEdge.id });
    }
  }

  let totalFaceArea = 0;
  const faceLoops: { faceId: string; points: Point[] }[] = [];
  for (const face of topology.faces) {
    const visited = new Set<string>();
    let current = halfEdgeMap.get(face.outerHalfEdgeId);
    while (current && !visited.has(current.id) && visited.size <= topology.halfEdges.length) {
      if (current.faceId !== face.id) issues.push({ code: 'face-loop-owner-mismatch', message: 'コマの境界に別の面のHalfEdgeが含まれています', elementId: face.id });
      visited.add(current.id);
      current = halfEdgeMap.get(current.nextId);
      if (current?.id === face.outerHalfEdgeId) break;
    }
    if (!current || current.id !== face.outerHalfEdgeId || visited.size < 3) {
      issues.push({ code: 'invalid-face-loop', message: 'コマの境界ループが閉じていません', elementId: face.id });
    } else {
      const points = Array.from(visited).map((id) => halfEdgeMap.get(id)).filter((item): item is TopologyHalfEdge => Boolean(item)).map((item) => vertexMap.get(item.originVertexId)).filter((item): item is TopologyVertex => Boolean(item));
      faceLoops.push({ faceId: face.id, points });
      const faceArea = Math.abs(signedArea(points));
      totalFaceArea += faceArea;
      if (faceArea < 1) issues.push({ code: 'degenerate-face', message: '面積がほぼゼロのコマがあります', elementId: face.id });
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        for (let j = i + 1; j < points.length; j++) {
          if (j === i || j === (i + 1) % points.length || (j + 1) % points.length === i) continue;
          if (segmentsCross(a, b, points[j], points[(j + 1) % points.length])) {
            issues.push({ code: 'self-intersecting-face', message: 'コマの輪郭が自己交差しています', elementId: face.id });
          }
        }
      }
    }
  }

  for (let i = 0; i < faceLoops.length; i++) {
    for (let j = i + 1; j < faceLoops.length; j++) {
      if (facesOverlap(faceLoops[i].points, faceLoops[j].points)) {
        issues.push({ code: 'overlapping-faces', message: 'コマ同士が重なっています', elementId: faceLoops[j].faceId });
      }
    }
  }

  const pageArea = topology.page.width * topology.page.height;
  if (options.requireFullPageCoverage && Number.isFinite(pageArea) && pageArea > 0 && Math.abs(totalFaceArea - pageArea) > Math.max(1, pageArea * 1e-6)) {
    issues.push({ code: 'page-area-mismatch', message: 'コマ領域の合計面積がページ面積と一致しません' });
  }

  for (const boundary of topology.boundaries) {
    const expectedEdgeIds = topology.edges.filter(edge => edge.boundaryId === boundary.id).map(edge => edge.id).sort();
    const actualEdgeIds = [...boundary.edgeIds].sort();
    if (expectedEdgeIds.length !== actualEdgeIds.length || expectedEdgeIds.some((id, index) => id !== actualEdgeIds[index])) {
      issues.push({ code: 'boundary-edge-index-mismatch', message: '境界と辺の一覧が一致していません', elementId: boundary.id });
    }
    for (const edgeId of boundary.edgeIds) {
      const edge = topology.edges.find((item) => item.id === edgeId);
      if (!edge || edge.boundaryId !== boundary.id) {
        issues.push({ code: 'invalid-boundary-edge', message: '境界と辺の対応が不正です', elementId: boundary.id });
      }
    }
  }
  return issues;
}

function intersectBoundaries(a: TopologyBoundary, b: TopologyBoundary): Point | null {
  const determinant = a.normal.x * b.normal.y - a.normal.y * b.normal.x;
  if (Math.abs(determinant) < EPSILON) return null;
  return {
    x: (a.offset * b.normal.y - a.normal.y * b.offset) / determinant,
    y: (a.normal.x * b.offset - a.offset * b.normal.x) / determinant,
  };
}

export type BoundaryMoveResult =
  | { ok: true; topology: PanelTopology }
  | { ok: false; reason: string };

export function moveTopologyBoundary(
  source: PanelTopology,
  boundaryId: string,
  distance: number,
): BoundaryMoveResult {
  const selected = source.boundaries.find((item) => item.id === boundaryId);
  if (!selected) return { ok: false, reason: '移動対象の境界がありません' };
  if (selected.fixed) return { ok: false, reason: 'ページ外周は移動できません' };
  if (!Number.isFinite(distance)) return { ok: false, reason: '移動量が不正です' };

  const topology: PanelTopology = {
    version: 1,
    page: { ...source.page },
    vertices: source.vertices.map((item) => ({ ...item, boundaryIds: [...item.boundaryIds] })),
    boundaries: source.boundaries.map((item) => ({ ...item, normal: { ...item.normal }, edgeIds: [...item.edgeIds] })),
    edges: source.edges.map((item) => ({ ...item, halfEdgeIds: [...item.halfEdgeIds] })),
    halfEdges: source.halfEdges.map((item) => ({ ...item })),
    faces: source.faces.map((item) => ({ ...item })),
  };
  const moving = topology.boundaries.find((item) => item.id === boundaryId)!;
  moving.offset += distance;

  const boundaryMap = new Map(topology.boundaries.map((item) => [item.id, item]));
  for (const vertex of topology.vertices) {
    if (!vertex.boundaryIds.includes(boundaryId)) continue;
    const constraints = vertex.boundaryIds
      .map((id) => boundaryMap.get(id))
      .filter((item): item is TopologyBoundary => Boolean(item));
    let point: Point | null = null;
    for (let i = 0; i < constraints.length && !point; i++) {
      for (let j = i + 1; j < constraints.length && !point; j++) {
        point = intersectBoundaries(constraints[i], constraints[j]);
      }
    }
    if (!point) return { ok: false, reason: '境界の交点を一意に計算できません' };
    for (const constraint of constraints) {
      const error = Math.abs(constraint.normal.x * point.x + constraint.normal.y * point.y - constraint.offset);
      if (error > 0.01) return { ok: false, reason: '複数の境界拘束を同時に満たせません' };
    }
    vertex.x = point.x;
    vertex.y = point.y;
  }

  const issues = validatePanelTopology(topology);
  if (issues.length) return { ok: false, reason: issues[0].message };

  const beforeSizes = faceSizes(source);
  const afterSizes = faceSizes(topology);
  for (const [faceId, after] of afterSizes) {
    if (shrinksBelowMinimum(beforeSizes.get(faceId), after)) {
      return { ok: false, reason: `コマが小さくなりすぎます（最小面積${MIN_PANEL_AREA}・最小幅${MIN_PANEL_WIDTH}）` };
    }
  }
  return { ok: true, topology };
}

export type PanelSplit = { sourcePanelId: string; panelIds: [string, string] };

export type SplitSkipReason = 'collinear' | 'crossings' | 'too-small';

export type PanelSplitResult = {
  topology: PanelTopology;
  splits: PanelSplit[];
  issues: TopologyIssue[];
  skipReasons: SplitSkipReason[];
};

const SPLIT_ON_LINE_TOLERANCE = 0.01;

function cloneTopology(source: PanelTopology): PanelTopology {
  return {
    version: 1,
    page: { ...source.page },
    vertices: source.vertices.map((item) => ({ ...item, boundaryIds: [...item.boundaryIds] })),
    boundaries: source.boundaries.map((item) => ({ ...item, normal: { ...item.normal }, edgeIds: [...item.edgeIds] })),
    edges: source.edges.map((item) => ({ ...item, halfEdgeIds: [...item.halfEdgeIds] })),
    halfEdges: source.halfEdges.map((item) => ({ ...item })),
    faces: source.faces.map((item) => ({ ...item })),
  };
}

function faceLoop(topology: PanelTopology, face: TopologyFace): TopologyHalfEdge[] {
  const halfEdgeMap = new Map(topology.halfEdges.map((item) => [item.id, item]));
  const loop: TopologyHalfEdge[] = [];
  const visited = new Set<string>();
  let current = halfEdgeMap.get(face.outerHalfEdgeId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    loop.push(current);
    current = halfEdgeMap.get(current.nextId);
    if (current?.id === face.outerHalfEdgeId) break;
  }
  return loop;
}

// Splits one existing edge at an interior point. Both incident faces (when the
// edge is shared) get the extra half-edge inserted into their loops, and the
// new vertex is constrained by the edge's boundary and the splitting boundary.
function splitEdgeAtPoint(
  topology: PanelTopology,
  edgeId: string,
  point: Point,
  splitBoundaryId: string,
  createId: () => string,
): TopologyVertex {
  const edge = topology.edges.find((item) => item.id === edgeId)!;
  const vertex: TopologyVertex = {
    id: 'vertex:' + createId(),
    x: point.x,
    y: point.y,
    boundaryIds: [edge.boundaryId, splitBoundaryId],
  };
  topology.vertices.push(vertex);
  const secondEdge: TopologyEdge = {
    id: 'edge:' + createId(),
    startVertexId: vertex.id,
    endVertexId: edge.endVertexId,
    boundaryId: edge.boundaryId,
    strokeWidth: edge.strokeWidth,
    kind: edge.kind,
    halfEdgeIds: [],
  };
  topology.edges.push(secondEdge);
  const boundary = topology.boundaries.find((item) => item.id === edge.boundaryId);
  if (boundary && !boundary.edgeIds.includes(secondEdge.id)) boundary.edgeIds.push(secondEdge.id);

  const firstHalfEdgeIds: string[] = [];
  const secondHalfEdgeIds: string[] = [];
  for (const halfEdgeId of [...edge.halfEdgeIds]) {
    const halfEdge = topology.halfEdges.find((item) => item.id === halfEdgeId)!;
    const inserted: TopologyHalfEdge = {
      id: 'half:' + createId(),
      edgeId: '',
      originVertexId: vertex.id,
      twinId: null,
      nextId: halfEdge.nextId,
      faceId: halfEdge.faceId,
    };
    topology.halfEdges.push(inserted);
    halfEdge.nextId = inserted.id;
    if (halfEdge.originVertexId === edge.startVertexId) {
      // Traverses start -> end: first part stays on the original edge.
      inserted.edgeId = secondEdge.id;
      firstHalfEdgeIds.push(halfEdge.id);
      secondHalfEdgeIds.push(inserted.id);
    } else {
      // Traverses end -> start: first part belongs to the second edge.
      halfEdge.edgeId = secondEdge.id;
      inserted.edgeId = edge.id;
      secondHalfEdgeIds.push(halfEdge.id);
      firstHalfEdgeIds.push(inserted.id);
    }
  }
  edge.endVertexId = vertex.id;
  edge.halfEdgeIds = firstHalfEdgeIds;
  secondEdge.halfEdgeIds = secondHalfEdgeIds;
  const pairTwins = (ids: string[]) => {
    if (ids.length === 2) {
      const first = topology.halfEdges.find((item) => item.id === ids[0])!;
      const second = topology.halfEdges.find((item) => item.id === ids[1])!;
      first.twinId = second.id;
      second.twinId = first.id;
    }
  };
  pairTwins(firstHalfEdgeIds);
  pairTwins(secondHalfEdgeIds);
  return vertex;
}

// Splits faces directly on the topology (DCEL surgery) along the line through
// a and b, instead of clipping panel polygons and rebuilding. Only faces the
// segment a-b actually passes through are split (the line is extended to the
// face boundary, which is what creates T-junctions); faces the infinite line
// would cross elsewhere on the page are left unchanged. A face is split only
// when the line crosses its loop at exactly two points and both resulting
// faces meet the minimum size. Faces that the segment merely touches, runs
// along, or crosses more than twice are left unchanged.
function segmentEntersPolygon(a: Point, b: Point, points: Point[]): boolean {
  // Sample the segment interior: proper edge crossings alone miss the case
  // where the segment passes through a vertex (for example one inserted by
  // a neighboring face split earlier in the same operation).
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    if (pointStrictlyInPolygon({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, points)) return true;
  }
  if (pointStrictlyInPolygon(a, points) || pointStrictlyInPolygon(b, points)) return true;
  for (let i = 0; i < points.length; i++) {
    if (segmentsCross(a, b, points[i], points[(i + 1) % points.length])) return true;
  }
  return false;
}
export function splitPanelTopology(
  source: PanelTopology,
  a: Point,
  b: Point,
  createId: () => string,
  options: { minArea?: number; minWidth?: number } = {},
): PanelSplitResult {
  const minArea = options.minArea ?? MIN_PANEL_AREA;
  const minWidth = options.minWidth ?? MIN_PANEL_WIDTH;
  const line = lineFor(a, b);
  if (!line) return { topology: source, splits: [], issues: [], skipReasons: [] };
  const skipReasons = new Set<SplitSkipReason>();

  const topology = cloneTopology(source);
  const side = (p: Point) => line.normal.x * p.x + line.normal.y * p.y - line.offset;
  let splitBoundary: TopologyBoundary | null = null;
  const ensureSplitBoundary = (): TopologyBoundary => {
    if (!splitBoundary) {
      // The line may already exist as a boundary elsewhere on the page (for
      // example running along a neighboring panel edge). Reuse it so the new
      // edges join the same logical boundary instead of duplicating it.
      const existing = topology.boundaries.find((item) => item.id === line.id);
      if (existing) { splitBoundary = existing; return splitBoundary; }
      const vertical = Math.abs(line.normal.x) > 1 - 1e-4;
      const horizontal = Math.abs(line.normal.y) > 1 - 1e-4;
      splitBoundary = {
        id: line.id,
        normal: { ...line.normal },
        offset: line.offset,
        axis: vertical ? 'vertical' : horizontal ? 'horizontal' : 'diagonal',
        fixed: false,
        edgeIds: [],
      };
      topology.boundaries.push(splitBoundary);
    }
    return splitBoundary;
  };

  const splits: PanelSplit[] = [];
  for (const faceSnapshot of [...topology.faces]) {
    const face = topology.faces.find((item) => item.id === faceSnapshot.id);
    if (!face) continue;
    const vertexMap = new Map(topology.vertices.map((item) => [item.id, item]));
    const loop = faceLoop(topology, face);
    if (loop.length < 3) continue;
    const points = loop.map((item) => vertexMap.get(item.originVertexId)!);
    const overlapsEdge = points.some((point, i) => collinearOverlapLength(a, b, point, points[(i + 1) % points.length]) > OVERLAP_TOLERANCE);
    if (overlapsEdge) { skipReasons.add('collinear'); continue; }
    if (!segmentEntersPolygon(a, b, points)) continue;
    const sides = points.map((point) => side(point));

    type Crossing = { loopIndex: number; vertexId: string | null; edgeId: string | null; point: Point };
    const crossings: Crossing[] = [];
    let collinear = false;
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      const si = sides[i];
      const sj = sides[j];
      const onI = Math.abs(si) <= SPLIT_ON_LINE_TOLERANCE;
      const onJ = Math.abs(sj) <= SPLIT_ON_LINE_TOLERANCE;
      if (onI && onJ) { collinear = true; break; }
      if (onI) crossings.push({ loopIndex: i, vertexId: points[i].id, edgeId: null, point: points[i] });
      else if ((si > 0 && sj < 0) || (si < 0 && sj > 0)) {
        const t = si / (si - sj);
        crossings.push({
          loopIndex: i,
          vertexId: null,
          edgeId: loop[i].edgeId,
          point: { x: points[i].x + (points[j].x - points[i].x) * t, y: points[i].y + (points[j].y - points[i].y) * t },
        });
      }
    }
    if (collinear) { skipReasons.add('collinear'); continue; }
    if (crossings.length !== 2) { skipReasons.add('crossings'); continue; }

    // Both sides must keep enough area and width, mirroring the previous
    // clip-based rule and preventing sliver panels.
    const polygonFrom = (from: Crossing, to: Crossing): Point[] => {
      const result: Point[] = [from.point];
      let index = from.vertexId ? from.loopIndex : from.loopIndex + 1;
      const stop = to.vertexId ? to.loopIndex : to.loopIndex + 1;
      while (index % points.length !== stop % points.length) {
        result.push(points[index % points.length]);
        index++;
      }
      result.push(to.point);
      return result;
    };
    const polygonA = polygonFrom(crossings[0], crossings[1]);
    const polygonB = polygonFrom(crossings[1], crossings[0]);
    const areaA = Math.abs(signedArea(polygonA));
    const areaB = Math.abs(signedArea(polygonB));
    if (areaA < minArea || areaB < minArea || faceMinWidth(polygonA) < minWidth || faceMinWidth(polygonB) < minWidth) {
      skipReasons.add('too-small');
      continue;
    }

    ensureSplitBoundary();
    const resolvedVertexIds = crossings.map((crossing) => {
      if (crossing.vertexId) {
        const vertex = topology.vertices.find((item) => item.id === crossing.vertexId)!;
        if (!vertex.boundaryIds.includes(line.id)) vertex.boundaryIds.push(line.id);
        return vertex.id;
      }
      return splitEdgeAtPoint(topology, crossing.edgeId!, crossing.point, line.id, createId).id;
    });

    // The edge splits above changed this face's loop; rebuild it and locate
    // the two arcs between the crossing vertices.
    const updatedLoop = faceLoop(topology, face);
    const startA = updatedLoop.findIndex((item) => item.originVertexId === resolvedVertexIds[0]);
    const startB = updatedLoop.findIndex((item) => item.originVertexId === resolvedVertexIds[1]);
    if (startA < 0 || startB < 0) return { topology: source, splits: [], issues: [{ code: 'split-loop-mismatch', message: '分割後の境界ループを特定できません' }], skipReasons: [...skipReasons] };
    const arcFrom = (start: number, end: number): TopologyHalfEdge[] => {
      const arc: TopologyHalfEdge[] = [];
      let index = start;
      while (index !== end) {
        arc.push(updatedLoop[index]);
        index = (index + 1) % updatedLoop.length;
      }
      return arc;
    };
    const arcA = arcFrom(startA, startB);
    const arcB = arcFrom(startB, startA);
    if (!arcA.length || !arcB.length) continue;

    const panelIdA = createId();
    const panelIdB = createId();
    const faceA: TopologyFace = { id: 'face:' + panelIdA, panelId: panelIdA, outerHalfEdgeId: arcA[0].id };
    const faceB: TopologyFace = { id: 'face:' + panelIdB, panelId: panelIdB, outerHalfEdgeId: arcB[0].id };
    const splitEdge: TopologyEdge = {
      id: 'edge:' + createId(),
      startVertexId: resolvedVertexIds[0],
      endVertexId: resolvedVertexIds[1],
      boundaryId: line.id,
      strokeWidth: topology.edges.find((item) => item.id === arcA[0].edgeId)?.strokeWidth ?? 5,
      kind: 'panel-border',
      halfEdgeIds: [],
    };
    const closeA: TopologyHalfEdge = { id: 'half:' + createId(), edgeId: splitEdge.id, originVertexId: resolvedVertexIds[1], twinId: null, nextId: arcA[0].id, faceId: faceA.id };
    const closeB: TopologyHalfEdge = { id: 'half:' + createId(), edgeId: splitEdge.id, originVertexId: resolvedVertexIds[0], twinId: closeA.id, nextId: arcB[0].id, faceId: faceB.id };
    closeA.twinId = closeB.id;
    splitEdge.halfEdgeIds = [closeA.id, closeB.id];
    for (const halfEdge of arcA) halfEdge.faceId = faceA.id;
    for (const halfEdge of arcB) halfEdge.faceId = faceB.id;
    arcA[arcA.length - 1].nextId = closeA.id;
    arcB[arcB.length - 1].nextId = closeB.id;
    topology.edges.push(splitEdge);
    topology.halfEdges.push(closeA, closeB);
    ensureSplitBoundary().edgeIds.push(splitEdge.id);
    topology.faces = topology.faces.filter((item) => item.id !== face.id);
    topology.faces.push(faceA, faceB);
    splits.push({ sourcePanelId: face.panelId, panelIds: [panelIdA, panelIdB] });
  }

  if (!splits.length) return { topology: source, splits: [], issues: [], skipReasons: [...skipReasons] };
  const issues = validatePanelTopology(topology);
  if (issues.length) return { topology: source, splits: [], issues, skipReasons: [...skipReasons] };
  return { topology, splits, issues: [], skipReasons: [...skipReasons] };
}

export interface PanelNeighbor {
  panelId: string;
  edgeId: string;
}

/** Panels sharing an internal edge with the given panel. */
export function panelNeighbors(topology: PanelTopology, panelId: string): PanelNeighbor[] {
  const face = topology.faces.find((item) => item.panelId === panelId);
  if (!face) return [];
  const halfEdgeMap = new Map(topology.halfEdges.map((item) => [item.id, item]));
  const faceById = new Map(topology.faces.map((item) => [item.id, item]));
  const neighbors: PanelNeighbor[] = [];
  const seen = new Set<string>();
  let current = halfEdgeMap.get(face.outerHalfEdgeId);
  const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.twinId) {
      const twin = halfEdgeMap.get(current.twinId);
      const twinFace = twin ? faceById.get(twin.faceId) : undefined;
      if (twinFace && twinFace.panelId !== panelId && !seen.has(twinFace.panelId)) {
        seen.add(twinFace.panelId);
        neighbors.push({ panelId: twinFace.panelId, edgeId: current.edgeId });
      }
    }
    current = halfEdgeMap.get(current.nextId);
    if (current?.id === face.outerHalfEdgeId) break;
  }
  return neighbors;
}

export interface MergeResult {
  topology: PanelTopology;
  keptPanelId: string;
  removedPanelId: string;
}

/**
 * Removes an internal edge, merging the two faces it separates into one.
 * The merged face keeps `keepPanelId` (default: the first face of the
 * edge). Returns null when the edge is not an internal edge between two
 * different panels or the result would not validate.
 */
export function mergeTopologyEdge(
  topology: PanelTopology,
  edgeId: string,
  keepPanelId?: string,
): MergeResult | null {
  const edge = topology.edges.find((item) => item.id === edgeId);
  if (!edge || edge.halfEdgeIds.length !== 2) return null;
  const halfEdgeMap = new Map(topology.halfEdges.map((item) => [item.id, item]));
  const h1 = halfEdgeMap.get(edge.halfEdgeIds[0]);
  const h2 = halfEdgeMap.get(edge.halfEdgeIds[1]);
  if (!h1 || !h2 || h1.faceId === h2.faceId) return null;
  const faceById = new Map(topology.faces.map((item) => [item.id, item]));
  const face1 = faceById.get(h1.faceId);
  const face2 = faceById.get(h2.faceId);
  if (!face1 || !face2) return null;
  const kept = keepPanelId === face2.panelId ? face2 : face1;
  const removed = kept === face1 ? face2 : face1;

  // The two faces may share several edges (after earlier merges); all of
  // them disappear. Splice the loops by redirecting every surviving
  // half-edge whose next was removed to the next surviving half-edge
  // across the twin chain.
  const sharedEdges = topology.edges.filter((item) => {
    if (item.halfEdgeIds.length !== 2) return false;
    const a = halfEdgeMap.get(item.halfEdgeIds[0]);
    const b = halfEdgeMap.get(item.halfEdgeIds[1]);
    return a && b && ((a.faceId === face1.id && b.faceId === face2.id) || (a.faceId === face2.id && b.faceId === face1.id));
  });
  const removedHalfIds = new Set(sharedEdges.flatMap((item) => item.halfEdgeIds));
  const nextSurviving = (half: TopologyHalfEdge): TopologyHalfEdge | undefined => {
    let candidate = halfEdgeMap.get(half.nextId);
    const guard = new Set<string>();
    while (candidate && removedHalfIds.has(candidate.id) && !guard.has(candidate.id)) {
      guard.add(candidate.id);
      const twin = candidate.twinId ? halfEdgeMap.get(candidate.twinId) : undefined;
      if (!twin) return undefined;
      candidate = halfEdgeMap.get(twin.nextId);
    }
    return candidate;
  };

  const halfEdges: TopologyHalfEdge[] = [];
  for (const item of topology.halfEdges) {
    if (removedHalfIds.has(item.id)) continue;
    const faceId = item.faceId === removed.id ? kept.id : item.faceId;
    if (removedHalfIds.has(item.nextId)) {
      const next = nextSurviving(item);
      if (!next) return null;
      halfEdges.push({ ...item, faceId, nextId: next.id });
    } else {
      halfEdges.push(faceId === item.faceId ? item : { ...item, faceId });
    }
  }

  const removedEdgeIds = new Set(sharedEdges.map((item) => item.id));
  const edges = topology.edges.filter((item) => !removedEdgeIds.has(item.id));
  const usedEdgeIds = new Set(edges.map((item) => item.id));
  const boundaries = topology.boundaries
    .map((boundary) => ({ ...boundary, edgeIds: boundary.edgeIds.filter((id) => usedEdgeIds.has(id)) }))
    .filter((boundary) => boundary.edgeIds.length > 0);
  const boundaryById = new Map(boundaries.map((item) => [item.id, item]));

  // Recompute each vertex's boundary constraints from its incident edges,
  // and drop vertices left without any edge.
  const incidentBoundaries = new Map<string, Set<string>>();
  for (const item of edges) {
    for (const vertexId of [item.startVertexId, item.endVertexId]) {
      if (!incidentBoundaries.has(vertexId)) incidentBoundaries.set(vertexId, new Set());
      if (boundaryById.has(item.boundaryId)) incidentBoundaries.get(vertexId)!.add(item.boundaryId);
    }
  }
  const vertices = topology.vertices
    .filter((vertex) => incidentBoundaries.has(vertex.id))
    .map((vertex) => ({ ...vertex, boundaryIds: [...(incidentBoundaries.get(vertex.id) ?? [])] }));

  const keptOuter = halfEdges.some((item) => item.id === kept.outerHalfEdgeId)
    ? kept.outerHalfEdgeId
    : halfEdges.find((item) => item.faceId === kept.id)?.id;
  if (!keptOuter) return null;
  const faces = topology.faces
    .filter((item) => item.id !== removed.id)
    .map((item) => (item.id === kept.id ? { ...item, outerHalfEdgeId: keptOuter } : item));

  const merged: PanelTopology = {
    version: 1,
    page: { ...topology.page },
    vertices,
    boundaries,
    edges,
    halfEdges,
    faces,
  };
  // A merge that would enclose another panel (creating a hole) or pinch
  // the merged panel to a single point fails validation and is rejected.
  if (validatePanelTopology(merged).length) return null;
  return { topology: merged, keptPanelId: kept.panelId, removedPanelId: removed.panelId };
}

export function topologyToPanels(topology: PanelTopology, strokeWidth = 5, previousPanels: Panel[] = []): Panel[] {
  const halfEdgeMap = new Map(topology.halfEdges.map((item) => [item.id, item]));
  const vertexMap = new Map(topology.vertices.map((item) => [item.id, item]));
  const previousById = new Map(previousPanels.map((panel) => [panel.id, panel]));
  return topology.faces.map((face) => {
    const points: Point[] = [];
    const visited = new Set<string>();
    let current = halfEdgeMap.get(face.outerHalfEdgeId);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const vertex = vertexMap.get(current.originVertexId);
      if (vertex) points.push({ x: vertex.x, y: vertex.y });
      current = halfEdgeMap.get(current.nextId);
      if (current?.id === face.outerHalfEdgeId) break;
    }
    const previous = previousById.get(face.panelId);
    return {
      id: face.panelId,
      points,
      strokeWidth: previous?.strokeWidth ?? strokeWidth,
      ...(previous?.fill !== undefined ? { fill: previous.fill } : {}),
      ...(previous?.borderColor !== undefined ? { borderColor: previous.borderColor } : {}),
      ...(previous?.borderWidth !== undefined ? { borderWidth: previous.borderWidth } : {}),
      ...(previous?.borderVisible !== undefined ? { borderVisible: previous.borderVisible } : {}),
    };
  });
}
