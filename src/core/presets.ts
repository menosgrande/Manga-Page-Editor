import { panelBounds, remapImageToBounds, panelDisplayBounds } from './image-placement';
import { buildPanelTopology, validatePanelTopology } from './topology';
import type { PageData, Panel } from './types';

// Panel layout presets. A preset is a set of panel polygons in normalized
// page coordinates (0..1) that tile the page exactly, so applying one is
// just scaling the polygons to the page size and rebuilding the shared
// topology: the result stays fully editable (boundary drags, further
// splits, T-junctions) instead of being a fixed picture.

export interface PanelPreset {
  id: string;
  name: string;
  category: string;
  panels: {
    points: [number, number][];
    /** Per-panel appearance the preset carries (e.g. a frameless title band). */
    fill?: string;
    borderVisible?: boolean;
  }[];
}

type Pt = [number, number];

const rect = (x: number, y: number, w: number, h: number): { points: Pt[] } => ({
  points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
});

const poly = (points: Pt[]): { points: Pt[] } => ({ points });

/** Rows of rectangles: each row is [heightFraction, ...columnFractions]. */
const rows = (...specs: number[][]): { points: Pt[] }[] => {
  const out: { points: Pt[] }[] = [];
  let y = 0;
  for (const [h, ...cols] of specs) {
    let x = 0;
    for (const w of cols) {
      out.push(rect(x, y, w, h));
      x += w;
    }
    y += h;
  }
  return out;
};

/** Columns of rectangles: each column is [widthFraction, ...rowFractions]. */
const cols = (...specs: number[][]): { points: Pt[] }[] => {
  const out: { points: Pt[] }[] = [];
  let x = 0;
  for (const [w, ...rs] of specs) {
    let y = 0;
    for (const h of rs) {
      out.push(rect(x, y, w, h));
      y += h;
    }
    x += w;
  }
  return out;
};

const T = 1 / 3;
const Q = 1 / 4;

