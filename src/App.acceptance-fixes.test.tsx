// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import App from './App';

// Regressions from the 2026-12-11 real-browser acceptance check:
// - White panel frames were nearly invisible on the checkerboard.
// - Undoing a page-size change did not refit the zoom.
// - A bubble could be dragged fully off-page (tail stretched to 681).
// - The line-spacing field showed float artifacts (1.5499999…).
// - Page deletion had no confirmation.
// - "コマの外側の色 / コマ内の塗り" did not say where the color lands.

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
  // fitZoom measures the scroll container; give it a fixed viewport.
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
});

function pointer(type: string, clientX: number, clientY: number): Event {
  const init = { bubbles: true, clientX, clientY, pointerId: 1 };
  return typeof window.PointerEvent === 'function'
    ? new window.PointerEvent(type, init)
    : new window.MouseEvent(type, init);
}

async function renderApp() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App startBlank />);
  });
  return container;
}

async function clickButton(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label || b.textContent?.includes(label),
  );
  expect(button, `button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  return button;
}

describe('acceptance fixes 2026-12-11', () => {
  it('starts with a white divider band and black frame edges', async () => {
    const el = await renderApp();
    const frames = [...el.querySelectorAll('svg.page-svg .panel-frame, svg.page-svg .panel-edge')];
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((node) => node.getAttribute('stroke') === '#111111')).toBe(true);
    const mat = el.querySelector('svg.page-svg rect[fill="#ffffff"]');
    expect(mat).toBeTruthy();
    expect(el.querySelectorAll('svg.page-svg .panel-frame-halo').length).toBe(0);
  });

  it('draws an editor-only halo when the frame is switched to white', async () => {
    const el = await renderApp();
    await clickButton('コマ割り');
    const frameButton = el.querySelector('button[aria-label="枠線の色（全コマ共通）"]') as HTMLButtonElement;
    await act(async () => { frameButton.click(); });
    const white = el.querySelector('.split-popover button[aria-label="白"]') as HTMLButtonElement;
    await act(async () => { white.click(); });
    const box = [...el.querySelectorAll('input[type=checkbox]')].find(i => i.closest('label')?.textContent?.includes('下地')) as HTMLInputElement;
    await act(async () => { box.click(); });
    const halos = el.querySelectorAll('svg.page-svg .panel-frame-halo.editor-only');
    expect(halos.length).toBeGreaterThan(0);
  });

  it('names the outside/inside colors by where they land, with explanations', async () => {
    const el = await renderApp();
    // Property pane stays hidden until something is selected or page
    // settings are opened from the left rail.
    expect(el.querySelector('.property-pane')).toBeNull();
    await clickButton('タブ ページ');
    expect(el.querySelector('.property-pane')).toBeNull();
    expect(el.querySelector('button[aria-label="ページサイズ A4 縦"]')).toBeTruthy();
    await clickButton('タブ コマ割り');
    const mat = el.querySelector('button[aria-label="コマ間の色"]');
    const fill = el.querySelector('button[aria-label="コマ内の背景色（全コマ共通）"]');
    expect(mat).toBeTruthy();
    expect(fill).toBeTruthy();
    await act(async () => {
      (fill as HTMLButtonElement).click();
    });
    const description = el.querySelector('.split-popover .split-description')?.textContent ?? '';
    expect(description).toContain('画像の後ろ');
    expect(description).toContain('透明');
    expect(el.querySelector('.split-popover button[aria-label="なし（透明）"]')).toBeTruthy();
  });

  it('refits zoom when undoing a page-size change', async () => {
    const el = await renderApp();
    const zoomText = () => el.querySelector('[aria-label="ズーム倍率"]')?.textContent ?? '';
    await clickButton('タブ ページ');
    const sizeChip = el.querySelector('button[aria-label="ページサイズ A4 横"]') as HTMLButtonElement;
    await act(async () => { sizeChip.click(); });
    // Landscape fit in a 1000x900 viewport: min(952/1131, 852/800) = 84%.
    expect(zoomText()).toContain('84%');
    const undoButton = [...el.querySelectorAll('button')].find((b) => b.getAttribute('title') === '元に戻す');
    await act(async () => {
      undoButton?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    // Portrait fit again: min(952/800, 852/1131) = 75%, not stuck at 84%.
    expect(zoomText()).toContain('75%');
  });

  it('keeps part of a dragged bubble on the page and shows clean line spacing', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg');
    await clickButton('テキスト');
    await clickButton('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Bubble at x=354,y=438 (92x123 fitted to the placeholder at 22px).
    // Drag it far off the top-left.
    const bubbleGroup = [...(svg?.querySelectorAll('g') ?? [])].find((g) => g.textContent?.includes('文字を入力'));
    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', -5000, -5000));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', -5000, -5000));
    });
    const fields = [...el.querySelectorAll('.inspector .field-row')];
    const fieldValue = (label: string) => {
      const row = fields.find((r) => r.querySelector('label')?.textContent === label);
      return (row?.querySelector('input') as HTMLInputElement | null)?.value;
    };
    // At least 48px of the bubble stays on the page on each axis.
    expect(fieldValue('X位置')).toBe('-44');
    expect(fieldValue('Y位置')).toBe('-75');
    // Line spacing displays as 1.35, never 1.3499999…
    expect(fieldValue('行間')).toBe('1.35');
  });

  it('opens the file picker when clicking a panel with the image tool', async () => {
    const el = await renderApp();
    const input = el.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement;
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    await act(async () => { (el.querySelector('.layer-add') as HTMLButtonElement)?.click(); });
    expect(clickSpy).toHaveBeenCalled();
  });

  it('requires a second click to delete a page', async () => {
    const el = await renderApp();
    await clickButton('タブ ページ');
    await clickButton('ページ追加');
    expect(el.querySelector('.crumb')?.textContent).toContain('/ 2');
    await clickButton('削除');
    // First click only arms confirmation.
    expect(el.querySelector('.crumb')?.textContent).toContain('/ 2');
    await clickButton('本当に削除？');
    expect(el.querySelector('.crumb')?.textContent).toContain('/ 1');
  });
});
