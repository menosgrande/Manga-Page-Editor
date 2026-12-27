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
    await act(async () => { (el.querySelector('.layer-add') as HTMLButtonElement)?.click(); });
    await addImageThroughPicker();
    expect(el.querySelector('.statusbar')?.textContent).toContain('test.png を追加しました');
    const imageEl = el.querySelector('svg.page-svg image');
    expect(imageEl).not.toBeNull();

    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      imageEl?.dispatchEvent(pointer('pointerdown', 400, 500));
    });

    // The new bubble is selected, so the inspector shows its text editor.
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement | null;
    expect(textarea?.value).toBe('文字を入力');
  });

  it('drags the tail tip instead of the bubble body when grabbing near the tip', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Catalog 丸 is created at x=358,y=445 (84x110 fitted to the
    // placeholder text at 22px, vertical) with its tail tip near
    // (352,573) and stays selected. Grab near the tip and
    // drag: the tail must move, the body must not.
    const bubbleGroup = el.querySelector('svg.page-svg g > path[fill="#ffffff"]')?.parentElement;
    expect(bubbleGroup).toBeTruthy();
    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', 352, 573));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 470, 760));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 470, 760));
    });
    const inputs = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
    const xInput = inputs[0];
    expect(xInput?.value).toBe('346');
    const tailHandle = el.querySelector('circle.tail-handle');
    expect(Number(tailHandle?.getAttribute('cx'))).toBeGreaterThan(400);
  });

  it('reorients the tail on drop after a long bubble move, but not after a short one', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Catalog 丸 at x=358,y=445; tail tip near (364,554). Short move
    // (+30,+10): the tail follows the bubble.
    const bubbleGroup = el.querySelector('svg.page-svg g > path[fill="#ffffff"]')?.parentElement;
    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 430, 510));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 430, 510));
    });
    let handle = el.querySelector('circle.tail-handle');
    expect(Number(handle?.getAttribute('cx'))).toBeCloseTo(391.5, 0);
    expect(Number(handle?.getAttribute('cy'))).toBeCloseTo(568.7, 0);

    // Long move (+200,+150): on drop the tail re-aims at its original
    // page spot, keeping its original length instead of stretching
    // all the way back to it or maxing out.
    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', 430, 510));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 630, 660));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 630, 660));
    });
    handle = el.querySelector('circle.tail-handle');
    expect(Number(handle?.getAttribute('cx'))).toBeCloseTo(570.4, 0);
    expect(Number(handle?.getAttribute('cy'))).toBeCloseTo(637.2, 0);
    const inputs = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
    expect(inputs[0]?.value).toBe('576');
  });

  it('does not clamp number input mid-typing', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    const rows = [...el.querySelectorAll('.inspector .field-row')];
    const lengthRow = rows.find((row) => row.textContent?.includes('トゲ長さ'));
    const input = lengthRow?.querySelector('input') as HTMLInputElement;
    expect(input).toBeTruthy();
    const setValue = async (value: string) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    };
    await act(async () => {
      input.dispatchEvent(new window.FocusEvent('focus', { bubbles: true }));
    });
    await setValue('1');
    expect(input.value).toBe('1');
    await setValue('15');
    await setValue('150');
    expect(input.value).toBe('150');
    await act(async () => {
      input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
    });
    const handle = el.querySelector('circle.tail-handle');
    // Center (400,500), tail toward lower-left; 150 exceeds the
    // maximum tail length for this bubble, so it caps at 24 and the
    // tip stays near y≈563 instead of stretching away.
    expect(Math.abs(Number(handle?.getAttribute('cy')) - 563)).toBeLessThan(120);
  });

  it('clears the selection with Escape', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.inspector textarea')).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.inspector textarea')).toBeNull();
    expect(el.querySelector('.property-pane')).toBeNull();
  });
});
