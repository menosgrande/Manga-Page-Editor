export type Point = { x: number; y: number };
export type Panel = {
  id: string; points: Point[]; strokeWidth: number;
  /** Per-panel appearance overrides; undefined follows the page settings. */
  fill?: string; borderColor?: string; borderWidth?: number; borderVisible?: boolean;
  borderStyle?: 'solid' | 'dashed' | 'double' | 'rounded';
};
export type TopologyVertex = { id: string; x: number; y: number; boundaryIds: string[] };
export type TopologyBoundary = { id: string; normal: Point; offset: number; axis: 'vertical' | 'horizontal' | 'diagonal'; fixed: boolean; edgeIds: string[] };
export type TopologyEdge = { id: string; startVertexId: string; endVertexId: string; boundaryId: string; strokeWidth: number; kind: 'panel-border' | 'page-border'; halfEdgeIds: string[] };
export type TopologyHalfEdge = { id: string; edgeId: string; originVertexId: string; twinId: string | null; nextId: string; faceId: string };
export type TopologyFace = { id: string; panelId: string; outerHalfEdgeId: string };
export type PanelTopology = { version: 1; page: { width: number; height: number }; vertices: TopologyVertex[]; boundaries: TopologyBoundary[]; edges: TopologyEdge[]; halfEdges: TopologyHalfEdge[]; faces: TopologyFace[] };

export type ImageAsset = {
  id: string; src: string; name: string; width: number; height: number; hasAlpha?: boolean;
  /** Registered in the material library: kept in the saved project and the
   * autosave even while nothing places it. Assets without this flag (a
   * replaced image's old source, say) drop out of the save once unreferenced. */
  library?: boolean;
};
export type ImageItem = {
  id: string; assetId?: string; src?: string; name: string; x: number; y: number;
  width: number; height: number; rotation: number; panelId: string | null; opacity: number; keepAspectRatio?: boolean; flipX?: boolean;
  zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string;
  coverMode?: boolean;
  /** Focal point in image coordinates, 0..1. Cover remaps keep this
   * point at the same relative position in the panel; undefined =
   * derived from the panel center on first remap. */
  focalX?: number; focalY?: number;
  /** Monochrome / contrast adjustment for print conversion. Contrast 1 = unchanged. */
  grayscale?: boolean; contrast?: number;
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
  /** Bubble appearance. fill 'none' with strokeWidth 0 is frameless text; fill 'none' alone is a transparent bubble that keeps its outline. */
  fill?: string; /** Fill opacity 0..1. New bubbles default to 0.9: a slightly
   * translucent white lets color art breathe through the outline
   * instead of pasting a solid white shape over it. */
  fillOpacity?: number; strokeColor?: string; strokeWidth?: number; halo?: boolean;
  /** Dotted outline for whispering voices (ささやき), wavy outline for
   * trembling voices (震え声, glyphs jitter too). Default solid. */
  strokeStyle?: 'solid' | 'dotted' | 'wavy';
  /** Arc curvature of the lettering, -1..1 (描き文字の弧状変形). */
  textArc?: number;
  /** Per-glyph rotation in degrees (描き文字の文字ごと角度) and its deterministic jitter range. */
  glyphRotation?: number; glyphRotationJitter?: number;
  textColor?: string; bold?: boolean; italic?: boolean;
  /** Line alignment: start/center/end = left/center/right for horizontal
   * text, top/center/bottom for vertical. Default center. */
  textAlign?: 'start' | 'center' | 'end';
  textStrokeColor?: string; textStrokeWidth?: number;
  /** Outer (second) text outline for the double-outline manga style. */
  textStroke2Color?: string; textStroke2Width?: number;
  /** Color of the bubble halo (white outline by default). */
  haloColor?: string;
  /** Draw a second frame line around the bubble body in the frame color. */
  doubleFrame?: boolean;
  /** Thought bubble: no wedge tail, a trail of shrinking circles instead. */
  thoughtTail?: boolean;
  tailWidth?: number; tailLength?: number; tailFixed?: boolean; tailHidden?: boolean; lineSpacing?: number; letterSpacing?: number;
  /** Bluntness of the body outline, 0 (pointy) to 1 (very blunt/round).
   * Undefined renders at the default 0.35. */
  bluntness?: number;
  /** Bluntness of the tail tip, 0 (needle) to 1 (wide, blunt wedge):
   * widens the tail base so the tip angle opens up. Default 0.35. */
  tailBluntness?: number;
  extraTails?: { x: number; y: number; baseAngle?: number }[]; tailCurve?: number; tailSharpness?: number; cloudBumps?: number; shoutSpikes?: number;
  /** Tail base (つけ根) offset in radians from where the tail axis exits
   * the body, along the outline. 0/undefined = base centered on the axis.
   * Lets the base sit on the side of the bubble while the tip points at
   * the speaker, instead of the whole tail stretching from the center. */
  tailBaseAngle?: number;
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
  /** Size was set by hand (handles / numeric): text edits no longer refit it. */
  manualSize?: boolean;
  /** Speaker name from script assembly; informational, not rendered. */
  speaker?: string;
};
/** Effect lines (効果線): concentration lines or speed lines in a box,
 * clipped to their panel when they have one. */
export type EffectItem = {
  id: string; kind: 'concentration' | 'speed';
  x: number; y: number; width: number; height: number;
  panelId: string | null;
  color?: string; opacity?: number;
  /** Number of lines. */
  density?: number;
  /** Concentration: clear-center radius as a ratio of the box radius. */
  innerRadius?: number;
  /** Speed lines: direction in degrees (0 = left to right). */
  angle?: number;
  lineWidth?: number;
  /** Pattern seed; re-rolling changes the line arrangement. */
  seed?: number;
  zIndex?: number; hidden?: boolean; locked?: boolean; groupId?: string;
};
export type PanelArea = { x: number; y: number; width: number; height: number };
export type PanelBorderSettings = { color: string; visible: boolean; width: number; outerWidth: number; gutter: number; fill: string; borderStyle?: 'solid' | 'dashed' | 'double' | 'rounded' };
export type PageData = {
  id: string;
  page: { width: number; height: number; background: string; panelBorder?: PanelBorderSettings; backgroundAssetId?: string; pageNumber?: boolean; /** Print settings in page px: bleed included in the page size, safe margin inside the trim line. */ print?: { bleed: number; safe: number }; /** Panel-layout area; undefined = whole page. Contents move only on fit. */ panelArea?: PanelArea };
  panels: Panel[]; images: ImageItem[]; bubbles: Bubble[]; effects?: EffectItem[]; topology?: PanelTopology;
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
