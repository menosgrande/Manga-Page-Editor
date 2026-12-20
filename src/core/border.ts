import type { PanelBorderSettings } from './types';

/** Slider/field range for divider and outer-frame widths (page px). */
export const BORDER_WIDTH_MAX = 20;

/** Clamp a user-entered border width; 0 means "no line" for that part. */
export function clampBorderWidth(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(BORDER_WIDTH_MAX, Math.max(0, Math.round(value * 2) / 2));
}

/**
 * Widths actually drawn, independent of the gutter mode: internal divider
 * lines always use `width`, the page/panel-area perimeter always uses
 * `outerWidth`. Before this, the perimeter silently followed `width`
 * whenever a gutter was set, so the same settings looked different with
 * and without a gutter.
 */
export function dividerWidths(settings: PanelBorderSettings): { inner: number; outer: number } {
  return { inner: settings.width, outer: settings.outerWidth };
}

/**
 * Rectangle of the outer frame. With no gutter it hugs the page edge;
 * with a gutter it sits on the panels' outer frame line (inset by the
 * gutter), so overlaying it only restyles the perimeter. `area` is the
 * panel-layout area when panels do not tile the whole page.
 */
export function outerFrameRect(
  page: { width: number; height: number },
  gutter: number,
  area?: { x: number; y: number; width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const base = area ?? { x: 0, y: 0, width: page.width, height: page.height };
  const inset = Math.max(0, gutter);
  return {
    x: base.x + inset,
    y: base.y + inset,
    width: Math.max(0, base.width - inset * 2),
    height: Math.max(0, base.height - inset * 2),
  };
}
