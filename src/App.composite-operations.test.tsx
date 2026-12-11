// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave } from './core/autosave';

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
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => {
      downloadedBlob = blob;
      return 'blob:captured-project';
    },
  });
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
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

async function renderApp(): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  return container;
}

async function clickButton(el: HTMLElement, predicate: (button: HTMLButtonElement) => boolean, description: string) {
  const button = [...el.querySelectorAll('button')].find(predicate);
  expect(button, `button: ${description}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function clickTool(el: HTMLElement, label: string) {
  await clickButton(el, (button) => button.textContent?.includes(label) === true, `tool ${label}`);
}

async function loadProjectFile(el: HTMLElement, source: string) {
  const input = el.querySelector<HTMLInputElement>('input[accept="application/json,.json"]');
  expect(input).toBeTruthy();
  const file = new File([source], 'manga-project.json', { type: 'application/json' });
  Object.defineProperty(input!, 'files', { value: [file], configurable: true });
  await act(async () => {
    input!.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

async function saveProjectFile(el: HTMLElement): Promise<string> {
  await clickButton(el, (button) => button.textContent?.includes('保存') === true, '保存');
  expect(downloadedBlob).toBeTruthy();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(downloadedBlob!);
  });
}

function fullPanel() {
  return {
    id: 'whole',
    points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }],
    strokeWidth: 5,
  };
}

function twoPanelProject() {
  const assetA = { id: 'asset-left', src: 'data:image/png;base64,AA==', name: 'left.png', width: 400, height: 400 };
  const assetB = { id: 'asset-right', src: 'data:image/png;base64,AQ==', name: 'right.png', width: 400, height: 400 };
  return JSON.stringify({
    version: 3,
    pages: [{
      id: 'page-1',
      page: { width: 800, height: 1131, background: 'transparent' },
      panels: [
        { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
        { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
      ],
      images: [
        { id: 'image-left', assetId: assetA.id, name: assetA.name, x: 100, y: 240, width: 160, height: 160, rotation: 0, panelId: 'left', opacity: 1 },
        { id: 'image-right', assetId: assetB.id, name: assetB.name, x: 540, y: 240, width: 160, height: 160, rotation: 0, panelId: 'right', opacity: 0.8 },
      ],
      bubbles: [],
    }],
    assets: [assetA, assetB],
  });
}

describe('composite editing operations', () => {
  it('splits a panel, moves the new boundary, and restores both states through undo and redo', async () => {
    const el = await renderApp();
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    expect(svg).toBeTruthy();

    // Shared-edge rendering (panel-edge lines) applies with no gutter.
    await clickButton(el, (button) => button.getAttribute('aria-label') === 'タブ コマ割り', 'panel tab');
    const gutterInput = el.querySelector('input[aria-label="コマ間の幅"]') as HTMLInputElement;
    await act(async () => { gutterInput.focus(); });
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(gutterInput, '0');
      gutterInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      gutterInput.blur();
    });
    await clickTool(el, 'コマ分割');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 100)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 1000)));
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを分割しました');

    const getInternalX = () => {
      const candidates = [...(svg?.querySelectorAll('line.panel-edge') ?? [])]
        .filter((line) => Math.abs(Number(line.getAttribute('x1')) - Number(line.getAttribute('x2'))) < 0.001)
        .map((line) => Number(line.getAttribute('x1')))
        .filter((x) => x > 0 && x < 800);
      expect(candidates).toHaveLength(1);
      return candidates[0];
    };
    const splitX = getInternalX();

    await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'v', bubbles: true })); });
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', splitX, 500)));
    await act(async () => svg?.dispatchEvent(pointer('pointermove', splitX + 50, 500)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', splitX + 50, 500)));
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマ境界を調整しました');
    const movedX = getInternalX();
    expect(movedX).not.toBeCloseTo(splitX, 2);

    await clickButton(el, (button) => button.title === '元に戻す', 'undo');
    expect(getInternalX()).toBeCloseTo(splitX, 3);

    await clickButton(el, (button) => button.title === 'やり直す', 'redo');
    expect(getInternalX()).toBeCloseTo(movedX, 3);
  });

  it('keeps a placed image editable through split, drag adjustment, save, and reload', async () => {
    const el = await renderApp();
    const initial = {
      version: 3,
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: 'transparent' },
        panels: [fullPanel()],
        images: [{
          id: 'placed-image',
          assetId: 'asset-1',
          name: 'placed.png',
          x: 100,
          y: 250,
          width: 160,
          height: 160,
          rotation: 0,
          panelId: 'whole',
          opacity: 1,
        }],
        bubbles: [],
      }],
      assets: [{ id: 'asset-1', src: 'data:image/png;base64,AA==', name: 'placed.png', width: 400, height: 400 }],
    };
    await loadProjectFile(el, JSON.stringify(initial));
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    expect(svg?.querySelectorAll('image')).toHaveLength(1);

    await clickButton(el, (button) => button.getAttribute('aria-label') === 'タブ コマ割り', 'panel tab');
    await clickTool(el, 'コマ分割');
    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 400, 100)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 400, 1000)));
    expect(svg?.querySelectorAll('image')).toHaveLength(1);

    await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'v', bubbles: true })); });
    const image = svg?.querySelector('image');
    expect(image).toBeTruthy();
    const beforeX = Number(image?.getAttribute('x'));
    const beforeY = Number(image?.getAttribute('y'));
    const imageGroup = image?.parentElement;
    await act(async () => imageGroup?.dispatchEvent(pointer('pointerdown', 150, 300)));
    await act(async () => svg?.dispatchEvent(pointer('pointermove', 190, 340)));
    await act(async () => svg?.dispatchEvent(pointer('pointerup', 190, 340)));
    const afterImage = svg?.querySelector('image');
    const afterX = Number(afterImage?.getAttribute('x'));
    const afterY = Number(afterImage?.getAttribute('y'));
    expect(afterX).toBeCloseTo(beforeX + 40, 3);
    expect(afterY).toBeCloseTo(beforeY + 40, 3);

    const saved = JSON.parse(await saveProjectFile(el));
    const savedPage = saved.pages[0];
    expect(savedPage.panels).toHaveLength(2);
    expect(savedPage.images).toHaveLength(1);
    expect(savedPage.images[0]).toMatchObject({
      id: 'placed-image',
      assetId: 'asset-1',
      name: 'placed.png',
    });
    expect(savedPage.images[0].panelId).toBeTruthy();
    expect(savedPage.images[0].x).toBeCloseTo(afterX, 5);
    expect(savedPage.images[0].y).toBeCloseTo(afterY, 5);
    expect(saved.assets).toHaveLength(1);

    await loadProjectFile(el, JSON.stringify(saved));
    const restoredSvg = el.querySelector<SVGSVGElement>('svg.page-svg');
    expect(restoredSvg?.querySelectorAll('image')).toHaveLength(1);
    expect(restoredSvg?.querySelectorAll('clipPath[id^="clip-"]')).toHaveLength(2);
    expect(Number(restoredSvg?.querySelector('image')?.getAttribute('x'))).toBeCloseTo(afterX, 5);
    expect(Number(restoredSvg?.querySelector('image')?.getAttribute('y'))).toBeCloseTo(afterY, 5);
    expect(el.querySelector('.statusbar')?.textContent).toContain('読み込みました');
  });

  it('merges neighboring panels and round-trips both image placements through project save and reload', async () => {
    const el = await renderApp();
    await loadProjectFile(el, twoPanelProject());
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    expect(svg?.querySelectorAll('clipPath[id^="clip-"]')).toHaveLength(2);
    expect(svg?.querySelectorAll('image')).toHaveLength(2);

    await act(async () => svg?.dispatchEvent(pointer('pointerdown', 200, 400)));
    const mergeButton = [...el.querySelectorAll('button')].find((button) => button.textContent?.includes('と結合'));
    expect(mergeButton).toBeTruthy();
    await act(async () => {
      mergeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを結合しました');

    const saved = JSON.parse(await saveProjectFile(el));
    const savedPage = saved.pages[0];
    expect(savedPage.panels).toHaveLength(1);
    expect(savedPage.topology.faces).toHaveLength(1);
    expect(savedPage.images).toHaveLength(2);
    expect(savedPage.images.map((image: { panelId: string | null }) => image.panelId).every((id: string | null) => id === savedPage.panels[0].id)).toBe(true);
    expect(saved.assets).toHaveLength(2);

    await loadProjectFile(el, JSON.stringify(saved));
    const restoredSvg = el.querySelector<SVGSVGElement>('svg.page-svg');
    expect(restoredSvg?.querySelectorAll('clipPath[id^="clip-"]')).toHaveLength(1);
    expect(restoredSvg?.querySelectorAll('image')).toHaveLength(2);
    expect(el.querySelector('.statusbar')?.textContent).toContain('読み込みました');
  });

  it('changes page size through the page settings pane and supports undo and redo', async () => {
    const el = await renderApp();
    const svg = el.querySelector<SVGSVGElement>('svg.page-svg');
    await clickButton(el, (button) => button.getAttribute('aria-label') === 'タブ ページ', 'open pages tab');
    const sizeSelect = el.querySelector<HTMLSelectElement>('select[aria-label="ページサイズ"]');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 800 1131');
    expect(sizeSelect?.value).toBe('800x1131');

    await act(async () => {
      sizeSelect!.value = '1131x800';
      sizeSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(svg?.getAttribute('viewBox')).toBe('0 0 1131 800');
    expect(el.querySelector('.statusbar')?.textContent).toContain('ページサイズを変更しました');

    await clickButton(el, (button) => button.title === '元に戻す', 'undo page resize');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 800 1131');

    await clickButton(el, (button) => button.title === 'やり直す', 'redo page resize');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 1131 800');
  });

});
