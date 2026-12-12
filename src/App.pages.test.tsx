// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Multi-page management (batch H2): pages are isolated editing surfaces,
// and structural operations (add/duplicate/delete) are undoable.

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
    root?.render(<App startBlank />);
  });
  const pagesTab = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'タブ ページ');
  await act(async () => {
    pagesTab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  return container;
}

async function clickButton(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);
  expect(button, `button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function clickTool(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(label));
  expect(button, `tool button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

const crumb = () => container?.querySelector('.crumb')?.textContent ?? '';
const hasBubbleLayer = () => [...(container?.querySelectorAll('svg.page-svg text') ?? [])].some((t) => t.textContent?.includes('文'));

describe('multi-page management', () => {
  it('adds, switches, duplicates and deletes pages with undo support', async () => {
    const el = await renderApp();
    expect(crumb()).toContain('ページ 01 / 1');

    // Bubble on page 1.
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(hasBubbleLayer()).toBe(true);

    // Add a page: it becomes current and has no bubble.
    await clickTool('ページ');
    await clickButton('ページ追加');
    expect(crumb()).toContain('ページ 02 / 2');
    expect(hasBubbleLayer()).toBe(false);
    expect(el.querySelector('.statusbar')?.textContent).toContain('ページを追加しました');

    // Switch back to page 1: the bubble is there.
    await clickButton('ページ1へ移動');
    expect(crumb()).toContain('ページ 01 / 2');
    expect(hasBubbleLayer()).toBe(true);

    // Duplicate page 1: the copy also has the bubble.
    await clickButton('複製');
    expect(crumb()).toContain('ページ 02 / 3');
    expect(hasBubbleLayer()).toBe(true);

    // Delete the copy (two-step: arm, then confirm), then undo.
    await clickButton('削除');
    expect(crumb()).toContain('/ 3');
    await clickButton('本当に削除？');
    expect(crumb()).toContain('/ 2');
    const undoButton = [...el.querySelectorAll('button')].find((b) => b.getAttribute('title') === '元に戻す');
    await act(async () => {
      undoButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(crumb()).toContain('/ 3');
  });

  it('switches pages with PageDown and PageUp', async () => {
    const el = await renderApp();
    await clickButton('ページ追加');
    await clickButton('ページ1へ移動');
    expect(crumb()).toContain('ページ 01 / 2');
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    });
    expect(crumb()).toContain('ページ 02 / 2');
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    });
    expect(crumb()).toContain('ページ 01 / 2');
    expect(el.querySelectorAll('.page-thumb')).toHaveLength(2);
  });
});
