// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Usability regressions found in a hands-on session:
// - With the bubble tool active, clicking on top of an image must create a
//   bubble (the image drag handler used to swallow the click).
// - Escape must clear the selection.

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
  // jsdom never loads images; report a fixed size immediately.
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 800;
    naturalHeight = 600;
    width = 800;
    height = 600;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  globalThis.Image = FakeImage as unknown as typeof Image;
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

async function clickTool(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(label));
  expect(button, `tool button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function addImageThroughPicker() {
  const input = container?.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement | null;
  expect(input).not.toBeNull();
  const file = new window.File(['fake'], 'test.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input?.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('usability fixes', () => {
  it('creates a bubble when clicking on top of an image with the bubble tool', async () => {
    const el = await renderApp();
    await clickTool('画像追加');
    await addImageThroughPicker();
    expect(el.querySelector('.statusbar')?.textContent).toContain('test.png を追加しました');
    const imageEl = el.querySelector('svg.page-svg image');
    expect(imageEl).not.toBeNull();

    await clickTool('吹き出し');
    await act(async () => {
      imageEl?.dispatchEvent(pointer('pointerdown', 400, 500));
    });

    // The new bubble is selected, so the inspector shows its text editor.
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement | null;
    expect(textarea?.value).toBe('セリフを入力');
  });

  it('drags the tail tip instead of the bubble body when grabbing near the tip', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('吹き出し');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Bubble is created at x=285,y=445 (230x110) with its tail tip at
    // (400,625) and stays selected. Grab the bubble body near the tip and
    // drag: the tail must move, the body must not.
    const bubbleGroup = el.querySelector('svg.page-svg g > path')?.parentElement;
    expect(bubbleGroup).toBeTruthy();
    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', 400, 610));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 470, 680));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 470, 680));
    });
    const inputs = [...el.querySelectorAll('.inspector .field-row input')] as HTMLInputElement[];
    const xInput = inputs[0];
    expect(xInput?.value).toBe('285');
    const tailHandle = el.querySelector('circle.tail-handle');
    expect(Number(tailHandle?.getAttribute('cx'))).toBeGreaterThan(400);
  });

  it('clears the selection with Escape', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('吹き出し');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.inspector textarea')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.inspector textarea')).toBeNull();
    expect(el.textContent).toContain('要素が選択されていません');
  });
});
