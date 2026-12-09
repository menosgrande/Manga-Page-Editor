import { clampPan, coverFit, coversBounds, panelBounds } from './image-placement';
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
  panels: { points: [number, number][] }[];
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
  { id: 'preset-09', name: '2列×3段', category: '基本', panels: rows([T, 0.5, 0.5], [T, 0.5, 0.5], [T, 0.5, 0.5]) },
  { id: 'preset-10', name: '3列×2段', category: '基本', panels: rows([0.5, T, T, T], [0.5, T, T, T]) },
  { id: 'preset-11', name: '3×3', category: '基本', panels: rows([T, T, T, T], [T, T, T, T], [T, T, T, T]) },

  // 比率
  { id: 'preset-12', name: '上大・下小', category: '比率', panels: rows([0.62, 1], [0.38, 1]) },
  { id: 'preset-13', name: '上小・下大', category: '比率', panels: rows([0.38, 1], [0.62, 1]) },
  { id: 'preset-14', name: '左大・右小', category: '比率', panels: cols([0.62, 1], [0.38, 1]) },
  { id: 'preset-15', name: '左小・右大', category: '比率', panels: cols([0.38, 1], [0.62, 1]) },
  { id: 'preset-16', name: '中央大（縦）', category: '比率', panels: rows([0.2, 1], [0.6, 1], [0.2, 1]) },
  { id: 'preset-17', name: '中央大（横）', category: '比率', panels: cols([0.2, 1], [0.6, 1], [0.2, 1]) },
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
  { id: 'preset-31', name: '左大・右2（比率）', category: '比率', panels: cols([0.62, 1], [0.38, 0.4, 0.6]) },
  { id: 'preset-32', name: '階段3段', category: '比率', panels: rows([T, 0.6, 0.4], [T, 0.4, 0.6], [T, 0.6, 0.4]) },
  { id: 'preset-33', name: '階段4段', category: '比率', panels: rows([Q, 0.6, 0.4], [Q, 0.4, 0.6], [Q, 0.6, 0.4], [Q, 0.4, 0.6]) },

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

/** Panels in manga reading order: top row first, right-to-left per row. */
export function readingOrderPanels(panels: Panel[]): Panel[] {
  return [...panels].sort((a, b) => {
    const ba = panelBounds(a.points);
    const bb = panelBounds(b.points);
    const rowA = Math.round(ba.top / 40);
    const rowB = Math.round(bb.top / 40);
    if (rowA !== rowB) return rowA - rowB;
    return bb.left - ba.left;
  });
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
  }));
}

/**
 * Applies a preset to a page: replaces the panel layout and topology,
 * moves each clipped image to the panel with the same reading-order
 * index in the new layout (re-covering it if it covered its old panel),
 * and unclips images that have no counterpart. Bubbles stay put.
 */
export function applyPresetToPage(
  page: PageData,
  preset: PanelPreset,
  createId: () => string,
): PageData {
  const size = { width: page.page.width, height: page.page.height };
  const panels = presetPanels(preset, size, createId);
  const topology = buildPanelTopology(panels, size).topology;
  const errors = validatePanelTopology(topology);
  if (errors.length) {
    throw new Error(`プリセット「${preset.name}」を適用できませんでした`);
  }
  const oldOrder = readingOrderPanels(page.panels);
  const newOrder = readingOrderPanels(panels);
  const oldBoundsByPanel = new Map(page.panels.map((panel) => [panel.id, panelBounds(panel.points)]));

  const images = page.images.map((image) => {
    if (!image.panelId) return image;
    const oldIndex = oldOrder.findIndex((panel) => panel.id === image.panelId);
    const target = oldIndex >= 0 ? newOrder[oldIndex] : undefined;
    if (!target) return { ...image, panelId: null };
    const oldBounds = oldBoundsByPanel.get(image.panelId);
    const newBounds = panelBounds(target.points);
    if (!oldBounds || oldBounds.width <= 0 || oldBounds.height <= 0) {
      return { ...image, panelId: target.id };
    }
    const aspect = image.width / image.height;
    const relativeCenterX = (image.x + image.width / 2 - oldBounds.left) / oldBounds.width;
    const relativeCenterY = (image.y + image.height / 2 - oldBounds.top) / oldBounds.height;
    const covered = image.rotation === 0 && coversBounds(image, oldBounds);
    let width: number;
    if (covered) {
      const oldBase = coverFit(aspect, oldBounds);
      const zoomRatio = oldBase.width > 0 ? image.width / oldBase.width : 1;
      width = coverFit(aspect, newBounds).width * zoomRatio;
    } else {
      width = image.width * Math.min(newBounds.width / oldBounds.width, newBounds.height / oldBounds.height);
    }
    const height = width / aspect;
    let placement = {
      x: newBounds.left + relativeCenterX * newBounds.width - width / 2,
      y: newBounds.top + relativeCenterY * newBounds.height - height / 2,
      width,
      height,
    };
    if (covered) placement = clampPan(placement, newBounds);
    return { ...image, panelId: target.id, ...placement };
  });

  return { ...page, panels, topology, images };
}
