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

// Two side-by-side panels with a gutter; the right panel already holds an
// image so background/front fits can be exercised. Client coordinates map
// 1:1 to page coordinates through the createSVGPoint mock above.
const seededProject: Project = {
  version: 3,
  assets: [
    { id: 'asset-opaque', name: 'opaque.png', src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300, hasAlpha: false, library: true },
    { id: 'asset-cutout', name: 'cutout.png', src: 'data:image/png;base64,iVBORw0KGgo=', width: 200, height: 400, hasAlpha: true, library: true },
    { id: 'asset-placed', name: 'placed.png', src: 'data:image/png;base64,iVBORw0KGgo=', width: 400, height: 300, hasAlpha: false, library: true },
  ],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: 'none' } },
    panels: [
      { id: 'p-left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'p-right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [{ id: 'img-placed', assetId: 'asset-placed', name: 'placed.png', x: 400, y: 0, width: 400, height: 300, rotation: 0, panelId: 'p-right', opacity: 1 }],
    bubbles: [],
  }],
};

async function renderApp() {
  await saveAutosave(seededProject);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  await act(async () => { restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  const assetsTab = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'タブ 素材');
  await act(async () => { assetsTab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

function dragEvent(type: string, clientX = 0, clientY = 0) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
  const store = new Map<string, string>();
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      setData: (mime: string, value: string) => store.set(mime, value),
      getData: (mime: string) => store.get(mime) ?? '',
      setDragImage: () => {},
      effectAllowed: 'all',
      dropEffect: 'none',
      files: [],
      types: [],
    },
  });
  return event;
}

async function dragAssetTo(el: HTMLElement, name: string, x: number, y: number, drop = true) {
  const card = [...el.querySelectorAll('.asset-item')].find((item) => item.textContent?.includes(name));
  expect(card, name).toBeTruthy();
  expect(card?.getAttribute('draggable')).toBe('true');
  await act(async () => { card?.dispatchEvent(dragEvent('dragstart')); });
  const canvas = el.querySelector('.canvas-scroll');
  await act(async () => { canvas?.dispatchEvent(dragEvent('dragover', x, y)); });
  if (drop) {
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', x, y)); });
    await act(async () => { card?.dispatchEvent(dragEvent('dragend')); });
  }
  return card;
}

const placedImages = (el: HTMLElement) => el.querySelectorAll('svg.page-svg g[data-layer="image"] image').length;
const ghostLabel = (el: HTMLElement) => el.querySelector('.asset-drop-ghost .asset-drop-label')?.textContent ?? null;

describe('material library drag & drop placement', () => {
  it('drops onto an empty panel with a ghost preview, selects it, and undoes in one step', async () => {
    const el = await renderApp();
    expect(placedImages(el)).toBe(1);
    const card = [...el.querySelectorAll('.asset-item')].find((item) => item.textContent?.includes('opaque.png'));
    await act(async () => { card?.dispatchEvent(dragEvent('dragstart')); });
    expect(card?.classList.contains('dragging')).toBe(true);
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('dragover', 200, 500)); });
    // Ghost shows the actual placement clipped to the target panel.
    expect(ghostLabel(el)).toContain('コマに配置');
    expect(el.querySelector('.asset-drop-ghost image')?.getAttribute('clip-path')).toContain('clip-p-left');
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 200, 500)); });
    await act(async () => { card?.dispatchEvent(dragEvent('dragend')); });
    expect(ghostLabel(el)).toBeNull();
    expect(placedImages(el)).toBe(2);
    expect(el.querySelector('.statusbar')?.textContent).toContain('に配置しました');
    // Placed image is selected: the property pane opens for it.
    expect(el.querySelector('.inspector-head')?.textContent).toContain('画像');
    const undo = [...el.querySelectorAll('button')].find((b) => b.getAttribute('title') === '元に戻す');
    await act(async () => { undo?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    expect(placedImages(el)).toBe(1);
  });

  it('labels background and front fits over an occupied panel', async () => {
    const el = await renderApp();
    await dragAssetTo(el, 'opaque.png', 600, 500, false);
    expect(ghostLabel(el)).toContain('背景として配置');
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 600, 500)); });
    expect(el.querySelector('.statusbar')?.textContent).toContain('（背景）');
    await dragAssetTo(el, 'cutout.png', 600, 500, false);
    expect(ghostLabel(el)).toContain('前素材として配置');
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 600, 500)); });
    expect(placedImages(el)).toBe(3);
  });

  it('drops on the gutter as a loose placement centered on the drop point', async () => {
    const el = await renderApp();
    // x=400 is the gutter between the framed panels (396..404).
    await dragAssetTo(el, 'opaque.png', 400, 500, false);
    expect(ghostLabel(el)).toContain('コマ外に配置');
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 400, 500)); });
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマ外に配置しました');
    const loose = [...el.querySelectorAll('svg.page-svg g[data-layer="image"]')].find((g) => !g.getAttribute('clip-path'));
    const image = loose?.querySelector('image');
    expect(image).toBeTruthy();
    const cx = Number(image?.getAttribute('x')) + Number(image?.getAttribute('width')) / 2;
    const cy = Number(image?.getAttribute('y')) + Number(image?.getAttribute('height')) / 2;
    expect(cx).toBe(400);
    expect(cy).toBe(500);
  });

  it('refuses drops outside the page and cancels cleanly on dragend', async () => {
    const el = await renderApp();
    await dragAssetTo(el, 'opaque.png', -60, 500, false);
    expect(ghostLabel(el)).toContain('配置できません');
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', -60, 500)); });
    expect(placedImages(el)).toBe(1);
    expect(el.querySelector('.statusbar')?.textContent).toContain('ページの外には配置できません');
    // Cancel mid-drag (Esc / drop elsewhere): ghost clears, nothing placed.
    await dragAssetTo(el, 'opaque.png', 200, 500, false);
    expect(ghostLabel(el)).toContain('コマに配置');
    const card = [...el.querySelectorAll('.asset-item')].find((item) => item.textContent?.includes('opaque.png'));
    await act(async () => { card?.dispatchEvent(dragEvent('dragend')); });
    expect(ghostLabel(el)).toBeNull();
    expect(placedImages(el)).toBe(1);
  });
});