export const PANEL_PRESETS: PanelPreset[] = [
  // 基本
  { id: 'preset-01', name: '1コマ', category: '基本', panels: [rect(0, 0, 1, 1)] },
  { id: 'preset-02', name: '上下2分割', category: '基本', panels: rows([0.5, 1], [0.5, 1]) },
  { id: 'preset-03', name: '上下3分割', category: '基本', panels: rows([T, 1], [T, 1], [T, 1]) },
  { id: 'preset-04', name: '上下4分割', category: '基本', panels: rows([Q, 1], [Q, 1], [Q, 1], [Q, 1]) },
  { id: 'preset-05', name: '上下5分割', category: '基本', panels: rows([0.2, 1], [0.2, 1], [0.2, 1], [0.2, 1], [0.2, 1]) },
  { id: 'preset-06', name: '左右2分割', category: '基本', panels: cols([0.5, 1], [0.5, 1]) },
  { id: 'preset-07', name: '左右3分割', category: '基本', panels: cols([T, 1], [T, 1], [T, 1]) },
  { id: 'preset-08', name: '2×2', category: '基本', panels: rows([0.5, 0.5, 0.5], [0.5, 0.5, 0.5]) },
  // Title band + 2x2, after a finished one-page layout: the title sits
  // in its own frameless strip across the top (about an eighth of the
  // page height), and the four panels below share the rest evenly.
  // The strip is a real panel, so its height stays boundary-draggable.
  { id: 'preset-43', name: 'タイトル＋2×2', category: '基本', panels: [
    { ...rect(0, 0, 1, 0.13), fill: '#ffffff', borderVisible: false },
    rect(0, 0.13, 0.5, 0.435), rect(0.5, 0.13, 0.5, 0.435),
    rect(0, 0.565, 0.5, 0.435), rect(0.5, 0.565, 0.5, 0.435),
  ] },
  { id: 'preset-09', name: '2列×3段', category: '基本', panels: rows([T, 0.5, 0.5], [T, 0.5, 0.5], [T, 0.5, 0.5]) },
  { id: 'preset-10', name: '3列×2段', category: '基本', panels: rows([0.5, T, T, T], [0.5, T, T, T]) },
  { id: 'preset-11', name: '3×3', category: '基本', panels: rows([T, T, T, T], [T, T, T, T], [T, T, T, T]) },

  // 比率
  { id: 'preset-12', name: '上大・下小', category: '比率', panels: rows([0.58, 1], [0.42, 1]) },
  { id: 'preset-13', name: '上小・下大', category: '比率', panels: rows([0.42, 1], [0.58, 1]) },
  { id: 'preset-14', name: '左大・右小', category: '比率', panels: cols([0.58, 1], [0.42, 1]) },
  { id: 'preset-15', name: '左小・右大', category: '比率', panels: cols([0.42, 1], [0.58, 1]) },
  { id: 'preset-16', name: '中央大（縦）', category: '比率', panels: rows([0.24, 1], [0.52, 1], [0.24, 1]) },
  { id: 'preset-17', name: '中央大（横）', category: '比率', panels: cols([0.24, 1], [0.52, 1], [0.24, 1]) },
  { id: 'preset-18', name: '上1・下2', category: '比率', panels: rows([0.5, 1], [0.5, 0.5, 0.5]) },
  { id: 'preset-19', name: '上2・下1', category: '比率', panels: rows([0.5, 0.5, 0.5], [0.5, 1]) },
  { id: 'preset-20', name: '左1・右2', category: '比率', panels: cols([0.5, 1], [0.5, 0.5, 0.5]) },
  { id: 'preset-21', name: '左2・右1', category: '比率', panels: cols([0.5, 0.5, 0.5], [0.5, 1]) },
  { id: 'preset-22', name: '上1・中2・下1', category: '比率', panels: rows([T, 1], [T, 0.5, 0.5], [T, 1]) },
  { id: 'preset-23', name: '上2・中1・下2', category: '比率', panels: rows([T, 0.5, 0.5], [T, 1], [T, 0.5, 0.5]) },
  { id: 'preset-24', name: '上3・下1', category: '比率', panels: rows([0.5, T, T, T], [0.5, 1]) },
  { id: 'preset-25', name: '上1・下3', category: '比率', panels: rows([0.5, 1], [0.5, T, T, T]) },
  { id: 'preset-26', name: '4段交互A', category: '比率', panels: rows([Q, 1], [Q, 0.5, 0.5], [Q, 1], [Q, 0.5, 0.5]) },
  { id: 'preset-27', name: '4段交互B', category: '比率', panels: rows([Q, 0.5, 0.5], [Q, 1], [Q, 0.5, 0.5], [Q, 1]) },
  { id: 'preset-28', name: '田の字＋下1', category: '比率', panels: rows([0.33, 0.5, 0.5], [0.33, 0.5, 0.5], [0.34, 1]) },
  { id: 'preset-29', name: '上1＋田の字', category: '比率', panels: rows([0.34, 1], [0.33, 0.5, 0.5], [0.33, 0.5, 0.5]) },
  { id: 'preset-30', name: '中央細3列', category: '比率', panels: cols([0.42, 1], [0.16, 1], [0.42, 1]) },
  { id: 'preset-31', name: '左大・右2（比率）', category: '比率', panels: cols([0.58, 1], [0.42, 0.44, 0.56]) },
  { id: 'preset-32', name: '階段3段', category: '比率', panels: rows([T, 0.56, 0.44], [T, 0.44, 0.56], [T, 0.56, 0.44]) },
  { id: 'preset-33', name: '階段4段', category: '比率', panels: rows([Q, 0.56, 0.44], [Q, 0.44, 0.56], [Q, 0.56, 0.44], [Q, 0.44, 0.56]) },

  // 斜め
  { id: 'preset-34', name: '斜め2分割（右上がり）', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [1, 0.35], [0, 0.65]]),
    poly([[0, 0.65], [1, 0.35], [1, 1], [0, 1]]),
  ] },
  { id: 'preset-35', name: '斜め2分割（右下がり）', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [1, 0.65], [0, 0.35]]),
    poly([[0, 0.35], [1, 0.65], [1, 1], [0, 1]]),
  ] },
  { id: 'preset-36', name: '斜め3分割', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [1, 0.2], [0, 0.45]]),
    poly([[0, 0.45], [1, 0.2], [1, 0.55], [0, 0.8]]),
    poly([[0, 0.8], [1, 0.55], [1, 1], [0, 1]]),
  ] },
  { id: 'preset-37', name: '斜め帯', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [1, 0.25], [0, 0.4]]),
    poly([[0, 0.4], [1, 0.25], [1, 0.6], [0, 0.75]]),
    poly([[0, 0.75], [1, 0.6], [1, 1], [0, 1]]),
  ] },
  { id: 'preset-38', name: '上斜め・下2', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [1, 0.3], [0, 0.55]]),
    poly([[0, 0.55], [0.5, 0.425], [0.5, 1], [0, 1]]),
    poly([[0.5, 0.425], [1, 0.3], [1, 1], [0.5, 1]]),
  ] },
  { id: 'preset-39', name: '斜めZ', category: '斜め', panels: [
    poly([[0, 0], [0.5, 0], [0.5, 0.45], [0, 0.45]]),
    poly([[0.5, 0], [1, 0], [1, 0.25], [0.5, 0.45]]),
    poly([[0, 0.45], [0.5, 0.45], [1, 0.25], [1, 1], [0, 1]]),
  ] },
  { id: 'preset-40', name: '交差斜め（X）', category: '斜め', panels: [
    poly([[0, 0], [1, 0], [0.5, 0.5]]),
    poly([[1, 0], [1, 1], [0.5, 0.5]]),
    poly([[1, 1], [0, 1], [0.5, 0.5]]),
    poly([[0, 1], [0, 0], [0.5, 0.5]]),
  ] },

  // 変則
  { id: 'preset-41', name: '凸型', category: '変則', panels: [
    rect(0, 0, T, 0.4),
    rect(T, 0, T, 0.6),
    rect(2 * T, 0, T, 0.4),
    poly([[0, 0.4], [T, 0.4], [T, 0.6], [2 * T, 0.6], [2 * T, 1], [0, 1]]),
    rect(2 * T, 0.4, T, 0.6),
  ] },
  { id: 'preset-42', name: '凹型', category: '変則', panels: [
    rect(0, 0, T, 0.6),
    rect(T, 0, T, 0.4),
    rect(2 * T, 0, T, 0.6),
    poly([[T, 0.4], [2 * T, 0.4], [2 * T, 0.6], [1, 0.6], [1, 1], [0, 1], [0, 0.6], [T, 0.6]]),
  ] },
];

