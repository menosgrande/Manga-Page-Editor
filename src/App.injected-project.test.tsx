// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// A host page (the local check surface) can hand the editor a project to
// open with via window.__MPE_INITIAL_PROJECT__. Without it the editor
// still opens blank (see App.blank-open.test.tsx); with it, the page is
// loaded editable — panels, images, bubbles, effects and unplaced
// library assets included — and no recovery banner is offered.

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
  delete (window as unknown as { __MPE_INITIAL_PROJECT__?: unknown }).__MPE_INITIAL_PROJECT__;
});

const panel = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
  id,
  points: [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ],
  strokeWidth: 5,
});

describe('injected initial project', () => {
  it('opens the handed-over page editable, library assets included', async () => {
    (window as unknown as { __MPE_INITIAL_PROJECT__?: unknown }).__MPE_INITIAL_PROJECT__ = {
      version: 3,
      pages: [
        {
          id: 'page-test',
          page: {
            width: 800,
            height: 1131,
            background: '#ffffff',
            panelBorder: { color: '#111111', visible: true, width: 5, outerWidth: 5, gutter: 12, fill: 'none' },
            print: { bleed: 12, safe: 26 },
          },
          panels: [panel('p-top', 0, 0, 800, 565), panel('p-bottom', 0, 565, 800, 1131)],
          images: [
            {
              id: 'img-1', assetId: 'asset-1', name: 'a.jpg', x: 0, y: 0, width: 800, height: 1108,
              rotation: 0, panelId: 'p-top', opacity: 1, keepAspectRatio: true, coverMode: true, zIndex: 0,
            },
          ],
          bubbles: [
            {
              id: 'b-ruby', x: 24, y: 24, width: 185, height: 345, tailX: 455, tailY: 165,
              text: '今年の｜合宿《がっしゅく》も頑張ろうね', fontSize: 22, vertical: true, kind: 'oval',
              panelId: 'p-top', fontFamily: 'antique', lineSpacing: 1.35, zIndex: 20,
            },
            {
              id: 'b-tremble', x: 240, y: 620, width: 140, height: 255, tailX: 205, tailY: 730,
              text: 'ね、ねえ…もう一杯だけ……', fontSize: 20, vertical: true, kind: 'oval',
              panelId: 'p-bottom', fontFamily: 'antique', strokeStyle: 'wavy', zIndex: 21,
            },
          ],
          effects: [
            {
              id: 'fx-1', kind: 'concentration', x: 0, y: 0, width: 800, height: 565,
              panelId: 'p-top', color: '#ffffff', opacity: 0.45, density: 72, innerRadius: 0.42, zIndex: 10,
            },
          ],
        },
      ],
      assets: [
        { id: 'asset-1', src: 'data:image/jpeg;base64,/9j/4AAQ', name: 'a.jpg', width: 624, height: 864 },
        { id: 'asset-2', src: 'data:image/jpeg;base64,/9j/4AAQ', name: 'spare.jpg', width: 624, height: 864, library: true },
      ],
    };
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

    expect(el.textContent).toContain('作成済みテストページを読み込みました');
    expect(el.textContent).not.toContain('前回の自動保存データがあります');
    expect(el.querySelectorAll('[data-layer="image"]').length).toBe(1);
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(2);
    expect(el.querySelectorAll('[data-layer="effect"]').length).toBe(1);
    // Ruby reading is rendered as small glyphs, base text stays readable.
    const glyphs = [...el.querySelectorAll('svg.page-svg [data-layer="bubble-text"] text')].map((t) => t.textContent);
    expect(glyphs.join('')).toContain('合');
    expect(glyphs.join('')).toContain('が');

    // The unplaced library asset is waiting in the material tab.
    const assetTab = [...el.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'タブ 素材',
    );
    expect(assetTab).toBeTruthy();
    await act(async () => {
      assetTab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(el.textContent).toContain('spare.jpg');
  });

  it('falls back to a blank page when the injected project is invalid', async () => {
    (window as unknown as { __MPE_INITIAL_PROJECT__?: unknown }).__MPE_INITIAL_PROJECT__ = { version: 3, pages: [] };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(container.querySelectorAll('[data-layer="bubble"]').length).toBe(0);
    expect(container.textContent).toContain('準備完了');
  });
});
