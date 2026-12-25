// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave } from './core/autosave';

// Removing a divider line after it was drawn: click the line to select that
// segment, then Delete / the "この線を消す" chip / a quick second press.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
  };
  svgProto.getScreenCTM = function () {
    return { inverse: () => ({}) };
  };
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let downloadedBlob: Blob | null = null;
let createObjectURLDescriptor: PropertyDescriptor | undefined;
let revokeObjectURLDescriptor: PropertyDescriptor | undefined;
let anchorClickDescriptor: PropertyDescriptor | undefined;

beforeEach(async () => {
  await clearAutosave();
  downloadedBlob = null;
  createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  anchorClickDescriptor = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'click');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (blob: Blob) => { downloadedBlob = blob; return 'blob:captured'; } });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });
  Object.defineProperty(HTMLAnchorElement.prototype, 'click', { configurable: true, value: () => {} });
});

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  downloadedBlob = null;
  if (createObjectURLDescriptor) Object.defineProperty(URL, 'createObjectURL', createObjectURLDescriptor);
  else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
  if (revokeObjectURLDescriptor) Object.defineProperty(URL, 'revokeObjectURL', revokeObjectURLDescriptor);
  else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
  if (anchorClickDescriptor) Object.defineProperty(HTMLAnchorElement.prototype, 'click', anchorClickDescriptor);
  else delete (HTMLAnchorElement.prototype as unknown as { click?: unknown }).click;
  await clearAutosave();
});

function pointer(type: string, clientX: number, clientY: number): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1 };
  return typeof window.PointerEvent === 'function' ? new window.PointerEvent(type, init) : new window.MouseEvent(type, init);
}

async function renderApp(): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });
  return container;
}

async function loadProjectFile(el: HTMLElement, source: string) {
  const input = el.querySelector<HTMLInputElement>('input[accept="application/json,.json"]');
  expect(input).toBeTruthy();
  const file = new File([source], 'manga-project.json', { type: 'application/json' });
  Object.defineProperty(input!, 'files', { value: [file], configurable: true });
  await act(async () => { input!.dispatchEvent(new window.Event('change', { bubbles: true })); });
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
}

async function saveProjectFile(el: HTMLElement): Promise<string> {
  const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('保存'));
  expect(button).toBeTruthy();
  await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  expect(downloadedBlob).toBeTruthy();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(downloadedBlob!);
  });
}

const rect = (id: string, l: number, t: number, r: number, b: number) => ({
  id,
  points: [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }],
  strokeWidth: 5,
});

function gridProject(gutter = 0) {
  return JSON.stringify({
    version: 3,
    pages: [{
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent', panelBorder: { color: '#111111', visible: true, width: 5, outerWidth: 5, gutter, fill: 'none' } },
      panels: [rect('tl', 0, 0, 400, 565), rect('tr', 400, 0, 800, 565), rect('bl', 0, 565, 400, 1131), rect('br', 400, 565, 800, 1131)],
      images: [],
      bubbles: [],
    }],
    assets: [],
  });
}

function twoPanelImageProject() {
  const assetA = { id: 'asset-left', src: 'data:image/png;base64,AA==', name: 'left.png', width: 400, height: 400 };
  return JSON.stringify({
    version: 3,
    pages: [{
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: [rect('left', 0, 0, 400, 1131), rect('right', 400, 0, 800, 1131)],
      images: [{ id: 'image-left', assetId: assetA.id, name: assetA.name, x: 0, y: 0, width: 400, height: 1131, rotation: 0, panelId: 'left', opacity: 1 }],
      bubbles: [],
    }],
    assets: [assetA],
  });
}

type SavedPanel = { points: { x: number; y: number }[] };
const boundsOf = (panel: SavedPanel) => {
  const xs = panel.points.map((p) => p.x);
  const ys = panel.points.map((p) => p.y);
  return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
};

