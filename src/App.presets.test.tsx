// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Panel layout presets: applying one replaces the layout (with a
// confirmation when the page already has content), keeps bubbles, and
// is undoable.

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

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function pointer(type: string, clientX: number, clientY: number): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1 };
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

async function renderApp() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  return container;
}

async function clickButton(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  );
  expect(button, `button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}


async function loadProjectFile(el: HTMLElement, source: string) {
  const input = el.querySelector<HTMLInputElement>('input[accept="application/json,.json"]');
  expect(input).toBeTruthy();
  const file = new File([source], 'project.json', { type: 'application/json' });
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

const panelCount = () => container?.querySelectorAll('svg.page-svg clipPath[id^="clip-"]').length ?? 0;

describe('panel presets', () => {
  it('applies a preset to an empty page without confirmation', async () => {
    const el = await renderApp();
    expect(panelCount()).toBe(1);
    await clickButton('タブ コマ割り');
    await clickButton('プリセットから作り直す');
    expect(el.querySelectorAll('.preset-item').length).toBeGreaterThanOrEqual(40);
    await clickButton('プリセット 2×2');
    expect(panelCount()).toBe(4);
    expect(el.querySelector('.statusbar')?.textContent).toContain('プリセット「2×2」を適用しました');
    // The drawer closes once the preset is applied.
    expect(el.querySelector('.preset-drawer')).toBeNull();
  });

  it('closes the drawer with Escape without applying', async () => {
    const el = await renderApp();
    await clickButton('タブ コマ割り');
    await clickButton('プリセットから作り直す');
    expect(el.querySelector('.preset-drawer')).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.preset-drawer')).toBeNull();
    expect(panelCount()).toBe(1);
  });

  it('confirms before replacing a layout with content, keeps bubbles, and undoes', async () => {
    const el = await renderApp();
    await clickButton('テキスト');
    const bubbleTool = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('楕円'));
    await act(async () => {
      bubbleTool?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.layer-list')?.textContent).toContain('セリフを入力');

    await clickButton('タブ コマ割り');
    await clickButton('プリセットから作り直す');
    await clickButton('プリセット 上下3分割');
    // Confirmation is required because the page has a bubble.
    expect(panelCount()).toBe(1);
    await clickButton('適用する');
    // Applying a preset lands on the layers tab, ready to add images.
    expect(panelCount()).toBe(3);
    expect(el.querySelector('.layer-list')?.textContent).toContain('セリフを入力');

    const undoButton = [...el.querySelectorAll('button')].find((b) => b.getAttribute('title') === '元に戻す');
    await act(async () => {
      undoButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(panelCount()).toBe(1);
  });

  it('merges a panel with a neighbor from the inspector', async () => {
    const el = await renderApp();
    await clickButton('タブ コマ割り');
    await clickButton('プリセットから作り直す');
    await clickButton('プリセット 2×2');
    expect(panelCount()).toBe(4);

    // Select the top-right panel (reading order first) via the canvas.
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', 600, 200));
    });
    const mergeButton = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('と結合'));
    expect(mergeButton).toBeTruthy();
    await act(async () => {
      mergeButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(panelCount()).toBe(3);
    expect(el.querySelector('.statusbar')?.textContent).toContain('コマを結合しました');

    const undoButton = [...el.querySelectorAll('button')].find((b) => b.getAttribute('title') === '元に戻す');
    await act(async () => {
      undoButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(panelCount()).toBe(4);
  });

  it('shows per-image assignment controls and applies explicit panel or no-clip choices', async () => {
    const el = await renderApp();
    const leftSrc = 'data:image/png;base64,AA==';
    const rightSrc = 'data:image/png;base64,AQ==';
    const project = {
      version: 3,
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: 'transparent' },
        panels: [
          { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
          { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
        ],
        images: [
          { id: 'image-left', assetId: 'asset-left', name: 'left.png', x: 80, y: 200, width: 160, height: 160, rotation: 0, panelId: 'left', opacity: 1 },
          { id: 'image-right', assetId: 'asset-right', name: 'right.png', x: 520, y: 200, width: 160, height: 160, rotation: 0, panelId: 'right', opacity: 1 },
        ],
        bubbles: [],
      }],
      assets: [
        { id: 'asset-left', src: leftSrc, name: 'left.png', width: 100, height: 100 },
        { id: 'asset-right', src: rightSrc, name: 'right.png', width: 100, height: 100 },
      ],
    };
    await loadProjectFile(el, JSON.stringify(project));

    await clickButton('タブ コマ割り');
    await clickButton('プリセットから作り直す');
    await clickButton('プリセット 上下2分割');
    const leftSelect = el.querySelector<HTMLSelectElement>('select[aria-label="left.pngの移動先"]');
    const rightSelect = el.querySelector<HTMLSelectElement>('select[aria-label="right.pngの移動先"]');
    expect(leftSelect).toBeTruthy();
    expect(rightSelect).toBeTruthy();
    expect(leftSelect?.querySelector('option[value="none"]')?.textContent).toContain('コマ外');
    expect(rightSelect?.querySelectorAll('option')).toHaveLength(3);

    await act(async () => {
      leftSelect!.value = 'none';
      leftSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
      rightSelect!.value = '1';
      rightSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await clickButton('適用する');

    const svg = el.querySelector('svg.page-svg');
    expect(svg?.querySelectorAll('clipPath[id^="clip-"]')).toHaveLength(2);
    const leftImage = [...(svg?.querySelectorAll('image') ?? [])].find((image) => image.getAttribute('href') === leftSrc);
    const rightImage = [...(svg?.querySelectorAll('image') ?? [])].find((image) => image.getAttribute('href') === rightSrc);
    expect(leftImage?.parentElement?.getAttribute('clip-path')).toBeNull();
    expect(rightImage?.parentElement?.getAttribute('clip-path')).toMatch(/^url\(#clip-/);
    expect(el.querySelector('.statusbar')?.textContent).toContain('プリセット「上下2分割」を適用しました');
  });

});
