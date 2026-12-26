// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave } from './core/autosave';

// Placing a bubble (catalog click, frameless text, panel-center or
// context-menu creation) goes straight into inline text input with the
// placeholder selected, so the dialogue can be typed without a second
// click. Undo reverts the typed text first, then the placement.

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

async function placeFromCatalog(el: HTMLElement, x = 400, y = 500) {
  await click(buttonByLabel(el, 'テキスト'));
  await click(buttonByLabel(el, '丸'));
  await act(async () => {
    el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', x, y));
  });
}

function inlineEditor(el: HTMLElement): HTMLTextAreaElement | null {
  return el.querySelector('textarea.bubble-inline-edit');
}

async function typeText(editor: HTMLTextAreaElement, text: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    setter?.call(editor, text);
    editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function undo() {
  await act(async () => {
    document.body.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
  });
}

describe('bubble placement immediate text input', () => {
  it('opens the inline editor focused with the placeholder selected, and typing replaces it', async () => {
    const el = await renderApp();
    await placeFromCatalog(el);

    const editor = inlineEditor(el);
    expect(editor).toBeTruthy();
    expect(document.activeElement).toBe(editor);
    expect(editor?.value).toBe('文字を入力');
    expect(editor?.selectionStart).toBe(0);
    expect(editor?.selectionEnd).toBe('文字を入力'.length);
    expect(el.querySelector('.statusbar')?.textContent).toContain('そのまま文字を入力できます');

    await typeText(editor as HTMLTextAreaElement, 'やあ');
    await act(async () => {
      editor?.blur();
    });
    expect(inlineEditor(el)).toBeNull();
    await click(buttonByLabel(el, 'タブ レイヤー'));
    expect(el.querySelector('.layer-list')?.textContent).toContain('やあ');
    expect(el.querySelector('.layer-list')?.textContent).not.toContain('文字を入力');

    // Undo reverts the typed text first; the bubble itself stays.
    await undo();
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    expect(el.querySelector('.layer-list')?.textContent).toContain('文字を入力');
    // A second undo removes the placement.
    await undo();
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(0);
  });

  it('keeps the placeholder and a single undo step when finished without typing', async () => {
    const el = await renderApp();
    await placeFromCatalog(el);
    const editor = inlineEditor(el);
    expect(editor).toBeTruthy();
    await act(async () => {
      editor?.blur();
    });
    expect(inlineEditor(el)).toBeNull();
    await click(buttonByLabel(el, 'タブ レイヤー'));
    expect(el.querySelector('.layer-list')?.textContent).toContain('文字を入力');
    await undo();
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(0);
  });

  it('Escape ends input and keeps the bubble selected', async () => {
    const el = await renderApp();
    await placeFromCatalog(el);
    const editor = inlineEditor(el);
    await act(async () => {
      editor?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(inlineEditor(el)).toBeNull();
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    expect(el.querySelector('.context-strip .strip-target')?.textContent).toContain('吹き出し');
  });

  it('opens the editor for frameless text placement too', async () => {
    const el = await renderApp();
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, 'テキストのみ'));
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    const editor = inlineEditor(el);
    expect(editor).toBeTruthy();
    expect(document.activeElement).toBe(editor);
    expect(editor?.value).toBe('文字');
    expect(editor?.selectionStart).toBe(0);
    expect(editor?.selectionEnd).toBe(2);
  });

  it('opens the editor when adding a bubble to a panel corner', async () => {
    const el = await renderApp();
    await click(el.querySelector('.layer-group-head'));
    const bar = el.querySelector('.context-strip') as HTMLElement;
    await click(buttonByLabel(bar, 'このコマに吹き出しを追加'));
    const editor = inlineEditor(el);
    expect(editor).toBeTruthy();
    expect(document.activeElement).toBe(editor);
    expect(editor?.selectionEnd).toBe('文字を入力'.length);
  });

  it('placing another bubble while typing keeps the first text and its undo step', async () => {
    const el = await renderApp();
    await placeFromCatalog(el, 300, 400);
    await typeText(inlineEditor(el) as HTMLTextAreaElement, 'ひとつめ');

    // Arm the bubble tool again and place a second bubble elsewhere.
    await placeFromCatalog(el, 520, 700);
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(2);
    await click(buttonByLabel(el, 'タブ レイヤー'));
    expect(el.querySelector('.layer-list')?.textContent).toContain('ひとつめ');
    const editor = inlineEditor(el);
    expect(editor?.value).toBe('文字を入力');
    await act(async () => {
      editor?.blur();
    });

    await undo(); // removes the second bubble
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(1);
    expect(el.querySelector('.layer-list')?.textContent).toContain('ひとつめ');
    await undo(); // reverts the first bubble's text
    expect(el.querySelector('.layer-list')?.textContent).toContain('文字を入力');
    expect(el.querySelector('.layer-list')?.textContent).not.toContain('ひとつめ');
    await undo(); // removes the first bubble
    expect(el.querySelectorAll('[data-layer="bubble"]')).toHaveLength(0);
  });

  it('prevents the placing click from stealing focus back (real-browser blur)', async () => {
    // In a real browser the placement click's default focus change
    // blurs the just-opened inline editor shut (focus ends on BODY),
    // so canvas placement must preventDefault the pointerdown.
    // jsdom does not reproduce the blur; assert the prevention and
    // the focused editor for both canvas routes.
    const el = await renderApp();
    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, '丸'));
    const ev1 = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 400, clientY: 500 });
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(ev1);
    });
    expect(ev1.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(inlineEditor(el));
    await act(async () => {
      inlineEditor(el)?.blur();
    });

    await click(buttonByLabel(el, 'テキスト'));
    await click(buttonByLabel(el, 'テキストのみ'));
    const ev2 = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 300, clientY: 700 });
    await act(async () => {
      el.querySelector('svg.page-svg')?.dispatchEvent(ev2);
    });
    expect(ev2.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(inlineEditor(el));
    expect(inlineEditor(el)?.value).toBe('文字');
  });
});
