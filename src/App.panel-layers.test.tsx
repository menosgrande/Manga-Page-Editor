// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Per-panel layers: one panel holds a background and front material, the
// panel selection exposes that panel's layers, and a background-fixed
// image is selected first and adjusted second.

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

const seededProject: Project = {
  version: 3,
  assets: [
    { id: 'bg-asset', src: 'data:image/png;base64,bg', name: 'bg.png', width: 1600, height: 1200 },
    { id: 'fg-asset', src: 'data:image/png;base64,fg', name: 'fg.png', width: 400, height: 1000, hasAlpha: true },
  ],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [
      { id: 'only', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
    ],
    images: [
      { id: 'bg', assetId: 'bg-asset', name: 'bg.png', x: -100, y: 0, width: 1000, height: 1131, rotation: 0, panelId: 'only', opacity: 1, coverMode: true, backgroundFixed: true, zIndex: -1 },
      { id: 'fg', assetId: 'fg-asset', name: 'fg.png', x: 300, y: 300, width: 200, height: 500, rotation: 0, panelId: 'only', opacity: 1 },
    ],
    bubbles: [],
  }],
};

async function renderApp() {
  await saveAutosave(seededProject);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  expect(restore).toBeTruthy();
  await act(async () => {
    restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  const layersTab = container.querySelector('button[aria-label="タブ レイヤー"]');
  await act(async () => { layersTab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

function pointer(type: string, clientX: number, clientY: number, init: MouseEventInit = {}): Event {
  const event = new window.MouseEvent(type, { bubbles: true, ...init }) as MouseEvent & { pointerId: number };
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  return event;
}

function imageElement(el: HTMLElement, href: string): SVGGElement {
  const found = [...el.querySelectorAll('svg.page-svg image')].find((node) => node.getAttribute('href') === href);
  expect(found, `image ${href}`).toBeTruthy();
  return found!.parentElement as unknown as SVGGElement;
}

async function selectPanel(el: HTMLElement) {
  const fg = imageElement(el, 'data:image/png;base64,fg');
  await act(async () => {
    fg.dispatchEvent(pointer('pointerdown', 400, 400, { altKey: true }));
  });
}

describe('per-panel layers', () => {
  it('groups the layer list by panel and shows the panel layers on selection', async () => {
    const el = await renderApp();
    expect(el.textContent).toContain('コマ1（中）（2枚）');

    await selectPanel(el);
    expect(el.textContent).toContain('コマのレイヤー');
    expect(el.textContent).toContain('背景：bg.png');
    expect(el.textContent).toContain('fg.png');
  });

  it('selects a background-fixed image first and only pans on the next drag', async () => {
    const el = await renderApp();
    const bgBefore = imageElement(el, 'data:image/png;base64,bg').querySelector('image')!;
    const xBefore = Number(bgBefore.getAttribute('x'));

    const bg = imageElement(el, 'data:image/png;base64,bg');
    await act(async () => {
      bg.dispatchEvent(pointer('pointerdown', 100, 100));
    });
    await act(async () => {
      bg.dispatchEvent(pointer('pointermove', 140, 100));
      bg.dispatchEvent(pointer('pointerup', 140, 100));
    });
    const xAfterFirst = Number(imageElement(el, 'data:image/png;base64,bg').querySelector('image')!.getAttribute('x'));
    expect(xAfterFirst).toBe(xBefore);
    expect(el.textContent).toContain('背景固定を解除');

    const bgAgain = imageElement(el, 'data:image/png;base64,bg');
    await act(async () => {
      bgAgain.dispatchEvent(pointer('pointerdown', 100, 100));
    });
    await act(async () => {
      bgAgain.dispatchEvent(pointer('pointermove', 140, 100));
      bgAgain.dispatchEvent(pointer('pointerup', 140, 100));
    });
    const xAfterSecond = Number(imageElement(el, 'data:image/png;base64,bg').querySelector('image')!.getAttribute('x'));
    expect(xAfterSecond).not.toBe(xBefore);
  });

  it('fixes a front image as the panel background from the inspector', async () => {
    const el = await renderApp();
    const fg = imageElement(el, 'data:image/png;base64,fg');
    await act(async () => {
      fg.dispatchEvent(pointer('pointerdown', 400, 400));
      fg.dispatchEvent(pointer('pointerup', 400, 400));
    });
    const fix = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('コマ背景として固定'));
    expect(fix).toBeTruthy();
    await act(async () => {
      fix?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(el.textContent).toContain('背景固定を解除');
    const fgImage = imageElement(el, 'data:image/png;base64,fg').querySelector('image')!;
    expect(Number(fgImage.getAttribute('width'))).toBeGreaterThanOrEqual(800);
    expect(Number(fgImage.getAttribute('height'))).toBeGreaterThanOrEqual(1131);
  });
});
