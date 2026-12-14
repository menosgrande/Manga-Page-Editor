// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// 2026-12-14 user test: the same image landed differently depending on
// the entry point (material library, file picker, panel button, drag
// & drop, paste). These tests lock every entry point to one result:
// selected panel -> cover in that panel; no selection -> page.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
  };
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 832;
    naturalHeight = 1216;
    width = 832;
    height = 1216;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  }
  globalThis.Image = FakeImage as unknown as typeof Image;
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

async function unmount() {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null; container = null;
}
afterEach(unmount);

const seededProject: Project = {
  version: 3,
  assets: [
    { id: 'asset-1', name: 'art.png', src: 'data:image/png;base64,iVBORw0KGgo=', width: 832, height: 1216, hasAlpha: false, library: true },
  ],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: '#ffffff' } },
    panels: [
      { id: 'p-left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'p-right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [],
    bubbles: [],
  }],
};

async function renderSeeded() {
  await saveAutosave(seededProject);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  await act(async () => { restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

async function renderFresh() {
  await clearAutosave();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return container;
}

async function clickButton(el: HTMLElement, predicate: (b: HTMLButtonElement) => boolean, label: string) {
  const button = [...el.querySelectorAll('button')].find(predicate) as HTMLButtonElement | undefined;
  expect(button, label).toBeTruthy();
  await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
}

async function selectLeftPanel(el: HTMLElement) {
  const svg = el.querySelector('svg.page-svg');
  await act(async () => {
    svg?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 500, button: 0 }));
  });
}

async function addFileThroughPicker(el: HTMLElement) {
  const input = el.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement | null;
  expect(input).not.toBeNull();
  const file = new window.File(['fake'], 'art.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input?.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

function placedRect(el: HTMLElement) {
  const g = el.querySelector('svg.page-svg g[data-layer="image"]');
  const image = g?.querySelector('image');
  expect(image).toBeTruthy();
  return {
    clip: g?.getAttribute('clip-path'),
    x: Number(image?.getAttribute('x')),
    y: Number(image?.getAttribute('y')),
    width: Number(image?.getAttribute('width')),
    height: Number(image?.getAttribute('height')),
  };
}

function dragEvent(type: string, clientX: number, clientY: number, files: File[] = []) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
  const store = new Map<string, string>();
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      setData: (mime: string, value: string) => store.set(mime, value),
      getData: (mime: string) => store.get(mime) ?? '',
      setDragImage: () => {},
      effectAllowed: 'all',
      dropEffect: 'none',
      files,
      types: [],
    },
  });
  return event;
}

describe('image entry points land identically', () => {
  it('library click, file picker, panel button, asset drag, file drop and paste all cover the selected panel', async () => {
    const results: ReturnType<typeof placedRect>[] = [];

    // A. Material library click.
    let el = await renderSeeded();
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.getAttribute('aria-label') === '素材 art.png を配置', 'asset card');
    results.push(placedRect(el));
    await unmount();

    // B. Material tab "画像を追加" file picker (places, not library-only).
    el = await renderSeeded();
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.textContent?.trim() === '画像を追加', 'add image button');
    await addFileThroughPicker(el);
    results.push(placedRect(el));
    await unmount();

    // C. Panel "このコマに画像を追加" button.
    el = await renderSeeded();
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'このコマに画像を追加', 'panel add');
    await addFileThroughPicker(el);
    results.push(placedRect(el));
    await unmount();

    // D. Material drag & drop onto the selected panel.
    el = await renderSeeded();
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    const card = [...el.querySelectorAll('.asset-item')].find((item) => item.textContent?.includes('art.png'));
    await act(async () => { card?.dispatchEvent(dragEvent('dragstart', 0, 0)); });
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('dragover', 200, 500)); });
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 200, 500)); });
    results.push(placedRect(el));
    await unmount();

    // E. External file drop onto the selected panel.
    el = await renderSeeded();
    await selectLeftPanel(el);
    const file = new window.File(['fake'], 'art.png', { type: 'image/png' });
    await act(async () => {
      el.querySelector('.canvas-scroll')?.dispatchEvent(dragEvent('drop', 200, 500, [file]));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    results.push(placedRect(el));
    await unmount();

    // F. Paste with the panel selected.
    el = await renderSeeded();
    await selectLeftPanel(el);
    const paste = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: { files: [new window.File(['fake'], 'art.png', { type: 'image/png' })] },
    });
    await act(async () => { window.dispatchEvent(paste); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    results.push(placedRect(el));

    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result.clip).toContain('clip-p-left');
      // Cover: at least as wide as the framed panel (392 with gutter).
      expect(result.width).toBeGreaterThanOrEqual(392);
      expect(result.height).toBeGreaterThanOrEqual(1115);
    }
  });

  it('with no panel selected, library click places on the page, not in the first empty panel', async () => {
    const el = await renderSeeded();
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.getAttribute('aria-label') === '素材 art.png を配置', 'asset card');
    const rect = placedRect(el);
    expect(rect.clip).toBeNull();
    expect(rect.x + rect.width / 2).toBeCloseTo(400);
    expect(rect.y + rect.height / 2).toBeCloseTo(565.5);
  });
});

describe('fresh page and bubble defaults', () => {
  it('opens white with a quiet panel number and the staged guide', async () => {
    const el = await renderFresh();
    expect(el.querySelector('svg.page-svg .page-base')).toBeTruthy();
    expect(el.querySelector('svg.page-svg .panel-checker')).toBeNull();
    expect(el.querySelector('svg.page-svg .page-outline')).toBeTruthy();
    const number = el.querySelector('svg.page-svg .panel-number');
    expect(Number(number?.getAttribute('font-size'))).toBeLessThanOrEqual(20);
    const guide = el.querySelector('.stage-guide');
    expect(guide?.textContent).toContain('コマ割り');
    expect(guide?.textContent).toContain('画像');
    expect(guide?.textContent).toContain('吹き出し');
    expect(guide?.querySelector('li.current')?.textContent).toContain('コマ割り');
  });

  it('adds a bubble near the panel center, ready to type, with shape/tail/size first and fonts folded', async () => {
    const el = await renderFresh();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => {
      svg?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
    });
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'このコマに吹き出しを追加', 'add bubble');
    // Inline editor is open on the fresh bubble, centered in the panel.
    const editor = el.querySelector('foreignObject');
    expect(editor).toBeTruthy();
    const cx = Number(editor?.getAttribute('x')) + Number(editor?.getAttribute('width')) / 2;
    const cy = Number(editor?.getAttribute('y')) + Number(editor?.getAttribute('height')) / 2;
    expect(Math.abs(cx - 400)).toBeLessThan(60);
    expect(Math.abs(cy - 565)).toBeLessThan(80);
    expect(el.querySelector('.bubble-inline-edit')).toBeTruthy();
    // Right panel order: shape, tail, size, then folded fonts and detail.
    const pane = el.querySelector('.property-pane');
    const text = pane?.textContent ?? '';
    const order = ['形状', 'トゲ', 'サイズ', 'フォント', '詳細'].map((label) => text.indexOf(label));
    expect(order.every((pos) => pos >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const fontDetails = pane?.querySelector('details.font-details');
    expect(fontDetails).toBeTruthy();
    expect(fontDetails?.hasAttribute('open')).toBe(false);
    const detail = [...(pane?.querySelectorAll('details') ?? [])]
      .find((d) => d.querySelector('summary')?.textContent === '詳細');
    expect(detail?.hasAttribute('open')).toBe(false);
    expect(detail?.textContent).toContain('弧状変形');
  });
});
