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

const panelCount = () => container?.querySelectorAll('svg.page-svg clipPath[id^="clip-"]').length ?? 0;

describe('panel presets', () => {
  it('applies a preset to an empty page without confirmation', async () => {
    const el = await renderApp();
    expect(panelCount()).toBe(1);
    await clickButton('コマ割りプリセット');
    expect(el.querySelectorAll('.preset-item').length).toBeGreaterThanOrEqual(40);
    await clickButton('プリセット 2×2');
    expect(panelCount()).toBe(4);
    expect(el.querySelector('.statusbar')?.textContent).toContain('プリセット「2×2」を適用しました');
    // The drawer closes once the preset is applied.
    expect(el.querySelector('.preset-drawer')).toBeNull();
  });

  it('closes the drawer with Escape without applying', async () => {
    const el = await renderApp();
    await clickButton('コマ割りプリセット');
    expect(el.querySelector('.preset-drawer')).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.preset-drawer')).toBeNull();
    expect(panelCount()).toBe(1);
  });

  it('confirms before replacing a layout with content, keeps bubbles, and undoes', async () => {
    const el = await renderApp();
    const bubbleTool = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('吹き出し'));
    await act(async () => {
      bubbleTool?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.layer-list')?.textContent).toContain('セリフを入力');

    await clickButton('コマ割りプリセット');
    await clickButton('プリセット 上下3分割');
    // Confirmation is required because the page has a bubble.
    expect(panelCount()).toBe(1);
    await clickButton('適用する');
    await clickButton('タブ レイヤー');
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
    await clickButton('コマ割りプリセット');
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
});
