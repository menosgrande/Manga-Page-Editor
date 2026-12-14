// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, saveAutosave } from './core/autosave';
import type { Project } from './core/types';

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

function strip(el: HTMLElement): HTMLElement {
  const found = el.querySelector('.context-strip');
  expect(found).toBeTruthy();
  return found as HTMLElement;
}

describe('context operation strip', () => {
  it('is docked with guidance when nothing is selected, without value controls', async () => {
    const el = await renderApp();
    const bar = strip(el);
    expect(bar.textContent).toContain('コマ・画像・吹き出しを選ぶと');
    // The deleted context bar stays deleted, and the strip carries no
    // inputs/selects/sliders (those belong to the property pane).
    expect(el.querySelector('.context-bar')).toBeNull();
    expect(bar.querySelector('input, select, textarea')).toBeNull();
    expect(el.querySelector('.mode-banner')).toBeNull();
  });

  it('shows tool guidance with a cancel action while a tool is armed', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'タブ コマ割り'));
    await click(buttonByLabel(el, 'コマ分割'));
    expect(strip(el).textContent).toContain('ドラッグすると、その線で分割します');
    await click(buttonByLabel(strip(el), 'ツールをキャンセル'));
    expect(strip(el).textContent).toContain('コマ・画像・吹き出しを選ぶと');
  });

  it('offers panel actions and places a bubble in the reading-order corner', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const bar = strip(el);
    expect(bar.querySelector('.strip-target')?.textContent).toContain('コマ1');
    await click(buttonByLabel(bar, 'このコマに吹き出しを追加'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    // Selection moved to the new bubble, so the strip follows it.
    expect(strip(el).querySelector('.strip-target')?.textContent).toContain('吹き出し');
  });

  it('edits bubble text inline, adds a tail, duplicates, and respects lock', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '丸'));
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    const bar = strip(el);
    expect(bar.querySelector('.strip-target')?.textContent).toContain('吹き出し');

    await click(buttonByLabel(bar, '文字を編集'));
    const editor = el.querySelector('textarea.bubble-inline-edit');
    expect(editor).toBeTruthy();
    await act(async () => {
      (editor as HTMLTextAreaElement).blur();
    });
    expect(el.querySelector('textarea.bubble-inline-edit')).toBeNull();

    const tailsBefore = el.querySelectorAll('.tail-handle').length;
    await click(buttonByLabel(strip(el), 'トゲを追加'));
    expect(el.querySelectorAll('.tail-handle').length).toBe(tailsBefore + 1);

    await click(buttonByLabel(strip(el), '複製'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(2);

    await click(buttonByLabel(strip(el), 'ロック'));
    expect(buttonByLabel(strip(el), '文字を編集')?.disabled).toBe(true);
    expect(buttonByLabel(strip(el), '削除')?.disabled).toBe(true);
    await click(buttonByLabel(strip(el), 'ロック解除'));
    expect(buttonByLabel(strip(el), '文字を編集')?.disabled).toBe(false);

    await click(buttonByLabel(strip(el), '削除'));
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    expect(strip(el).textContent).toContain('コマ・画像・吹き出しを選ぶと');
  });

  it('offers image actions for a selected image', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
    const project: Project = {
      version: 3,
      assets: [{ id: 'img-asset', src: png, name: 'photo.png', width: 800, height: 600 }],
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: 'transparent' },
        panels: [{ id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
        images: [{
          id: 'img-1', assetId: 'img-asset', name: 'photo.png',
          x: -100, y: 0, width: 600, height: 1131, rotation: 0, panelId: 'panel-1', opacity: 1, coverMode: true,
        }],
        bubbles: [],
      }],
    };
    await saveAutosave(project);
    const el = await renderApp();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const restore = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
    await click(restore);

    const row = [...el.querySelectorAll('.layer-row')].find((r) => r.textContent?.includes('photo.png') || r.textContent?.includes('画像'));
    await click(row);
    const bar = strip(el);
    expect(bar.querySelector('.strip-target')?.textContent).toContain('画像');
    expect(buttonByLabel(bar, 'コマに合わせる')?.disabled).toBe(false);
    expect(buttonByLabel(bar, 'コマ内に収める')?.disabled).toBe(false);

    const flip = buttonByLabel(bar, '左右反転');
    expect(flip?.getAttribute('aria-pressed')).toBe('false');
    await click(flip);
    expect(buttonByLabel(strip(el), '左右反転')?.getAttribute('aria-pressed')).toBe('true');

    await click(buttonByLabel(strip(el), '複製'));
    expect(el.querySelectorAll('[data-layer="image"]')).toHaveLength(2);
  });
});
