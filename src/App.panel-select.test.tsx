// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Alt+click selects the panel under a cover image, so a fully covered
// panel can be selected (e.g. for merging) without hiding the image.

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

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

const seededProject: Project = {
  version: 3,
  assets: [{ id: 'img-asset', src: PNG_1PX, name: 'photo.png', width: 800, height: 600 }],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: 'transparent' },
    panels: [
      { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [{
      id: 'img-1', assetId: 'img-asset', name: 'photo.png',
      x: -100, y: 0, width: 600, height: 1131, rotation: 0, panelId: 'left', opacity: 1, coverMode: true,
    }],
    bubbles: [],
  }],
};

function pointer(type: string, clientX: number, clientY: number, altKey = false): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1, altKey };
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

async function renderApp() {
  await saveAutosave(seededProject);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App startBlank />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  expect(restore).toBeTruthy();
  await act(async () => {
    restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  return container;
}

describe('panel selection under cover images', () => {
  it('selects the panel on Alt+click and offers merging', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    const imageGroup = [...(svg?.querySelectorAll('g') ?? [])].find((g) =>
      [...g.querySelectorAll('image')].some((img) => Number(img.getAttribute('width')) === 600),
    );
    expect(imageGroup).toBeTruthy();

    // Plain press selects the image, not the panel.
    await act(async () => {
      imageGroup?.dispatchEvent(pointer('pointerdown', 200, 500));
    });
    expect([...el.querySelectorAll('button')].some((b) => b.textContent?.includes('と結合'))).toBe(false);

    // Alt+press selects the covered panel and shows merge actions.
    await act(async () => {
      imageGroup?.dispatchEvent(pointer('pointerdown', 200, 500, true));
    });
    const mergeButtons = [...el.querySelectorAll('.inspector button')].filter((b) => b.textContent?.includes('と結合'));
    expect(mergeButtons.length).toBe(1);
    expect(el.textContent).toContain('コマを選択しました（Alt+クリック）');
  });
});
