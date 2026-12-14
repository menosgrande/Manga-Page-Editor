import type { PageData, Panel, PanelArea } from './types';

export function panelsBounds(panels: Panel[]) {
  const xs = panels.flatMap((p) => p.points.map((pt) => pt.x));
  const ys = panels.flatMap((p) => p.points.map((pt) => pt.y));
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function clampPanelArea(area: PanelArea, page: { width: number; height: number }): PanelArea {
  const width = Math.min(Math.max(80, area.width), page.width);
  const height = Math.min(Math.max(80, area.height), page.height);
  return {
    width, height,
    x: Math.min(Math.max(0, area.x), page.width - width),
    y: Math.min(Math.max(0, area.y), page.height - height),
  };
}

/** Scale/translate panels (and panel-bound elements) into the area.
 * Loose elements (titles etc. outside the panels) stay where they are,
 * so the area and its contents can be adjusted independently. */
export function fitPanelsToArea(page: PageData, area: PanelArea) {
  const from = panelsBounds(page.panels);
  const sx = area.width / from.width, sy = area.height / from.height;
  const tx = (x: number) => area.x + (x - from.x) * sx;
  const ty = (y: number) => area.y + (y - from.y) * sy;
  const rect = <T extends { x: number; y: number; width: number; height: number }>(r: T): T =>
    ({ ...r, x: tx(r.x), y: ty(r.y), width: r.width * sx, height: r.height * sy });
  return {
    panels: page.panels.map((p) => ({ ...p, points: p.points.map((pt) => ({ x: tx(pt.x), y: ty(pt.y) })) })),
    images: page.images.map((im) => (im.panelId ? rect(im) : im)),
    bubbles: page.bubbles.map((b) => (b.panelId
      ? { ...rect(b), tailX: tx(b.tailX), tailY: ty(b.tailY),
          extraTails: b.extraTails?.map((t) => ({ ...t, x: tx(t.x), y: ty(t.y) })) }
      : b)),
    effects: (page.effects ?? []).map((e) => (e.panelId ? rect(e) : e)),
  };
}
