// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// The space opens with the three-page sample loaded so it can be edited
// and exported as-is. The sample carries no artwork: panels, bubbles and
// frameless vertical white-halo dialogue only, ready for the user's own
// images. Page 1 is two stacked panels, page 2 one full-page panel,
// page 3 a wide top panel over a split bottom row (meeting scene).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return {
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x, y: this.y };
      },
    };
  };
  svgProto.getScreenCTM = function () {
    return { inverse: () => ({}) };
  };
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 900 });
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe('bundled sample pages', () => {
  it('opens on page 3 loaded and operable, frameless halo text mixed with bubbles', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const el = container;
    const clickAria = async (label: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
      expect(button, label).toBeTruthy();
      await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    };
    const pageText = () => [...el.querySelectorAll('svg.page-svg [data-layer="bubble-text"] text')]
      .map((g) => g.textContent).join('');

    // Opens on page 3 (the newest page) so it is visible right away:
    // three panels (top + split bottom), no images,
    // three bubbles + two frameless texts.
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(5);
    expect(el.querySelectorAll('[data-layer="image"]').length).toBe(0);
    expect(pageText()).toContain('定刻です');
    expect(pageText()).toContain('今月の');
    expect(pageText()).toContain('以上です');
    expect(pageText()).toContain('何も言わない');
    expect(el.textContent).toContain('3ページ目を表示しています');
    // PNG export is reachable right away.
    const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(buttons.some((label) => label?.includes('PNG'))).toBe(true);
    await clickAria('タブ ページ');
    expect(el.querySelector('.crumb')?.textContent).toContain('03 / 3');

    // Page 1: two panels, no images, three bubbles + three frameless texts.
    await clickAria('ページ1へ移動');
    expect(el.querySelector('.crumb')?.textContent).toContain('01 / 3');
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(6);
    expect(el.querySelectorAll('[data-layer="image"]').length).toBe(0);
    const glyphs = [...el.querySelectorAll('svg.page-svg [data-layer="bubble-text"] text')];
    const text = glyphs.map((g) => g.textContent).join('');
    expect(text).toContain('朝礼を始めます');
    expect(text).toContain('今日もよろしくお願いします');
    // Frameless monologue renders large with a white halo stroke; the
    // spoken bubbles stay at the 22px default.
    const halo = glyphs.filter((g) => g.getAttribute('stroke') === '#ffffff');
    expect(halo.length).toBeGreaterThan(10);
    expect(halo.some((g) => g.getAttribute('font-size') === '32')).toBe(true);
    expect(glyphs.some((g) => g.getAttribute('font-size') === '22')).toBe(true);

    // Page 2 is one full-page panel with the same mixed layout.
    await clickAria('ページ2へ移動');
    expect(el.querySelector('.crumb')?.textContent).toContain('02 / 3');
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(5);
    expect(el.querySelectorAll('[data-layer="image"]').length).toBe(0);
    expect(pageText()).toContain('会議は十時からです');
    expect(pageText()).toContain('わたしは課長なのにこんな格好で');
    expect(pageText()).toContain('声は震えてない');
  });
});
