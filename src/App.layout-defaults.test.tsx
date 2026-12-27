// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Layout-feel defaults (from a finished one-page layout): bubbles added
// to a panel land in the reading-order corner against the frame, the
// title sits top-center at title size, and effect lines keep a clear
// center so they do not cross the face by default.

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

function buttonByLabel(scope: ParentNode, label: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
}

function fieldValue(el: HTMLElement, label: string): number {
  const row = [...el.querySelectorAll('.inspector .field-row')]
    .find((r) => r.querySelector('label')?.textContent === label);
  return Number(row?.querySelector('input')?.value);
}

describe('layout-feel defaults', () => {
  it('adds a panel bubble in a corner avoiding the center, ready to type', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const bar = el.querySelector('.context-strip') as HTMLElement;
    await click(buttonByLabel(bar, 'このコマに吹き出しを追加'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    const x = fieldValue(el, 'X位置');
    const y = fieldValue(el, 'Y位置');
    const width = fieldValue(el, '幅');
    // Page is 800x1131 with a 16px gutter: the fresh bubble seats in
    // the reading-order corner (top-right), avoiding the panel center
    // where the face usually is; typing grows it from there.
    const height = fieldValue(el, '高さ');
    expect(x + width / 2).toBeGreaterThan(500);
    expect(y + height / 2).toBeLessThan(300);
    expect(fieldValue(el, '行間')).toBe(1.25);
    // Color-page bubble defaults: 90% white, fine 2px outline.
    const fillOpacity = el.querySelector('input[aria-label="吹き出しの中の不透明度"]') as HTMLInputElement | null;
    expect(Number(fillOpacity?.value)).toBeGreaterThanOrEqual(0.85);
    expect(Number(fillOpacity?.value)).toBeLessThanOrEqual(0.95);
    const strokeWidth = el.querySelector('select[aria-label="吹き出しの枠線の太さ"]') as HTMLSelectElement | null;
    expect(strokeWidth?.value).toBe('2');
  });

  it('shows dialogue amount and a panel allocation proposal', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const allocation = el.querySelector('.dialogue-allocation') as HTMLElement;
    expect(allocation.textContent).toContain('セリフ量とコマ配分');
    expect(allocation.textContent).toContain('セリフ 0字');
    expect(allocation.textContent).toContain('100% → 100%');
    expect(buttonByLabel(allocation, '吹き出しを角へ寄せ直す')?.disabled).toBe(true);

    const bar = el.querySelector('.context-strip') as HTMLElement;
    await click(buttonByLabel(bar, 'このコマに吹き出しを追加'));
    const meter = el.querySelector('.dialogue-meter') as HTMLElement;
    expect(meter.textContent).toContain('セリフ 0字');
    expect(meter.textContent).toContain('文字量に合わせて吹き出しが育ちます');
  });

  it('re-seats a centered bubble into the panel corner from the panel pane', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const bar = el.querySelector('.context-strip') as HTMLElement;
    await click(buttonByLabel(bar, 'このコマに吹き出しを追加'));
    const width = fieldValue(el, '幅');
    // Move it to the middle by hand, then ask the panel to re-seat it.
    const setField = async (label: string, value: string) => {
      const row = [...el.querySelectorAll('.inspector .field-row')]
        .find((r) => r.querySelector('label')?.textContent === label);
      const input = row?.querySelector('input') as HTMLInputElement;
      await act(async () => {
        input.focus();
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
        input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        input.blur();
      });
    };
    await setField('X位置', '300');
    await setField('Y位置', '400');
    expect(fieldValue(el, 'X位置')).toBe(300);

    await click(el.querySelector('.layer-group-head'));
    await click(buttonByLabel(el, '吹き出しを角へ寄せ直す'));
    const row = [...el.querySelectorAll('.layer-row')]
      .find((r) => r.textContent?.includes('文字を入力'));
    await click(row);
    expect(fieldValue(el, 'X位置') + width).toBe(792);
    expect(fieldValue(el, 'Y位置')).toBe(8);
  });

  it('creates the title top-center at title size, ready to type', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ テキスト'));
    await click(buttonByLabel(el, 'タイトル'));
    const editor = el.querySelector('textarea.bubble-inline-edit') as HTMLTextAreaElement | null;
    expect(editor?.value).toBe('タイトル');
    expect(document.activeElement).toBe(editor);
    const x = fieldValue(el, 'X位置');
    const width = fieldValue(el, '幅');
    expect(x + width / 2).toBe(400);
    expect(fieldValue(el, 'Y位置')).toBeLessThan(1131 * 0.13);
  });

  it('adds concentration lines with a clear center by default', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const bar = el.querySelector('.context-strip') as HTMLElement;
    await click(buttonByLabel(bar, 'このコマに集中線を追加'));
    const inner = el.querySelector('input[aria-label="中心の空き"]') as HTMLInputElement | null;
    expect(Number(inner?.value)).toBeCloseTo(0.62, 5);
    const opacity = el.querySelector('input[aria-label="効果線の不透明度"]') as HTMLInputElement | null;
    expect(Number(opacity?.value)).toBeCloseTo(0.28, 5);
  });
});
