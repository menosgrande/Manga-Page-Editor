// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Regression test for the drag-release crash: onUp used to read drag refs
// inside setHistory updaters after nulling them. State updaters run during
// render (after the handler returns), so the updater dereferenced null,
// threw during render, and unmounted the whole app on pointer release.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom lacks pointer capture and SVG geometry APIs used by the canvas.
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

describe('drag release', () => {
  it('keeps the app mounted after releasing a boundary drag', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App startBlank />);
    });

    const svg = container.querySelector('svg.page-svg');
    expect(svg).not.toBeNull();

    const clickTool = async (label: string) => {
      const button =
        container?.querySelector(`button[aria-label="${label}"]`) ??
        [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(label));
      expect(button, `tool button ${label}`).toBeTruthy();
      await act(async () => {
        button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
    };

    // Split the page vertically so a draggable (non-fixed) boundary exists.
    await clickTool('タブ コマ割り');
    await clickTool('コマ分割');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 100));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 400, 1000));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 400, 1000));
    });
    expect(container.querySelector('.statusbar')?.textContent).toContain('コマを分割しました');

    // Grab the new boundary, move it, then release. The release is what
    // used to crash the app.
    await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'v', bubbles: true })); });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 450, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 450, 500));
    });

    const statusbar = container.querySelector('.statusbar');
    expect(statusbar).not.toBeNull();
    expect(statusbar?.textContent).toContain('コマ境界を調整しました');
  });
});
