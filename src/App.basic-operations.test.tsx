// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Regression tests for the basic operations verified with real material on
// 2026-12-11: image lands in the clicked panel, two bubbles stay
// independent, and clicking outside the canvas clears the selection.
// (The original report turned out to be stale automation coordinates, so
// these lock in the correct behaviour.)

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
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 832;
    naturalHeight = 1216;
    width = 832;
    height = 1216;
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

async function clickButtonByText(el: HTMLElement, text: string) {
  const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  expect(button, `button ${text}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function clickSvg(el: HTMLElement, x: number, y: number) {
  const svg = el.querySelector('svg.page-svg');
  await act(async () => {
    svg?.dispatchEvent(pointer('pointerdown', x, y));
  });
  await act(async () => {
    svg?.dispatchEvent(pointer('pointerup', x, y));
  });
}

async function addImageThroughPicker(el: HTMLElement, name: string) {
  const input = el.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement | null;
  expect(input).not.toBeNull();
  const file = new window.File(['fake'], name, { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input?.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('basic operations (real-material verification)', () => {
  it('adds each image to the panel that was clicked', async () => {
    const el = await renderApp();
    // 上1・下2 preset: panels are コマ1（上）, コマ2（下右）, コマ3（下左）.
    await clickButtonByText(el, 'コマ割り');
    const preset = [...el.querySelectorAll('.preset-drawer button')].find(
      (b) => b.textContent?.trim() === '上1・下2',
    );
    expect(preset).toBeTruthy();
    await act(async () => {
      preset?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });

    // Preset panel stays open; switch to layers for the per-panel add buttons.
    await clickButtonByText(el, 'レイヤー');
    const labels = ['コマ1（上）', 'コマ3（下左）', 'コマ2（下右）'];
    for (const [index, label] of labels.entries()) {
      const add = [...el.querySelectorAll('.layer-add')].find(
        (b) => b.getAttribute('aria-label') === `${label}に画像を追加`,
      ) as HTMLButtonElement | undefined;
      expect(add, `plus for ${label}`).toBeTruthy();
      await act(async () => { add?.click(); });
      await addImageThroughPicker(el, `img${index}.png`);
    }

    const groups = [...el.querySelectorAll('.layer-group')].map((g) => g.textContent ?? '');
    expect(groups.find((g) => g.includes('コマ1（上）'))).toContain('画像1（コマ1（上））');
    expect(groups.find((g) => g.includes('コマ3（下左）'))).toContain('画像2（コマ3（下左））');
    expect(groups.find((g) => g.includes('コマ2（下右）'))).toContain('画像3（コマ2（下右））');
  });

  it('keeps two bubbles independent when editing the second', async () => {
    const el = await renderApp();
    const setBubbleText = async (text: string) => {
      const textarea = el.querySelector('.property-pane textarea') as HTMLTextAreaElement | null;
      expect(textarea).not.toBeNull();
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      await act(async () => {
        setter?.call(textarea, text);
        textarea?.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    };

    await clickButtonByText(el, 'テキスト');
    await clickButtonByText(el, '丸');
    await clickSvg(el, 620, 300);
    await setBubbleText('ひとつめ');

    await clickButtonByText(el, 'テキスト');
    await clickButtonByText(el, '丸');
    await clickSvg(el, 180, 800);
    await setBubbleText('ふたつめ');

    await clickButtonByText(el, 'レイヤー');
    const layers = el.querySelector('.left-panel')?.textContent ?? '';
    expect(layers).toContain('ひとつめ');
    expect(layers).toContain('ふたつめ');
  });

  it('clears selection and closes the property pane on outside click', async () => {
    const el = await renderApp();
    await clickButtonByText(el, 'テキスト');
    await clickButtonByText(el, '丸');
    await clickSvg(el, 400, 500);
    expect(el.querySelector('.property-pane')).not.toBeNull();

    const scroll = el.querySelector('.canvas-scroll');
    expect(scroll).not.toBeNull();
    await act(async () => {
      scroll?.dispatchEvent(pointer('pointerdown', 10, 10));
    });
    expect(el.querySelector('.property-pane')).toBeNull();
  });
});