/**
 * Panels in manga reading order, by recursive XY-cut: a clean horizontal
 * cut separates rows (top row first); otherwise a clean vertical cut
 * separates columns (right column first, finished before moving left).
 * Row-bucketing by rounded top used to interleave a tall left panel
 * between the two right panels, and a small top offset could flip
 * left/right. Layouts with no clean cut fall back to top-then-right.
 */
export function readingOrderPanels(panels: Panel[]): Panel[] {
  if (panels.length < 2) return [...panels];
  type Item = { panel: Panel; left: number; right: number; top: number; bottom: number };
  const items: Item[] = panels.map((panel) => {
    const b = panelBounds(panel.points);
    return { panel, left: b.left, right: b.left + b.width, top: b.top, bottom: b.top + b.height };
  });
  const eps = 2;
  const cut = (group: Item[]): Item[] => {
    if (group.length < 2) return group;
    // Horizontal cut: topmost line no panel crosses.
    const hCandidates = [...new Set(group.map((i) => i.bottom))].sort((a, b) => a - b);
    for (const y of hCandidates) {
      const top = group.filter((i) => i.bottom <= y + eps);
      const bottom = group.filter((i) => i.top >= y - eps);
      if (top.length && bottom.length && top.length + bottom.length === group.length) {
        return [...cut(top), ...cut(bottom)];
      }
    }
    // Vertical cut: rightmost line no panel crosses; right side first.
    const vCandidates = [...new Set(group.map((i) => i.left))].sort((a, b) => b - a);
    for (const x of vCandidates) {
      const right = group.filter((i) => i.left >= x - eps);
      const left = group.filter((i) => i.right <= x + eps);
      if (right.length && left.length && right.length + left.length === group.length) {
        return [...cut(right), ...cut(left)];
      }
    }
    // No clean cut (overlapping or diagonal layouts): nearest-row order.
    const pageTop = Math.min(...group.map((i) => i.top));
    const pageBottom = Math.max(...group.map((i) => i.bottom));
    const rowTolerance = Math.max(1, (pageBottom - pageTop) * 0.035);
    return [...group].sort((a, b) => {
      const rowA = Math.round((a.top - pageTop) / rowTolerance);
      const rowB = Math.round((b.top - pageTop) / rowTolerance);
      if (rowA !== rowB) return rowA - rowB;
      return b.left - a.left;
    });
  };
  return cut(items).map((i) => i.panel);
}

