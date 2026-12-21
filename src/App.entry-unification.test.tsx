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
// selected panel -> cover in that panel; no selection -> first empty
// panel in reading order (2026-12-15 entry ownership).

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
  // Alpha sampling for file/paste/drop routes: tests flip mockHasAlpha
  // to stand in for a transparent vs opaque source file.
  HTMLCanvasElement.prototype.getContext = (() => ({
    drawImage: () => {},
    getImageData: () => {
      const data = new Uint8ClampedArray(48 * 48 * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = mockHasAlpha ? 0 : 255;
      return { data };
    },
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

let mockHasAlpha = false;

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

// Same page, but the library asset is transparent and/or the left
// panel already holds an image: the exception cases from the PR #79
// review (occupied + cutout grounds in front instead of covering).
async function renderVariant(hasAlpha: boolean, occupied: boolean) {
  mockHasAlpha = hasAlpha;
  const project: Project = JSON.parse(JSON.stringify(seededProject)) as Project;
  project.assets[0].hasAlpha = hasAlpha;
  if (occupied) {
    project.pages[0].images = [{
      id: 'existing', assetId: 'asset-1', name: 'existing.png',
      x: 20, y: 20, width: 100, height: 100, rotation: 0,
      panelId: 'p-left', opacity: 1,
    }];
  }
  await saveAutosave(project);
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
  // The newly placed image is the large one; a seeded existing image
  // (100x100) must not be mistaken for it whatever the z-order.
  const rects = [...el.querySelectorAll('svg.page-svg g[data-layer="image"]')].map((g) => {
    const image = g.querySelector('image');
    return {
      clip: g.getAttribute('clip-path'),
      x: Number(image?.getAttribute('x')),
      y: Number(image?.getAttribute('y')),
      width: Number(image?.getAttribute('width')),
      height: Number(image?.getAttribute('height')),
    };
  }).filter((rect) => rect.width > 200);
  expect(rects).toHaveLength(1);
  return rects[0];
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

  // Exception matrix from the PR #79 review: every entry point must
  // agree not only for empty+opaque (above) but also for
  // empty+transparent, occupied+transparent (grounded front material,
  // the one non-cover case) and occupied+opaque (background cover).
  async function allRoutes(hasAlpha: boolean, occupied: boolean) {
    const results: ReturnType<typeof placedRect>[] = [];
    let el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.getAttribute('aria-label') === '素材 art.png を配置', 'asset card');
    results.push(placedRect(el));
    await unmount();

    el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.textContent?.trim() === '画像を追加', 'add image button');
    await addFileThroughPicker(el);
    results.push(placedRect(el));
    await unmount();

    el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'このコマに画像を追加', 'panel add');
    await addFileThroughPicker(el);
    results.push(placedRect(el));
    await unmount();

    el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    const card = [...el.querySelectorAll('.asset-item')].find((item) => item.textContent?.includes('art.png'));
    await act(async () => { card?.dispatchEvent(dragEvent('dragstart', 0, 0)); });
    const canvas = el.querySelector('.canvas-scroll');
    await act(async () => { canvas?.dispatchEvent(dragEvent('dragover', 200, 500)); });
    await act(async () => { canvas?.dispatchEvent(dragEvent('drop', 200, 500)); });
    results.push(placedRect(el));
    await unmount();

    el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    const file = new window.File(['fake'], 'art.png', { type: 'image/png' });
    await act(async () => {
      el.querySelector('.canvas-scroll')?.dispatchEvent(dragEvent('drop', 200, 500, [file]));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    results.push(placedRect(el));
    await unmount();

    el = await renderVariant(hasAlpha, occupied);
    await selectLeftPanel(el);
    const paste = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: { files: [new window.File(['fake'], 'art.png', { type: 'image/png' })] },
    });
    await act(async () => { window.dispatchEvent(paste); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    results.push(placedRect(el));
    mockHasAlpha = false;
    return results;
  }

  it('empty panel + transparent cutout grounds inside identically via all 6 routes', async () => {
    const results = await allRoutes(true, false);
    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result.clip).toContain('clip-p-left');
      // Front material grounded inside the panel, never cover-cropped.
      expect(result.width).toBeLessThanOrEqual(392);
      expect(result.y + result.height).toBeCloseTo(1123, 0);
    }
  });

  it('occupied panel + transparent cutout grounds in front identically via all 6 routes', async () => {
    const results = await allRoutes(true, true);
    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result.clip).toContain('clip-p-left');
      // Grounded front material inside the panel width, bottom on the
      // panel bottom (1123).
      expect(result.width).toBeLessThanOrEqual(392);
      expect(result.y + result.height).toBeCloseTo(1123, 0);
    }
  });

  it('occupied panel + opaque image covers as background identically via all 6 routes', async () => {
    const results = await allRoutes(false, true);
    for (const result of results) {
      expect(result).toEqual(results[0]);
      expect(result.clip).toContain('clip-p-left');
      expect(result.width).toBeGreaterThanOrEqual(392);
      expect(result.height).toBeGreaterThanOrEqual(1115);
    }
  });

  it('with no panel selected, library click places in the first empty panel in reading order', async () => {
    const el = await renderSeeded();
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'タブ 素材', 'assets tab');
    await clickButton(el, (b) => b.getAttribute('aria-label') === '素材 art.png を配置', 'asset card');
    const rect = placedRect(el);
    // Reading order is right-to-left, so the right panel is first.
    expect(rect.clip).toContain('clip-p-right');
    expect(rect.x + rect.width / 2).toBeCloseTo(598, 0);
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

  it('adds a bubble in a panel corner avoiding the center, ready to type, with shape/tail/size first and fonts folded', async () => {
    const el = await renderFresh();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => {
      svg?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
    });
    await clickButton(el, (b) => b.getAttribute('aria-label') === 'このコマに吹き出しを追加', 'add bubble');
    // Inline editor is open on the fresh bubble, seated in the
    // reading-order corner (top-right) instead of over the panel center.
    const editor = el.querySelector('foreignObject');
    expect(editor).toBeTruthy();
    const cx = Number(editor?.getAttribute('x')) + Number(editor?.getAttribute('width')) / 2;
    const cy = Number(editor?.getAttribute('y')) + Number(editor?.getAttribute('height')) / 2;
    expect(cx).toBeGreaterThan(500);
    expect(cy).toBeLessThan(300);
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
