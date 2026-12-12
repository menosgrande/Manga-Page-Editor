// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Background image + standing sprite: seeded through the autosave
// recovery flow, then sprite alignment is exercised from the inspector.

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
  assets: [
    { id: 'bg-asset', src: PNG_1PX, name: 'bg.png', width: 1600, height: 900 },
    { id: 'sprite-asset', src: PNG_1PX, name: 'char.png', width: 400, height: 1000 },
  ],
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: 'transparent', backgroundAssetId: 'bg-asset' },
    panels: [{ id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
    images: [{
      id: 'sprite-1', assetId: 'sprite-asset', name: 'char.png',
      x: 300, y: 131, width: 200, height: 1000, rotation: 0, panelId: null, opacity: 1,
    }],
    bubbles: [],
  }],
};

function pointer(type: string, clientX: number, clientY: number): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1 };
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
  // Let the autosave load settle, then restore.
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

describe('background and standing sprite', () => {
  it('renders the page background image and aligns the sprite', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    const images = [...(svg?.querySelectorAll('image') ?? [])];
    // Background image covers the page (1600x900 cover over 800x1131).
    const background = images.find((img) => Number(img.getAttribute('width')) > 800);
    expect(background).toBeTruthy();
    expect(Number(background?.getAttribute('height'))).toBeCloseTo(1131, 0);

    // Select the sprite by pressing on its canvas group, then align it left.
    const spriteGroup = [...(svg?.querySelectorAll('g') ?? [])].find((g) =>
      [...g.querySelectorAll('image')].some((img) => Number(img.getAttribute('width')) === 200),
    );
    expect(spriteGroup).toBeTruthy();
    await act(async () => {
      spriteGroup?.dispatchEvent(pointer('pointerdown', 400, 600));
    });
    const alignLeft = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === '左に配置');
    expect(alignLeft).toBeTruthy();
    await act(async () => {
      alignLeft?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });

    const spriteImage = [...(svg?.querySelectorAll('image') ?? [])].find(
      (img) => Number(img.getAttribute('width')) === 200,
    );
    expect(Number(spriteImage?.getAttribute('x'))).toBe(100);
    expect(Number(spriteImage?.getAttribute('y'))).toBe(131);
  });
});
