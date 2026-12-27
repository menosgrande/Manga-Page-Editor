// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
  };
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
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
  window.history.replaceState(null, '', '/');
});

const encode = (value: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const project = {
  version: 3,
  pages: [{
    id: 'page-url',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [{ id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
    images: [],
    bubbles: [{
      id: 'bubble-1', x: 100, y: 100, width: 150, height: 220, tailX: 175, tailY: 380,
      text: 'URLから来た', fontSize: 22, vertical: true, kind: 'oval', panelId: 'panel-1', zIndex: 1,
    }],
  }],
  assets: [],
};

async function renderApp() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return container;
}

describe('URL parameter project injection', () => {
  it('opens the URL project in its own slot, never main', async () => {
    window.history.replaceState(null, '', `/?mpeProject=${encode(project)}`);
    const el = await renderApp();
    expect(el.textContent).toContain('URLのプロジェクトを読み込みました（保存先スロット：external）');
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(1);
    expect(el.textContent).not.toContain('前回の自動保存データがあります');
  });

  it('refuses mpeSlot=main and opens blank with a reason', async () => {
    window.history.replaceState(null, '', `/?mpeProject=${encode(project)}&mpeSlot=main`);
    const el = await renderApp();
    expect(el.textContent).toContain("mpeSlotは'main'以外");
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(0);
  });
});
