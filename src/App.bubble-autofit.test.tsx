// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Bubble size follows the text amount: placement starts at the size the
// placeholder needs (not the big catalog size that covered faces), and
// editing the dialogue grows or shrinks the bubble around its center.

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
}

async function placeBubble(el: HTMLElement, catalogLabel = '丸') {
  await clickButton('タブ テキスト');
  await clickButton(catalogLabel);
  const svg = el.querySelector('svg.page-svg')!;
  await act(async () => {
    svg.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 500, button: 0 }));
  });
  expect(el.querySelectorAll('[data-layer="bubble"]').length).toBe(1);
}

function bubbleSize(el: HTMLElement) {
  const field = (label: string) =>
    Number(
      [...el.querySelectorAll('.inspector .field-row')]
        .find((row) => row.querySelector('label')?.textContent === label)
        ?.querySelector('input')?.value,
    );
  return { x: field('X位置'), y: field('Y位置'), width: field('幅'), height: field('高さ') };
}

async function setDialogue(el: HTMLElement, text: string) {
  const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement;
  expect(textarea).toBeTruthy();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(textarea, text);
    textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

describe('bubble size follows text amount', () => {
  it('places a catalog bubble at placeholder size, not catalog size', async () => {
    const el = await renderApp();
    await placeBubble(el);
    const { width, height } = bubbleSize(el);
    // Catalog 丸 aspect is 190x240; the placeholder needs far less.
    expect(width).toBeLessThan(160);
    expect(height).toBeLessThan(200);
    expect(width * height).toBeLessThan(190 * 240 * 0.65);
  });

  it('shrinks for a short line and grows back for a long one', async () => {
    const el = await renderApp();
    await placeBubble(el);
    const placed = bubbleSize(el);

    await setDialogue(el, 'うん');
    const short = bubbleSize(el);
    expect(short.width * short.height).toBeLessThan(placed.width * placed.height);

    await setDialogue(el, 'あの…昨日のことなんだけど、少し話があるの。聞いてくれる？');
    const long = bubbleSize(el);
    expect(long.width * long.height).toBeGreaterThan(placed.width * placed.height);
    // Center stays put while the size tracks the text.
    expect(Math.abs(long.x + long.width / 2 - 400)).toBeLessThanOrEqual(1);
    expect(Math.abs(long.y + long.height / 2 - 500)).toBeLessThanOrEqual(1);

    await setDialogue(el, 'うん');
    const again = bubbleSize(el);
    expect(again.width).toBe(short.width);
    expect(again.height).toBe(short.height);
  });

  it('keeps a wide shout bubble smaller than its catalog aspect', async () => {
    const el = await renderApp();
    await placeBubble(el, '叫び・大');
    const { width, height } = bubbleSize(el);
    expect(width).toBeLessThan(370);
    expect(height).toBeLessThan(255);
  });
});
