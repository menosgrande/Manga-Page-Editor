import { describe, expect, it } from 'vitest';
import { clampBorderWidth, dividerWidths, outerFrameRect } from './border';
import { normalizePanelBorder } from './project';

describe('divider width adjustment', () => {
  it('clamps widths to the slider range in half-pixel steps', () => {
    expect(clampBorderWidth(-3)).toBe(0);
    expect(clampBorderWidth(5.3)).toBe(5.5);
    expect(clampBorderWidth(99)).toBe(20);
    expect(clampBorderWidth(Number.NaN)).toBe(0);
  });

  it('keeps inner and outer widths separate regardless of gutter', () => {
    const settings = { color: '#111111', visible: true, width: 3, outerWidth: 8, gutter: 16, fill: 'none' };
    expect(dividerWidths(settings)).toEqual({ inner: 3, outer: 8 });
    expect(dividerWidths({ ...settings, gutter: 0 })).toEqual({ inner: 3, outer: 8 });
  });

  it('places the outer frame on the panel perimeter in both gutter modes', () => {
    const page = { width: 800, height: 1131 };
    expect(outerFrameRect(page, 0)).toEqual({ x: 0, y: 0, width: 800, height: 1131 });
    expect(outerFrameRect(page, 16)).toEqual({ x: 16, y: 16, width: 768, height: 1099 });
    expect(outerFrameRect(page, 16, { x: 40, y: 140, width: 720, height: 900 }))
      .toEqual({ x: 56, y: 156, width: 688, height: 868 });
  });

  it('loads existing settings unchanged, including a zero outer width', () => {
    const saved = { color: '#111111', visible: true, width: 5, outerWidth: 5, gutter: 16, fill: '#ffffff' };
    expect(normalizePanelBorder(saved)).toEqual(saved);
    expect(normalizePanelBorder({ ...saved, outerWidth: 0 }).outerWidth).toBe(0);
    expect(normalizePanelBorder({ ...saved, width: 2.5 }).width).toBe(2.5);
  });
});
