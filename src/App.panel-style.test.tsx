// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Word-style panel appearance: gutters separate framed panels, and each
// panel can override its fill and frame color/width/visibility.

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
  assets: [],
  pages: [{
    id: 'page-1',
    page: {
      width: 800, height: 1131, background: 'white',
      panelBorder: { color: '#000000', visible: true, width: 3, outerWidth: 5, gutter: 12, fill: 'none' },
    },
    panels: [
      { id: 'left', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
      { id: 'right', points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [],
    bubbles: [],
  }],
};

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

function pointer(type: string, clientX: number, clientY: number): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1 };
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

describe('panel appearance (gutters, fill, frame)', () => {
  it('frames panels with gutters and applies per-panel fill and frame overrides', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');

    // Two framed panels, inset by the gutter (page edge 12, shared edge 6).
    const frames = [...(svg?.querySelectorAll('path.panel-frame') ?? [])];
    expect(frames.length).toBe(2);
    expect(frames[0].getAttribute('d')).toContain('M 12 12');
    expect(frames[0].getAttribute('stroke')).toBe('#000000');
    const panelTab = el.querySelector('button[aria-label="タブ コマ割り"]') as HTMLButtonElement | null;
    await act(async () => { panelTab!.click(); });
    expect(el.querySelector('input[aria-label="コマ間の幅"]')).toBeTruthy();
    // The area outside the frames (the mat) is white, not the panel interior.
    const mat = svg?.querySelector('rect.page-mat');
    expect(mat?.getAttribute('fill')).toBe('#ffffff');
    const matButton = el.querySelector('button[aria-label="コマ間の色"]') as HTMLButtonElement | null;
    expect(matButton).toBeTruthy();
    await act(async () => {
      matButton!.click();
    });
    const blackSwatch = el.querySelector('.split-popover button[aria-label="黒"]') as HTMLButtonElement | null;
    expect(blackSwatch).toBeTruthy();
    await act(async () => {
      blackSwatch!.click();
    });
    expect(svg?.querySelector('rect.page-mat')?.getAttribute('fill')).toBe('#000000');
    expect(svg?.querySelectorAll('path.panel-fill').length).toBe(0);

    // Select the left panel and give it a black fill.
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 200, 500));
    });
    const fillSelect = el.querySelector('select[aria-label="このコマ内の背景色"]') as HTMLSelectElement | null;
    expect(fillSelect).toBeTruthy();
    await act(async () => {
      fillSelect!.value = '#000000';
      fillSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    const fills = [...(svg?.querySelectorAll('path.panel-fill') ?? [])];
    expect(fills.length).toBe(1);
    expect(fills[0].getAttribute('fill')).toBe('#000000');

    // Hide this panel's frame only.
    const visibleSelect = el.querySelector('select[aria-label="このコマの枠線表示"]') as HTMLSelectElement | null;
    await act(async () => {
      visibleSelect!.value = 'hide';
      visibleSelect!.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(svg?.querySelectorAll('path.panel-frame').length).toBe(1);

    // Resetting returns to the page defaults.
    const reset = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('見た目をページ既定に戻す'));
    await act(async () => {
      reset?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(svg?.querySelectorAll('path.panel-frame').length).toBe(2);
    expect(svg?.querySelectorAll('path.panel-fill').length).toBe(0);
  });
});

describe('property pane', () => {
  it('appears only for a selection or page settings, like the Excel format pane', async () => {
    const el = await renderApp();
    const clickTool = async (name: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
      await act(async () => {
        button?.click();
      });
    };
    // Nothing selected: no pane, no context bar; header stays minimal.
    expect(el.querySelector('.property-pane')).toBeNull();
    expect(el.querySelector('.context-bar')).toBeNull();
    expect(el.querySelector('header')?.textContent).not.toContain('コマ間隔');
    // Page dimensions live in the pages tab; no pane without a selection.
    await act(async () => {
      (el.querySelector('button[aria-label="タブ ページ"]') as HTMLButtonElement).click();
    });
    expect(el.querySelector('.property-pane')).toBeNull();
    expect(el.querySelector('.left-panel')?.textContent).toContain('ページ寸法');
    expect(el.querySelector('button[aria-label="コマ間の色"]')).toBeNull();
    // Creating a bubble switches the pane to bubble properties.
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    expect(el.querySelector('.property-pane')?.textContent).toContain('文字');
    expect(el.querySelector('button[aria-label="フォント 源暎アンチック"]')).toBeTruthy();
    // Escape deselects and the pane disappears again.
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(el.querySelector('.property-pane')).toBeNull();
  });

  it('paints the mat color only outside panels, not inside them', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    const mask = svg?.querySelector('mask#mat-mask');
    expect(mask).toBeTruthy();
    expect(mask?.querySelectorAll('path').length).toBeGreaterThan(0);
    const tab = el.querySelector('button[aria-label="タブ コマ割り"]') as HTMLButtonElement | null;
    await act(async () => { tab?.click(); });
    const matButton = el.querySelector('button[aria-label="コマ間の色"]') as HTMLButtonElement | null;
    await act(async () => { matButton?.click(); });
    const blackSwatch = el.querySelector('.split-popover button[aria-label="黒"]') as HTMLButtonElement | null;
    await act(async () => { blackSwatch?.click(); });
    const mat = svg?.querySelector('rect.page-mat');
    expect(mat?.getAttribute('fill')).toBe('#000000');
    expect(mat?.getAttribute('mask')).toBe('url(#mat-mask)');
  });
});
