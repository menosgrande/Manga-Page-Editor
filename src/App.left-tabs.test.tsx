// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
  };
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null; container = null;
});

const seededProject: Project = {
  version: 3,
  assets: [{ id: 'asset-1', name: 'test.png', src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300 }],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: 'none' } },
    panels: [{ id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
    images: [],
    bubbles: [],
  }],
};

async function renderApp(project: Project = seededProject) {
  await saveAutosave(project);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  await act(async () => { restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

async function clickLabel(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label);
  expect(button, label).toBeTruthy();
  await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
}

describe('left tab sidebar', () => {
  it('switches tabs and closes the panel', async () => {
    const el = await renderApp();
    // Layers is the home tab and starts open.
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('レイヤー');
    await clickLabel(el, 'タブ ページ');
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('ページ');
    expect(el.querySelector('.page-list')).toBeTruthy();
    await clickLabel(el, 'タブ コマ割り');
    expect(el.querySelector('.panel-settings')?.textContent).toContain('コマ間');
    expect(el.querySelectorAll('.preset-item').length).toBeGreaterThanOrEqual(40);
    await clickLabel(el, 'パネルを閉じる');
    expect(el.querySelector('.left-panel')).toBeNull();
  });

  it('places an asset from the assets tab into the selected panel', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => {
      svg?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
    });
    // Material lives in its own tab, not at the bottom of the layers tab.
    expect(el.querySelectorAll('.asset-item').length).toBe(0);
    await clickLabel(el, 'タブ 素材');
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('素材');
    expect(el.querySelectorAll('.asset-item').length).toBe(1);
    expect(el.querySelector('.asset-item')?.textContent).toContain('未使用');
    await clickLabel(el, '素材 test.png を配置');
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマに配置しました');
    expect(el.querySelectorAll('svg.page-svg image').length).toBeGreaterThanOrEqual(1);
  });

  it('marks the owning panel group subtly when its image is selected', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => {
      svg?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
    });
    await clickLabel(el, 'タブ 素材');
    await clickLabel(el, '素材 test.png を配置');
    await clickLabel(el, 'タブ レイヤー');
    const head = el.querySelector('.layer-group-head');
    // Image is selected: group head is only a parent hint, not selected.
    expect(head?.classList.contains('active-parent')).toBe(true);
    expect(head?.classList.contains('selected')).toBe(false);
    expect(el.querySelector('.layer-row.selected')).toBeTruthy();
    // Selecting the panel itself switches to the strong selected style.
    await act(async () => {
      head?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(head?.classList.contains('selected')).toBe(true);
    expect(head?.classList.contains('active-parent')).toBe(false);
  });

  it('sequential placement continues from unused material, not the head', async () => {
    const asset = (id: string, name: string) => ({ id, name, src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300, library: true });
    const panel = (id: string, x: number) => ({
      id,
      points: [{ x, y: 0 }, { x: x + 266, y: 0 }, { x: x + 266, y: 1131 }, { x, y: 1131 }],
      strokeWidth: 5,
    });
    const project: Project = {
      version: 3,
      assets: [asset('a1', 'one.png'), asset('a2', 'two.png'), asset('a3', 'three.png')],
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: 'none' } },
        panels: [panel('p1', 0), panel('p2', 267), panel('p3', 534)],
        images: [{ id: 'img-1', assetId: 'a1', name: 'one.png', x: 0, y: 0, width: 266, height: 200, rotation: 0, panelId: 'p1', opacity: 1 }],
        bubbles: [],
      }],
    };
    const el = await renderApp(project);
    await clickLabel(el, 'タブ 素材');
    const sequential = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('未使用素材を空きコマへ順に配置'));
    expect(sequential?.textContent).toContain('（2）');
    await act(async () => { sequential?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    expect(el.querySelector('.statusbar')?.textContent).toContain('2枚を空きコマへ順に配置しました');
    // one.png was already placed once; sequential must not place it again.
    const metas = [...el.querySelectorAll('.asset-item')].map((item) => item.textContent);
    expect(metas[0]).toContain('配置1');
    expect(metas[1]).toContain('配置1');
    expect(metas[2]).toContain('配置1');
    expect(el.querySelectorAll('svg.page-svg image').length).toBe(3);
  });
});
