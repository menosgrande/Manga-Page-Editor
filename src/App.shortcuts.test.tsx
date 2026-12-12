// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () {
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
  };
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = null; container = null;
});

const seededProject: Project = {
  version: 3,
  assets: [],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 5, outerWidth: 5, gutter: 8, fill: 'none' } },
    panels: [
      { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [],
    bubbles: [],
  }],
};

async function renderApp() {
  // Let any autosave timer from a previous test fire before seeding.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await saveAutosave(seededProject);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App startBlank />); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  if (restore) await act(async () => { restore.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

function pointer(type: string, x: number, y: number) {
  return new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
}
function key(keyValue: string, init: KeyboardEventInit = {}) {
  return new window.KeyboardEvent('keydown', { key: keyValue, bubbles: true, ...init });
}
function keyUp(keyValue: string) {
  return new window.KeyboardEvent('keyup', { key: keyValue, bubbles: true });
}
function bubbleCount(el: HTMLElement) {
  return el.querySelectorAll('svg.page-svg g > path[fill="#fff"]').length;
}
function xInputValue(el: HTMLElement) {
  const inputs = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
  return inputs[0]?.value;
}

describe('shortcuts and context menu', () => {
  it('switches tools with keys and creates a bubble with B', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => { window.dispatchEvent(key('b')); });
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 500)); });
    expect(bubbleCount(el)).toBe(1);
    await act(async () => { window.dispatchEvent(key('v')); });
    // No select button on the rail; V returns to the default select tool,
    // so clicking the canvas selects a panel instead of creating a bubble.
    expect(el.querySelector('button[title="選択 (V)"]')).toBeNull();
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 200)); });
    expect(bubbleCount(el)).toBe(1);
  });

  it('duplicates, copies, pastes and nudges with keys', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => { window.dispatchEvent(key('b')); });
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 500)); });
    expect(bubbleCount(el)).toBe(1);
    await act(async () => { window.dispatchEvent(key('d', { ctrlKey: true })); });
    expect(bubbleCount(el)).toBe(2);
    await act(async () => { window.dispatchEvent(key('c', { ctrlKey: true })); });
    await act(async () => { window.dispatchEvent(key('v', { ctrlKey: true })); });
    expect(bubbleCount(el)).toBe(3);
    const before = Number(xInputValue(el));
    await act(async () => { window.dispatchEvent(key('ArrowRight')); });
    await act(async () => { window.dispatchEvent(key('ArrowRight', { shiftKey: true })); });
    await act(async () => { window.dispatchEvent(keyUp('ArrowRight')); });
    expect(Number(xInputValue(el))).toBe(before + 11);
    // Undo removes the whole nudge as one step (selection clears, so reselect).
    await act(async () => { window.dispatchEvent(key('z', { ctrlKey: true })); });
    const group = el.querySelector('svg.page-svg g > path[fill="#fff"]')?.parentElement;
    await act(async () => { group?.dispatchEvent(pointer('pointerdown', 430, 500)); });
    expect(Number(xInputValue(el))).toBeLessThan(before + 11);
  });

  it('opens a context menu on right-click and duplicates from it', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => { window.dispatchEvent(key('b')); });
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 500)); });
    // Bubble is clamped inside its panel; right-click its actual center.
    const pos = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置'].includes(r.querySelector('label')?.textContent??'')).map(r=>Number((r.querySelector('input') as HTMLInputElement).value));
    await act(async () => { svg?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, clientX: pos[0]+46, clientY: pos[1]+46 })); });
    const menu = el.querySelector('.context-menu');
    expect(menu).toBeTruthy();
    const duplicate = [...(menu?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes('複製'));
    expect(duplicate).toBeTruthy();
    await act(async () => { duplicate?.click(); });
    expect(bubbleCount(el)).toBe(2);
    expect(el.querySelector('.context-menu')).toBeNull();
  });

  it('offers panel actions on right-click over a panel', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 200, 500)); });
    await act(async () => { svg?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 500 })); });
    const menu = el.querySelector('.context-menu');
    expect(menu?.textContent).toContain('このコマに画像を追加');
    expect(menu?.textContent).toContain('と結合');
    await act(async () => { window.dispatchEvent(key('Escape')); });
    expect(el.querySelector('.context-menu')).toBeNull();
  });
});
