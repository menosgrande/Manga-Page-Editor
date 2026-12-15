// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Entry ownership (2026-12-15, Issue #57): an image brought in
// without a panel in mind belongs to the first empty panel in
// reading order instead of landing loose on the page. With no empty
// panel it stays as material, unplaced. Bubbles and effects carry
// the panel they were placed in.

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
  class FakeImage {
    naturalWidth = 800;
    naturalHeight = 600;
    width = 800;
    height = 600;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  (globalThis as Record<string, unknown>).Image = FakeImage;
  HTMLCanvasElement.prototype.getContext = (() => ({
    drawImage: () => {},
    getImageData: () => {
      const data = new Uint8ClampedArray(48 * 48 * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
      return { data };
    },
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  await clearAutosave();
});

// Two side-by-side panels; reading order is right first, then left.
function project(occupied: string[]): Project {
  return {
    version: 3,
    assets: [
      { id: 'a1', src: 'data:image/png;base64,one', name: 'one.png', width: 800, height: 600, hasAlpha: false, library: true },
    ],
    pages: [{
      id: 'page-1',
      page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: '#ffffff' } },
      panels: [
        { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
        { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
      ],
      images: occupied.map((panelId, index) => ({
        id: `existing-${index}`, assetId: 'a1', name: 'one.png',
        x: panelId === 'right' ? 404 : 4, y: 4, width: 392, height: 1123,
        rotation: 0, panelId, opacity: 1, coverMode: true,
      })),
      bubbles: [],
    }],
  };
}

async function renderSeeded(p: Project): Promise<HTMLElement> {
  await saveAutosave(p);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  expect(restore).toBeTruthy();
  await act(async () => {
    restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  return container;
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

function buttonByText(scope: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
  ) as HTMLButtonElement | undefined;
}

async function addOneFile(el: HTMLElement, name = 'new.png') {
  const input = el.querySelector('input[type=file][accept="image/*"][multiple]') as HTMLInputElement;
  expect(input).toBeTruthy();
  const file = new window.File(['x'], name, { type: 'image/png' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function imageClips(el: HTMLElement): (string | null)[] {
  return [...el.querySelectorAll('svg.page-svg g[data-layer="image"]')]
    .map((g) => g.getAttribute('clip-path'));
}

describe('entry ownership 2026-12-15', () => {
  it('single file add with no panel selected lands in the first empty panel (reading order)', async () => {
    const el = await renderSeeded(project([]));
    await addOneFile(el);
    expect(imageClips(el)).toEqual(['url(#clip-right)']);
    expect(el.textContent).toContain('new.png を追加しました');
  });

  it('single file add skips occupied panels', async () => {
    const el = await renderSeeded(project(['right']));
    await addOneFile(el);
    expect(imageClips(el).sort()).toEqual(['url(#clip-left)', 'url(#clip-right)']);
  });

  it('single file add with no empty panel stays as material, unplaced', async () => {
    const el = await renderSeeded(project(['right', 'left']));
    await addOneFile(el);
    expect(imageClips(el)).toHaveLength(2);
    expect(el.textContent).toContain('空きコマがないため「new.png」を素材に追加しました');
  });

  it('material click with no panel selected lands in the first empty panel', async () => {
    const el = await renderSeeded(project(['right']));
    await click(buttonByText(el, 'タブ 素材'));
    await click(buttonByText(el, '素材 one.png を配置'));
    expect(imageClips(el).sort()).toEqual(['url(#clip-left)', 'url(#clip-right)']);
    expect(el.textContent).toContain('をコマ2（中左）に配置しました');
  });

  it('material click with no empty panel does not place and says so', async () => {
    const el = await renderSeeded(project(['right', 'left']));
    await click(buttonByText(el, 'タブ 素材'));
    await click(buttonByText(el, '素材 one.png を配置'));
    expect(imageClips(el)).toHaveLength(2);
    expect(el.textContent).toContain('空きコマがないため「one.png」を配置しませんでした');
  });

  it('a bubble placed in a panel belongs to that panel in the layer list', async () => {
    const el = await renderSeeded(project([]));
    await click(buttonByText(el, 'タブ テキスト'));
    await click(buttonByText(el, '丸'));
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 600, clientY: 500 }),
      );
    });
    await click(buttonByText(el, 'タブ レイヤー'));
    const groups = [...el.querySelectorAll('.layer-group')];
    const rightGroup = groups.find((g) => g.querySelector('.layer-group-head')?.textContent?.includes('コマ1'));
    expect(rightGroup?.textContent).toContain('吹「文字を入力」');
  });

  it('an effect added from a panel is clipped to that panel', async () => {
    const el = await renderSeeded(project([]));
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 500, button: 0 }),
      );
    });
    await click(buttonByText(el, 'このコマに集中線を追加'));
    const effectGroup = el.querySelector('svg.page-svg g[data-layer="effect"]');
    expect(effectGroup?.getAttribute('clip-path')).toBe('url(#clip-left)');
  });
});
