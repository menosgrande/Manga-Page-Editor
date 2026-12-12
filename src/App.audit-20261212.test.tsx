// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Regressions from the 2026-12-12 doujin-production audit:
// - Ctrl+wheel did not zoom the page; initial zoom was not whole-page fit.
// - Long dialogue grew the bubble without bound over neighboring panels.
// - Preview kept editor panels and showed the transparent page as black.
// - Export had no print-scale size, white background, or layered ORA.
// - Copy/paste and arrow-key nudging appeared dead after canvas clicks.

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
    root?.render(<App startBlank />);
  });
  // Let the initial fit-zoom rAF land.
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
  return button;
}

function zoomLabel(el: HTMLElement) {
  return el.querySelector('.zoom-float span')?.textContent ?? '';
}

async function placeBubble(el: HTMLElement) {
  await clickButton('タブ テキスト');
  await clickButton('丸');
  const svg = el.querySelector('svg.page-svg')!;
  await act(async () => {
    svg.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 400, button: 0 }));
  });
  expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(1);
}

describe('audit fixes 2026-12-12', () => {
  it('opens at whole-page fit zoom', async () => {
    const el = await renderApp();
    // Viewport 1000x900, page 800x1131: fit = min(952/800, 852/1131) = 75%.
    expect(zoomLabel(el)).toBe('75%');
  });

  it('zooms the page with Ctrl+wheel', async () => {
    const el = await renderApp();
    const before = zoomLabel(el);
    const svg = el.querySelector('svg.page-svg')!;
    await act(async () => {
      svg.dispatchEvent(new window.WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -240, clientX: 400, clientY: 400 }));
    });
    expect(zoomLabel(el)).not.toBe(before);
    expect(parseInt(zoomLabel(el), 10)).toBeGreaterThan(parseInt(before, 10));
  });

  it('preview hides editor panels and shows a white page', async () => {
    const el = await renderApp();
    expect(el.querySelector('.left-panel')).toBeTruthy();
    await clickButton('プレビュー');
    expect(el.querySelector('.left-panel')).toBeNull();
    expect(el.querySelector('.left-rail')).toBeNull();
    expect(el.querySelector('.inspector')).toBeNull();
    const white = [...el.querySelectorAll('svg.page-svg > rect')].find(
      (r) => r.getAttribute('fill') === '#ffffff',
    );
    expect(white).toBeTruthy();
    await clickButton('編集に戻る');
    expect(el.querySelector('.left-panel')).toBeTruthy();
  });

  it('caps bubble growth for long dialogue inside the panel', async () => {
    const el = await renderApp();
    await placeBubble(el);
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    const longText = 'あ'.repeat(220);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, longText);
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const widthField = [...el.querySelectorAll('.inspector .field-row')].find((row) =>
      row.querySelector('label')?.textContent === '幅',
    );
    const width = Number(widthField?.querySelector('input')?.value);
    // Single full-page panel: growth stops short of the 800px page width.
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(784);
  });

  it('offers print-scale, white-background and ORA export', async () => {
    const el = await renderApp();
    await clickButton('PNG出力');
    const menu = el.querySelector('.export-menu');
    expect(menu?.textContent).toContain('4x');
    expect(menu?.textContent).toContain('3200×4524px');
    expect(menu?.textContent).toContain('背景を白にする');
    expect(menu?.textContent).toContain('ORA（レイヤー付き）で出力');
  });

  it('has a dotted whisper bubble in the catalog', async () => {
    const el = await renderApp();
    await clickButton('タブ テキスト');
    const whisper = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'ささやき');
    expect(whisper).toBeTruthy();
    expect(whisper?.querySelector('path')?.getAttribute('stroke-dasharray')).toBeTruthy();
  });

  it('copies, pastes and nudges the selected bubble from the keyboard', async () => {
    const el = await renderApp();
    await placeBubble(el);
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
    });
    expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(2);
    const xField = () =>
      [...el.querySelectorAll('.inspector .field-row')].find(
        (row) => row.querySelector('label')?.textContent === 'X位置',
      )?.querySelector('input')?.value;
    const before = Number(xField());
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      window.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
    });
    expect(Number(xField())).toBe(before + 1);
  });
});
