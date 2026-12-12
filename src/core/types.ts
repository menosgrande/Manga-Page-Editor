export type Point = { x: number; y: number };
export type Panel = {
  id: string; points: Point[]; strokeWidth: number;
  /** Per-panel appearance overrides; undefined follows the page settings. */
  fill?: string; borderColor?: string; borderWidth?: number; borderVisible?: boolean;
};
export type TopologyVertex = { id: string; x: number; y: number; boundaryIds: string[] };
export type TopologyBoundary = { id: string; normal: Point; offset: number; axis: 'vertical' | 'horizontal' | 'diagonal'; fixed: boolean; edgeIds: string[] };
export type TopologyEdge = { id: string; startVertexId: string; endVertexId: string; boundaryId: string; strokeWidth: number; kind: 'panel-border' | 'page-border'; halfEdgeIds: string[] };
export type TopologyHalfEdge = { id: string; edgeId: string; originVertexId: string; twinId: string | null; nextId: string; faceId: string };
export type TopologyFace = { id: string; panelId: string; outerHalfEdgeId: string };
export type PanelTopology = { version: 1; page: { width: number; height: number }; vertices: TopologyVertex[]; boundaries: TopologyBoundary[]; edges: TopologyEdge[]; halfEdges: TopologyHalfEdge[]; faces: TopologyFace[] };

export type ImageAsset = { id: string; src: string; name: string; width: number; height: number; hasAlpha?: boolean };
export type ImageItem = {
  id: string; assetId?: string; src?: string; name: string; x: number; y: number;
  width: number; height: number; rotation: number; panelId: string | null; opacity: number; keepAspectRatio?: boolean; flipX?: boolean;
  zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string;
  coverMode?: boolean;
  /** Panel background state: cover is maintained, the image sits at the
   * back of its panel, and it cannot be grabbed until selected. Panning
   * and zooming to adjust the framing stays available once selected. */
  backgroundFixed?: boolean;
};
export type Bubble = {
  id: string; x: number; y: number; width: number; height: number;
  tailX: number; tailY: number; text: string; fontSize: number;
  vertical: boolean; kind: 'oval' | 'shout' | 'rounded' | 'rect' | 'cloud' | 'hex' | 'tag'; fontFamily?: string;
  /** Hand-drawn wobble of the outline, 0 (clean) to 1. Seed fixes the pattern. */
  wobble?: number; wobbleSeed?: number;
  /** Bubble appearance. fill 'none' makes a frameless text bubble. */
  fill?: string; strokeColor?: string; strokeWidth?: number; halo?: boolean;
  textColor?: string; bold?: boolean; textStrokeColor?: string; textStrokeWidth?: number;
  /** Outer (second) text outline for the double-outline manga style. */
  textStroke2Color?: string; textStroke2Width?: number;
  /** Color of the bubble halo (white outline by default). */
  haloColor?: string;
  /** Draw a second frame line around the bubble body in the frame color. */
  doubleFrame?: boolean;
  /** Thought bubble: no wedge tail, a trail of shrinking circles instead. */
  thoughtTail?: boolean;
  tailWidth?: number; tailLength?: number; tailFixed?: boolean; tailHidden?: boolean; lineSpacing?: number; letterSpacing?: number;
  extraTails?: { x: number; y: number }[]; tailCurve?: number; tailSharpness?: number; cloudBumps?: number; shoutSpikes?: number;
  /** Shout spikes: outer radius (凸, spike tips) and inner radius (凹,
   * valleys), as ratios of the bubble body size. Default 1 / 0.7. */
  shoutOuter?: number; shoutInner?: number;
  /** Legacy valley depth (inner = 1 - depth); read-only fallback. */
  shoutDepth?: number;
  zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string;
  /** Panel this bubble belongs to (layer grouping); null/undefined = loose. */
  panelId?: string | null;
  /** Clip the bubble body to its panel; text shifts inside to stay readable. */
  clipToPanel?: boolean;
  textOffsetX?: number; textOffsetY?: number;
};
export type PanelBorderSettings = { color: string; visible: boolean; width: number; outerWidth: number; gutter: number; fill: string };
export type PageData = {
  id: string;
  page: { width: number; height: number; background: string; panelBorder?: PanelBorderSettings; backgroundAssetId?: string };
  panels: Panel[]; images: ImageItem[]; bubbles: Bubble[]; topology?: PanelTopology;
};
export type Project = {
  version: 3;
  pages: PageData[];
  assets: ImageAsset[];
};
export type LegacyProject = {
  version: 1;
  page: { width: number; height: number; background: string };
  panels: Panel[]; images: ImageItem[]; bubbles: Bubble[];
};
export const PAGE_W = 800;
export const PAGE_H = 1131;
export const uid = () => crypto.randomUUID();
