// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { clearAutosave, clearAutosaveHistory, loadAutosave, saveAutosave } from './core/autosave';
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
let replies: unknown[] = [];

beforeEach(async () => {
  await clearAutosave();
  await clearAutosave('external');
  await clearAutosaveHistory();
  replies = [];
});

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
  await act(async () => { root?.render(<App />); });
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  return container;
}

async function send(data: unknown, origin: string = window.location.origin) {
  const event = new window.MessageEvent('message', { data, origin });
  Object.defineProperty(event, 'source', {
    value: { postMessage: (payload: unknown) => { replies.push(payload); } },
  });
  await act(async () => { window.dispatchEvent(event); });
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
}

const rect = (id: string) => ({
  id,
  points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }],
  strokeWidth: 5,
});

const externalProject = {
  version: 3,
  pages: [{
    id: 'ext-page',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [rect('ext-panel')],
    images: [],
    bubbles: [],
  }],
  assets: [],
};

describe('external postMessage interface', () => {
  it('answers ping and getProject, ignores foreign messages', async () => {
    await renderApp();
    await send({ type: 'unrelated', id: 'x', method: 'ping' });
    expect(replies).toHaveLength(0);
    await send({ type: 'mpe:request', id: 'p1', method: 'ping' });
    expect(replies[0]).toMatchObject({ type: 'mpe:response', id: 'p1', ok: true, result: { version: 1 } });
    await send({ type: 'mpe:request', id: 'g1', method: 'getProject' });
    const get = replies[1] as { ok: boolean; result: { project: Project } };
    expect(get.ok).toBe(true);
    expect(get.result.project.version).toBe(3);
    expect(get.result.project.pages.length).toBeGreaterThan(0);
  });

  it('loadProject lands in the external slot without overwriting main autosave', async () => {
    const mainProject = {
      version: 3,
      pages: [{ id: 'main-page', page: { width: 800, height: 1131, background: '#ffffff' }, panels: [rect('main-panel')], images: [], bubbles: [] }],
      assets: [],
    } as unknown as Project;
    await saveAutosave(mainProject);
    await renderApp();
    await send({ type: 'mpe:request', id: 'l1', method: 'loadProject', params: { project: externalProject } });
    expect(replies[0]).toMatchObject({ ok: true, result: { slotId: 'external', pages: 1 } });
    expect((await loadAutosave())?.project.pages[0].id).toBe('main-page');
    expect((await loadAutosave('external'))?.project.pages[0].id).toBe('ext-page');
    await send({ type: 'mpe:request', id: 'g2', method: 'getProject' });
    const get = replies[1] as { result: { project: Project } };
    expect(get.result.project.pages[0].id).toBe('ext-page');
  });

  it('denies cross-origin non-ping calls unless explicitly allowed', async () => {
    await renderApp();
    await send({ type: 'mpe:request', id: 'p2', method: 'ping' }, 'https://host.example');
    expect(replies[0]).toMatchObject({ ok: true });
    await send({ type: 'mpe:request', id: 'g3', method: 'getProject' }, 'https://host.example');
    expect(replies[1]).toMatchObject({ ok: false, error: { code: 'forbidden_origin' } });
    await send({ type: 'mpe:request', id: 'l2', method: 'loadProject', params: { project: externalProject, slotId: 'main' } });
    expect(replies[2]).toMatchObject({ ok: false, error: { code: 'invalid_request' } });
    window.history.pushState(null, '', '/?mpeAllowOrigin=https://host.example');
    try {
      await send({ type: 'mpe:request', id: 'g4', method: 'getProject' }, 'https://host.example');
      expect(replies[3]).toMatchObject({ ok: true });
    } finally {
      window.history.pushState(null, '', '/');
    }
  });

  it('rejects an invalid project with an error envelope', async () => {
    await renderApp();
    await send({ type: 'mpe:request', id: 'bad', method: 'loadProject', params: { project: { version: 99 } } });
    expect(replies[0]).toMatchObject({ ok: false, error: { code: 'invalid_request' } });
  });
});
