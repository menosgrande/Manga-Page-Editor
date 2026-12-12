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

async function renderApp(): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App startBlank />);
  });
  await act(async () => {});
  await act(async () => {});
  return container;
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function seedAutosave(record: unknown) {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('manga-page-editor', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('documents');
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('documents', 'readwrite');
      tx.objectStore('documents').put(record, 'latest');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

async function loadFile(el: HTMLElement, content: string) {
  const input = el.querySelector<HTMLInputElement>('input[accept="application/json,.json"]');
  expect(input).toBeTruthy();
  const file = new File([content], 'project.json', { type: 'application/json' });
  Object.defineProperty(input!, 'files', { value: [file], configurable: true });
  await act(async () => {
    input!.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  // FileReader completes asynchronously.
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function notice(el: HTMLElement): string {
  return el.querySelector('.statusbar')?.textContent ?? '';
}

async function createBubble(el: HTMLElement) {
  await click([...el.querySelectorAll('button')].find((b) => b.textContent?.includes('テキスト')));
  const tool = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('丸'));
  await click(tool);
  const svg = el.querySelector('svg.page-svg');
  await act(async () => {
    svg?.dispatchEvent(pointer('pointerdown', 400, 500));
  });
}

describe('save robustness', () => {
  it('offers only discard when the autosave is corrupted', async () => {
    await seedAutosave({ savedAt: 123, project: { version: 2, page: { width: 'bad', height: 100, background: 'white' }, panels: [], images: [], bubbles: [] } });
    const el = await renderApp();
    expect(el.textContent).toContain('自動保存データが破損しているため復元できません');
    const buttons = [...el.querySelectorAll('.recovery-banner button')].map((b) => b.textContent);
    expect(buttons).toEqual(['破棄して新規作成']);
    await click(el.querySelector('.recovery-banner button'));
    for (let i = 0; i < 10 && el.querySelector('.recovery-banner'); i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
    expect(el.querySelector('.recovery-banner')).toBeNull();
  });

  it('keeps current work when the file is not JSON', async () => {
    const el = await renderApp();
    await createBubble(el);
    expect(el.querySelectorAll('svg.page-svg path[fill="#fff"]').length).toBeGreaterThan(0);
    await loadFile(el, 'this is not json');
    expect(notice(el)).toContain('JSONとして読み取れませんでした');
    expect(el.querySelectorAll('svg.page-svg path[fill="#fff"]').length).toBeGreaterThan(0);
  });

  it('keeps current work and names the reason for a structurally broken project', async () => {
    const el = await renderApp();
    await createBubble(el);
    const panel = { id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 };
    await loadFile(el, JSON.stringify({ version: 2, page: { width: 800, height: 1131, background: 'white' }, panels: [panel, panel], assets: [], images: [], bubbles: [] }));
    expect(notice(el)).toContain('読み込めませんでした');
    expect(notice(el)).toContain('重複');
    expect(el.querySelectorAll('svg.page-svg path[fill="#fff"]').length).toBeGreaterThan(0);
  });

  it('loads a repairable project and reports the repair', async () => {
    const el = await renderApp();
    const panel = { id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 };
    const asset = { id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 100, height: 100 };
    const image = { id: 'img-1', assetId: 'asset-1', name: 'a.png', x: 10, y: 10, width: 100, height: 100, rotation: 0, panelId: 'missing-panel', opacity: 1 };
    await loadFile(el, JSON.stringify({ version: 2, page: { width: 800, height: 1131, background: 'white' }, panels: [panel], assets: [asset], images: [image], bubbles: [] }));
    expect(notice(el)).toContain('修復');
    expect(notice(el)).toContain('参照先のない画像配置');
    expect(el.querySelector('svg.page-svg image')).toBeTruthy();
  });
});
