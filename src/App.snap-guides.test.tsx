// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave } from './core/autosave';

// Dragging a bubble snaps its edges/center to page, panel, and other
// element lines and draws alignment guides while the snap holds.
// Alt-dragging moves freely.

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
  await clearAutosave();
});

function pointer(type: string, clientX: number, clientY: number, altKey = false): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1, altKey, button: 0 };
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
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
}

describe('snap and alignment guides', () => {
  it('snaps a dragged bubble center to the page center and draws a guide; Alt frees it', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    await act(async () => {});
    const el = container;
    const svg = el.querySelector('svg.page-svg')!;

    // Place a bubble centered on the page center line (x=400).
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '丸'));
    await act(async () => {
      svg.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    const editor = el.querySelector('textarea.bubble-inline-edit') as HTMLTextAreaElement | null;
    await act(async () => { editor?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    const bubbleGroup = el.querySelector('[data-layer="bubble"]')!;
    const boxX = () => Number(el.querySelector('.selection-box')?.getAttribute('x'));
    const startX = boxX();
    expect(startX + Number(el.querySelector('.selection-box')?.getAttribute('width')) / 2).toBeCloseTo(400, 0);

    // Drag 6px right: within snap range, so it stays centered and a
    // vertical guide appears on the center line.
    await act(async () => bubbleGroup.dispatchEvent(pointer('pointerdown', 400, 500)));
    await act(async () => svg.dispatchEvent(pointer('pointermove', 406, 500)));
    expect(boxX()).toBeCloseTo(startX, 1);
    const guide = el.querySelector('.snap-guides line');
    expect(guide).toBeTruthy();
    expect(Number(guide?.getAttribute('x1'))).toBeCloseTo(400, 1);

    // Drag well past the threshold: free again, guide gone.
    await act(async () => svg.dispatchEvent(pointer('pointermove', 470, 500)));
    expect(boxX()).toBeCloseTo(startX + 70, 0);
    expect(el.querySelector('.snap-guides')).toBeNull();
    await act(async () => svg.dispatchEvent(pointer('pointerup', 470, 500)));

    // Alt-drag back near the center line: no snap, exact offset kept.
    const movedX = boxX();
    await act(async () => bubbleGroup.dispatchEvent(pointer('pointerdown', 470, 500)));
    await act(async () => svg.dispatchEvent(pointer('pointermove', 406, 500, true)));
    expect(boxX()).toBeCloseTo(movedX - 64, 0);
    expect(el.querySelector('.snap-guides')).toBeNull();
    await act(async () => svg.dispatchEvent(pointer('pointerup', 406, 500)));
  });
});
