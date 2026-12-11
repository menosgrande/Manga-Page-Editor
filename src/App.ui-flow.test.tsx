// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Navigation-flow regression tests for the consolidated UI:
// single left rail (layers first), Excel-style property pane,
// save-time export menu, preset -> layers transition.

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

async function renderApp(): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  await act(async () => {});
  return container;
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

function buttonByLabel(el: HTMLElement, label: string): HTMLButtonElement | undefined {
  return [...el.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
}

describe('ui navigation flow', () => {
  it('has a single left rail with layers first and image add inside the layers panel', async () => {
    const el = await renderApp();
    const railButtons = [...el.querySelectorAll('.left-rail button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
    );
    expect(railButtons.slice(0, 3)).toEqual(['タブ レイヤー', 'タブ コマ割り', 'タブ ページ']);
    // Layers is the home tab: panel open, image-add entry inside it.
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('レイヤー');
    expect(buttonByLabel(el, '画像を追加')).toBeTruthy();
    // No second rail, no context bar, no property pane without a selection.
    expect(el.querySelectorAll('.left-rail')).toHaveLength(1);
    expect(el.querySelector('.context-bar')).toBeNull();
    expect(el.querySelector('.property-pane')).toBeNull();
  });

  it('shows the armed-mode banner when adding an image without a selected panel', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, '画像を追加'));
    expect(el.querySelector('.mode-banner')?.textContent).toContain('画像を入れるコマをクリック');
    expect(el.querySelector('.layers-add-main.armed')).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.mode-banner')).toBeNull();
  });

  it('lands on the layers tab after applying a preset', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ コマ割り'));
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('コマ割り');
    await click(buttonByLabel(el, 'プリセットから作り直す'));
    await click(buttonByLabel(el, 'プリセット 上下3分割'));
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('レイヤー');
    expect(buttonByLabel(el, '画像を追加')).toBeTruthy();
  });

  it('opens the property pane for a selection and closes it on deselect', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '楕円'));
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.property-pane')).toBeTruthy();
    await click(buttonByLabel(el, 'プロパティを閉じる'));
    expect(el.querySelector('.property-pane')).toBeNull();
  });

  it('keeps page dimensions in the pages tab, not the property pane', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ ページ'));
    expect(el.querySelector('.property-pane')).toBeNull();
    expect(el.querySelector('.left-panel')?.textContent).toContain('ページ寸法');
    const svg = el.querySelector('svg.page-svg');
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '楕円'));
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Pane switched to bubble properties; page settings are gone.
    expect(el.querySelector('.property-pane')?.textContent).toContain('セリフ');
    expect(el.querySelector('.property-pane')?.textContent).not.toContain('ページ寸法');
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.property-pane')).toBeNull();
  });

  it('chooses the export size in the save-time PNG menu', async () => {
    const el = await renderApp();
    expect(el.querySelector('.export-menu')).toBeNull();
    await click(buttonByLabel(el, 'PNG出力'));
    const menu = el.querySelector('.export-menu');
    expect(menu).toBeTruthy();
    expect(menu?.textContent).toContain('1600×2262px');
    const size3 = [...(menu?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes('2400×3393px'),
    );
    await click(size3);
    expect(size3?.getAttribute('aria-checked')).toBe('true');
    // Escape closes without exporting.
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.export-menu')).toBeNull();
    // The scale is not duplicated in page settings.
    await click(buttonByLabel(el, 'タブ ページ'));
    expect(el.querySelector('select[aria-label="PNG出力倍率"]')).toBeNull();
  });
});
