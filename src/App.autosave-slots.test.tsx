// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, clearAutosaveHistory, listAutosaveHistory, listAutosaveSlots, saveAutosave, saveAutosaveHistory } from './core/autosave';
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
  await clearAutosave();
  await clearAutosave('external');
  await clearAutosave('draft-1');
  await clearAutosaveHistory();
});

const project: Project = {
  version: 3,
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [{ id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
    images: [],
    bubbles: [],
  }],
  assets: [],
};

const click = async (el: Element | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => { el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
};

describe('autosave slot UI', () => {
  it('creates, switches and deletes slots and history entries', async () => {
    await saveAutosave(project);
    await saveAutosave(project, { slotId: 'external', label: '外部投入' });
    await saveAutosaveHistory(project, '手動スナップ');

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root?.render(<App />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const el = container;

    const pagesTab = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'タブ ページ');
    await click(pagesTab);
    expect(el.textContent).toContain('現在の保存先スロット：main');
    expect(el.textContent).toContain('external');

    // Create a new slot and make it the save target.
    const input = el.querySelector('input[aria-label="新しいスロット名"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(input, 'draft-1');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await click([...el.querySelectorAll('button')].find((b) => b.textContent === 'スロットを作って保存先にする'));
    expect(el.textContent).toContain('現在の保存先スロット：draft-1');
    expect((await listAutosaveSlots()).map((s) => s.slotId)).toContain('draft-1');

    // Switch the save target back to main without restoring.
    await click([...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '保存先をスロット main に切り替え'));
    expect(el.textContent).toContain('現在の保存先スロット：main');

    // Delete the external slot (two-step confirm); main stays untouched.
    const deleteExternal = () => [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'スロット external を削除');
    await click(deleteExternal());
    expect(deleteExternal()?.textContent).toBe('本当に削除？');
    await click(deleteExternal());
    const slotIds = (await listAutosaveSlots()).map((s) => s.slotId);
    expect(slotIds).not.toContain('external');
    expect(slotIds).toContain('main');

    // Delete one history entry (two-step confirm).
    const deleteHistory = () => [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '履歴 手動スナップ を削除');
    await click(deleteHistory());
    await click(deleteHistory());
    expect((await listAutosaveHistory()).map((h) => h.label)).not.toContain('手動スナップ');
  });
});
