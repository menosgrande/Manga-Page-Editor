// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave } from './core/autosave';

// Context operation strip: docked actions for the current selection.
// It must not resurrect the deleted context bar (value editing duplicated
// with the property pane) or the floating panels — see
// docs/CONTEXT_UI_DESIGN.md.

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
  await clearAutosave();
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



describe('floating mini-bar and preset folding', () => {
  it('shows shape/font/duplicate/delete near a selected bubble', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '丸'));
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 500)); });
    const bar = el.querySelector('.floating-minibar') as HTMLElement;
    expect(bar).toBeTruthy();
    const sizeBefore = Number(bar.querySelector('.minibar-value')?.textContent);
    await click(buttonByLabel(bar, 'ミニバー 文字を大きく'));
    expect(Number(el.querySelector('.floating-minibar .minibar-value')?.textContent)).toBe(sizeBefore + 2);
    const select = el.querySelector('select[aria-label="ミニバー 形状"]') as HTMLSelectElement;
    await act(async () => {
      select.value = 'cloud';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect((el.querySelector('select[aria-label="ミニバー 形状"]') as HTMLSelectElement).value).toBe('cloud');
    await click(buttonByLabel(el.querySelector('.floating-minibar') as HTMLElement, 'ミニバー 複製'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(2);
    await click(buttonByLabel(el.querySelector('.floating-minibar') as HTMLElement, 'ミニバー 削除'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
  });

  it('flips the mini-bar below a bubble near the top edge', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '丸'));
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 70)); });
    const bar = el.querySelector('.floating-minibar') as HTMLElement;
    expect(bar).toBeTruthy();
    // 上端では吹き出しに被らず下側へ出る（topが吹き出し上端より下）
    expect(parseFloat(bar.style.top)).toBeGreaterThan(50);
  });

  it('shows five frequent presets first and folds the rest', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ コマ割り'));
    expect(el.querySelectorAll('.preset-item')).toHaveLength(5);
    expect(buttonByLabel(el, 'プリセット 上下2分割')).toBeTruthy();
    const toggle = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('その他のプリセット'));
    await click(toggle);
    expect(el.querySelectorAll('.preset-item').length).toBeGreaterThanOrEqual(40);
  });

  it('shows dimensions while dragging a boundary', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ コマ割り'));
    await click(buttonByLabel(el, 'プリセット 上下2分割'));
    const svg = el.querySelector('svg.page-svg');
    await act(async () => { svg?.dispatchEvent(pointer('pointerdown', 400, 565)); });
    await act(async () => { svg?.dispatchEvent(pointer('pointermove', 400, 650)); });
    const dim = el.querySelector('.boundary-dim');
    expect(dim?.textContent).toContain('px');
    expect(dim?.textContent).toContain('%');
    await act(async () => { svg?.dispatchEvent(pointer('pointerup', 400, 650)); });
    expect(el.querySelector('.boundary-dim')).toBeNull();
  });
});
