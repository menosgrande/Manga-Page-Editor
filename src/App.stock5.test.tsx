// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Stock 5 (2026-12-12): bubble/image size adjustment, page-dimension
// chips, white divider + black frame start, layer arrow end states,
// visual font picker.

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
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 900 });
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

async function renderApp() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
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
  return button!;
}

async function placeBubble(el: HTMLElement) {
  await clickButton('タブ テキスト');
  await clickButton('丸');
  const svg = el.querySelector('svg.page-svg')!;
  await act(async () => {
    svg.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
  });
  expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(1);
}

function sizeField(el: HTMLElement, label: string) {
  const input = el.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement | null;
  return Number(input?.value);
}

describe('stock 5', () => {
  it('resizes a bubble by dragging its corner handle and keeps that size through text edits', async () => {
    const el = await renderApp();
    await placeBubble(el);
    const handles = el.querySelectorAll('.bubble-handle');
    expect(handles.length).toBe(8);
    const widthBefore = sizeField(el, '吹き出しの幅');
    const heightBefore = sizeField(el, '吹き出しの高さ');
    const se = el.querySelector('.bubble-handle-se')!;
    const svg = el.querySelector('svg.page-svg')!;
    await act(async () => {
      se.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
    });
    await act(async () => {
      svg.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientX: 460, clientY: 545, button: 0 }));
    });
    await act(async () => {
      svg.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: 460, clientY: 545, button: 0 }));
    });
    expect(sizeField(el, '吹き出しの幅')).toBe(widthBefore + 60);
    expect(sizeField(el, '吹き出しの高さ')).toBe(heightBefore + 45);
    // Manual size: typing no longer refits (shrinks) the bubble.
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, '短いセリフ');
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    expect(sizeField(el, '吹き出しの幅')).toBe(widthBefore + 60);
    expect(sizeField(el, '吹き出しの高さ')).toBe(heightBefore + 45);
  });

  it('colors and disables the layer arrow at the front/back ends', async () => {
    const el = await renderApp();
    await placeBubble(el);
    await clickButton('タブ レイヤー');
    const up = () => el.querySelector('.layer-row button[aria-label="前面へ"]') as HTMLButtonElement;
    const down = () => el.querySelector('.layer-row button[aria-label="背面へ"]') as HTMLButtonElement;
    // Only layer above the borders: already frontmost.
    expect(up().disabled).toBe(true);
    expect(up().className).toContain('layer-arrow-end');
    expect(down().disabled).toBe(false);
    await act(async () => { down().click(); });
    // Now behind the borders layer: backmost.
    expect(down().disabled).toBe(true);
    expect(down().className).toContain('layer-arrow-end');
    expect(up().disabled).toBe(false);
  });

  it('applies page dimensions from preset chips and custom fields immediately', async () => {
    const el = await renderApp();
    await clickButton('タブ ページ');
    const svg = el.querySelector('svg.page-svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 800 1131');
    await clickButton('ページサイズ SNS 1:1');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1080 1080');
    const widthInput = el.querySelector('input[aria-label="ページ幅"]') as HTMLInputElement;
    await act(async () => { widthInput.focus(); });
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(widthInput, '900');
      widthInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => {
      widthInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(svg.getAttribute('viewBox')).toBe('0 0 900 1080');
  });

  it('defaults new bubbles to antique and picks fonts by preview', async () => {
    const el = await renderApp();
    await placeBubble(el);
    const antique = el.querySelector('button[aria-label="フォント 源暎アンチック"]') as HTMLButtonElement;
    expect(antique.getAttribute('aria-pressed')).toBe('true');
    await clickButton('書体ジャンル 筆文字');
    await clickButton('フォント 佑字 肅（筆文字）');
    const glyph = [...el.querySelectorAll('svg.page-svg text')].find((node) => node.textContent === '文');
    expect(glyph?.getAttribute('font-family')).toContain('Yuji Syuku');
    // Font size chips apply directly.
    await clickButton('文字サイズ 32');
    const sized = [...el.querySelectorAll('svg.page-svg text')].find((node) => node.textContent === '文');
    expect(sized?.getAttribute('font-size')).toBe('32');
  });
});
