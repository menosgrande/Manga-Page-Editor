// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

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

async function renderApp() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  return container;
}
async function click(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label || b.textContent?.includes(label),
  );
  expect(button, `button ${label}`).toBeTruthy();
  await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
}

describe('placement hint and preset panel', () => {
  it('shows a canvas placement hint after choosing a bubble shape, Esc cancels', async () => {
    const el = await renderApp();
    expect(el.querySelector('.placement-hint')).toBeNull();
    await click(el, 'タブ テキスト');
    await click(el, '丸');
    const hint = el.querySelector('.placement-hint');
    expect(hint?.textContent).toContain('配置する場所をクリックしてください');
    expect(hint?.textContent).toContain('Escでキャンセル');
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.placement-hint')).toBeNull();
    expect(el.querySelector('.statusbar')?.textContent).toContain('配置をキャンセルしました');
    expect(el.querySelector('.statusbar')?.textContent).not.toContain('クリックした位置に');
    const shapeButton = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '丸');
    expect(shapeButton?.className).not.toContain('selected');
  });

  it('keeps the presets panel open after applying a preset', async () => {
    const el = await renderApp();
    await click(el, 'タブ コマ割り');
    await click(el, 'プリセット 上下2分割');
    expect(el.querySelector('.left-panel-head')?.textContent).toContain('コマ割り');
    expect(el.querySelectorAll('.preset-item').length).toBeGreaterThanOrEqual(40);
  });
});