describe('divider line deletion', () => {
  it('selects the segment under the pointer, shows the chip, and Escape clears it', async () => {
    const el = await renderApp();
    await loadProjectFile(el, gridProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 900)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 900)));
    const highlight = svg?.querySelector('line.edge-selected');
    expect(highlight).toBeTruthy();
    const ys = [Number(highlight?.getAttribute('y1')), Number(highlight?.getAttribute('y2'))];
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(565 - 0.01);
    expect(el.querySelector('[aria-label="仕切り線の操作"]')).toBeTruthy();
    await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(svg?.querySelector('line.edge-selected')).toBeFalsy();
    expect(el.querySelector('[aria-label="仕切り線の操作"]')).toBeFalsy();
  });

  it('shows the highlight even with a gutter', async () => {
    const el = await renderApp();
    await loadProjectFile(el, gridProject(16));
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 900)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 900)));
    expect(svg?.querySelector('line.edge-selected')).toBeTruthy();
    expect(el.querySelector('[aria-label="仕切り線の操作"]')).toBeTruthy();
  });

  it('flips the chip below a segment near the top edge', async () => {
    const el = await renderApp();
    await loadProjectFile(el, JSON.stringify({
      version: 3,
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: 'transparent' },
        panels: [rect('tl', 0, 0, 400, 80), rect('tr', 400, 0, 800, 80), rect('bl', 0, 80, 400, 1131), rect('br', 400, 80, 800, 1131)],
        images: [],
        bubbles: [],
      }],
      assets: [],
    }));
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 40)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 40)));
    const chip = el.querySelector<HTMLElement>('[aria-label="仕切り線の操作"]');
    expect(chip).toBeTruthy();
    // Segment midpoint is y=40; the chip must sit below it, not clamped over it.
    expect(parseFloat(chip!.style.top)).toBeGreaterThan(20);
  });

  it('Delete removes only the clicked segment of a line crossed by another split', async () => {
    const el = await renderApp();
    await loadProjectFile(el, gridProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 900)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 900)));
    await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを結合しました');
    const saved = JSON.parse(await saveProjectFile(el));
    const panels: SavedPanel[] = saved.pages[0].panels;
    expect(panels).toHaveLength(3);
    const all = panels.map(boundsOf);
    expect(all.filter((b) => b.l === 0 && b.r === 800 && b.t === 565 && b.b === 1131)).toHaveLength(1);
    expect(all.filter((b) => b.t === 0 && b.b === 565)).toHaveLength(2);
  });

  it('the chip removes the selected line', async () => {
    const el = await renderApp();
    await loadProjectFile(el, gridProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 200, 565)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 200, 565)));
    const chipButton = el.querySelector<HTMLButtonElement>('button[aria-label="この仕切り線を消す"]');
    expect(chipButton).toBeTruthy();
    await act(async () => { chipButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    const saved = JSON.parse(await saveProjectFile(el));
    expect(saved.pages[0].panels).toHaveLength(3);
    expect(el.querySelector('[aria-label="仕切り線の操作"]')).toBeFalsy();
  });

  it('two quick presses on a line merge even though pointer events carry no click count', async () => {
    const el = await renderApp();
    await loadProjectFile(el, gridProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 900)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 900)));
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 900)));
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを結合しました');
  });

  it('removes a divider that lies under an image too', async () => {
    const el = await renderApp();
    await loadProjectFile(el, twoPanelImageProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    const imageLayer = svg?.querySelector('g[data-layer="image"]');
    expect(imageLayer).toBeTruthy();
    await act(async () => imageLayer?.dispatchEvent(pointer('pointerdown', 400, 300)));
    await act(async () => imageLayer?.dispatchEvent(pointer('pointerup', 400, 300)));
    expect(svg?.querySelector('line.edge-selected')).toBeTruthy();
    await act(async () => imageLayer?.dispatchEvent(pointer('pointerdown', 400, 300)));
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを結合しました');
  });
});
