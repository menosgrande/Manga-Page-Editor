// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Regressions from the 2026-12-15 real-production check (Issue #57):
// - "10% 小さく" shrank a cover image past the cover floor, leaving gaps.
// - Bulk-adding files stacked everything outside the panels.
// - Placing a bubble switched the left panel to layers every time.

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
  // jsdom never loads images; report a fixed natural size instead.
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

const twoPanels: Project = {
  version: 3,
  assets: [{ id: 'a1', src: 'data:image/png;base64,one', name: 'one.png', width: 800, height: 600 }],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [
      { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
      { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
    ],
    images: [
      // Covering the right panel exactly in height: any shrink would gap.
      { id: 'img1', assetId: 'a1', name: 'one.png', x: 200, y: 0, width: 1200, height: 1131, rotation: 0, panelId: 'right', opacity: 1, coverMode: true },
    ],
    bubbles: [],
  }],
};

async function renderSeeded(project: Project): Promise<HTMLElement> {
  await saveAutosave(project);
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

describe('entry fixes 2026-12-15', () => {
  it('stops "10% 小さく" at the cover floor', async () => {
    const el = await renderSeeded(twoPanels);
    const imgEl = el.querySelector('svg.page-svg image');
    await act(async () => {
      imgEl?.parentElement?.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 600, clientY: 500 }));
    });
    const shrink = buttonByText(el, '10% 小さく');
    expect(shrink).toBeTruthy();
    for (let i = 0; i < 5; i++) await click(shrink);
    const img = el.querySelector('svg.page-svg image');
    expect(Number(img?.getAttribute('width'))).toBeGreaterThanOrEqual(400);
    expect(Number(img?.getAttribute('height'))).toBeGreaterThanOrEqual(1131 - 1);
  });

  it('distributes bulk-added files into empty panels and keeps overflow as material', async () => {
    const empty: Project = {
      ...twoPanels,
      assets: [],
      pages: [{ ...twoPanels.pages[0], images: [] }],
    };
    const el = await renderSeeded(empty);
    const input = el.querySelector('input[type=file][accept="image/*"][multiple]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const files = [1, 2, 3].map((n) => new window.File([`x${n}`], `p${n}.png`, { type: 'image/png' }));
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    await act(async () => {
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    for (let i = 0; i < 40 && el.querySelectorAll('svg.page-svg image').length < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    }
    // Two empty panels get one image each; the third stays unplaced.
    expect(el.querySelectorAll('svg.page-svg image').length).toBe(2);
    expect(el.textContent).toContain('2枚を空きコマへ順に配置しました');
    expect(el.textContent).toContain('あふれた1枚は素材に残しました');
  });

  it('keeps the text tab open after placing a bubble', async () => {
    const el = await renderSeeded({ ...twoPanels, pages: [{ ...twoPanels.pages[0], images: [] }] });
    await click(buttonByText(el, 'タブ テキスト'));
    await click(buttonByText(el, '丸'));
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500 }),
      );
    });
    const head = el.querySelector('.left-panel-head span')?.textContent;
    expect(head).toBe('テキスト');
  });
});