export function presetPanels(
  preset: PanelPreset,
  size: { width: number; height: number },
  createId: () => string,
): Panel[] {
  return preset.panels.map((panel) => ({
    id: createId(),
    points: panel.points.map(([x, y]) => ({ x: x * size.width, y: y * size.height })),
    strokeWidth: 5,
    ...(panel.fill !== undefined ? { fill: panel.fill } : {}),
    ...(panel.borderVisible !== undefined ? { borderVisible: panel.borderVisible } : {}),
  }));
}

/** Per-image destination in the new preset's reading-order list; null means unclip. */
export type PresetImageAssignments = Record<string, number | null>;

/**
 * Suggests the former reading-order mapping for the confirmation UI.
 * The result is only a proposal: callers must pass the user's reviewed
 * assignments to applyPresetToPage.
 */
export function suggestPresetImageAssignments(
  page: PageData,
  preset: PanelPreset,
): PresetImageAssignments {
  const oldOrder = readingOrderPanels(page.panels);
  const assignments: PresetImageAssignments = {};
  for (const image of page.images) {
    if (image.panelId === null) continue;
    const oldIndex = oldOrder.findIndex((panel) => panel.id === image.panelId);
    assignments[image.id] = oldIndex >= 0 && oldIndex < preset.panels.length ? oldIndex : null;
  }
  return assignments;
}

/**
 * Applies a preset to a page using explicit per-image destinations.
 * A destination is an index in the new layout's reading-order list;
 * null (or a missing assignment) leaves the image at its current
 * coordinates and removes its panel clipping. Bubbles stay put.
 */
export function applyPresetToPage(
  page: PageData,
  preset: PanelPreset,
  createId: () => string,
  imageAssignments: PresetImageAssignments = {},
): PageData {
  const size = { width: page.page.width, height: page.page.height };
  const panels = presetPanels(preset, size, createId);
  const topology = buildPanelTopology(panels, size).topology;
  const errors = validatePanelTopology(topology, { requireFullPageCoverage: true });
  if (errors.length) {
    throw new Error(`プリセット「${preset.name}」を適用できませんでした`);
  }
  const newOrder = readingOrderPanels(panels);
  const gutter = page.page.panelBorder?.gutter ?? 0;
  const oldTopology = gutter > 0 ? (page.topology ?? buildPanelTopology(page.panels, size).topology) : undefined;
  const oldBoundsByPanel = new Map(page.panels.map((panel) => [panel.id,
    oldTopology ? panelDisplayBounds(oldTopology, panel.id, gutter) : panelBounds(panel.points)]));

  const images = page.images.map((image) => {
    if (!image.panelId) return image;
    const targetIndex = imageAssignments[image.id];
    const target = targetIndex === null || targetIndex === undefined ? undefined : newOrder[targetIndex];
    if (!target) return { ...image, panelId: null };
    const oldBounds = oldBoundsByPanel.get(image.panelId);
    const newBounds = gutter > 0 ? panelDisplayBounds(topology, target.id, gutter) : panelBounds(target.points);
    if (!oldBounds || oldBounds.width <= 0 || oldBounds.height <= 0) {
      return { ...image, panelId: target.id };
    }
    return { ...remapImageToBounds(image, oldBounds, newBounds), panelId: target.id };
  });

  const oldOrder = readingOrderPanels(page.panels);
  const bubbles = page.bubbles.map((bubble) => {
    if (!bubble.panelId) return bubble;
    const oldIndex = oldOrder.findIndex((panel) => panel.id === bubble.panelId);
    return { ...bubble, panelId: oldIndex >= 0 && oldIndex < newOrder.length ? newOrder[oldIndex].id : null };
  });
  return { ...page, panels, topology, images, bubbles };
}
