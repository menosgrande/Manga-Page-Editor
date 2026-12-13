// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// The editor opens on a blank page: no bundled sample, no dialogue text,
// no images — one empty full-page panel ready for the user's own work.
// (A previous autosave still offers recovery, as before.)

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

describe('blank open', () => {
  it('opens with one empty page and no sample content', async () => {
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

    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(0);
    expect(el.querySelectorAll('[data-layer="image"]').length).toBe(0);
    expect(el.querySelectorAll('svg.page-svg [data-layer="bubble-text"] text').length).toBe(0);
    expect(el.textContent).toContain('準備完了');
    expect(el.textContent).not.toContain('作成済み');

    // One page only, and PNG export is reachable right away.
    const pageTab = [...el.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'タブ ページ',
    );
    expect(pageTab).toBeTruthy();
    await act(async () => {
      pageTab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(el.querySelector('.crumb')?.textContent).toContain('01 / 1');
    const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(buttons.some((label) => label?.includes('PNG'))).toBe(true);
  });
});
