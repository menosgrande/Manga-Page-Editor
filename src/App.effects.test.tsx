// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Effect lines (集中線/流線) can be added to the selected panel from the
// context strip, render as lines clipped to the panel, appear in the
// layer list, and can be deleted again.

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
  const init = { bubbles: true, clientX, clientY, pointerId: 1, button: 0 };
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

function buttonByLabel(scope: ParentNode, label: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label,
  ) as HTMLButtonElement | undefined;
}

describe('effect lines', () => {
  it('adds concentration lines to the selected panel and deletes them', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    await act(async () => {});
    const el = container;
    const svg = el.querySelector('svg.page-svg')!;

    // Select the (only) panel, then add concentration lines from the strip.
    await act(async () => svg.dispatchEvent(pointer('pointerdown', 200, 300)));
    await click(buttonByLabel(el, 'このコマに集中線を追加'));

    const effectGroup = el.querySelector('[data-layer="effect"]');
    expect(effectGroup).toBeTruthy();
    expect(effectGroup?.querySelectorAll('path').length).toBe(44) // weak default density;
    expect(effectGroup?.getAttribute('clip-path')).toContain('clip-');
    // Inspector shows effect controls; layer list names the effect.
    expect(el.querySelector('input[aria-label="効果線の本数"]')).toBeTruthy();
    expect(el.textContent).toContain('集中線');
    // Undo removes it, redo brings it back.
    await act(async () => {
      document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(el.querySelector('[data-layer="effect"]')).toBeNull();
    await act(async () => {
      document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
    });
    expect(el.querySelector('[data-layer="effect"]')).toBeTruthy();
    // Delete from the strip (redo cleared the selection, so re-select
    // the effect first by clicking it on the canvas).
    const group = el.querySelector('[data-layer="effect"]')!;
    await act(async () => group.dispatchEvent(pointer('pointerdown', 400, 500)));
    await act(async () => svg.dispatchEvent(pointer('pointerup', 400, 500)));
    await click(buttonByLabel(el, '削除'));
    expect(el.querySelector('[data-layer="effect"]')).toBeNull();
  });

  it('adds speed lines', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    await act(async () => {});
    const el = container;
    const svg = el.querySelector('svg.page-svg')!;
    await act(async () => svg.dispatchEvent(pointer('pointerdown', 200, 300)));
    await click(buttonByLabel(el, 'このコマに流線を追加'));
    const effectGroup = el.querySelector('[data-layer="effect"]');
    expect(effectGroup).toBeTruthy();
    expect(el.querySelector('input[aria-label="流線の角度"]')).toBeTruthy();
  });
});
