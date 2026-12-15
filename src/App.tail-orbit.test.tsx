// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';

// Orbit tail drag: dragging the tip normally only rotates the tail
// around the outline at its short length; dragging past the boundary
// snaps it extended, coming back inside snaps it short again.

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

async function clickTool(label: string) {
  const button = [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(label));
  expect(button, `tool button ${label}`).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

describe('orbit tail drag', () => {
  it('orbits short, snaps extended past the boundary, and snaps back inside', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<App />);
    });
    const el = container;
    const svg = el.querySelector('svg.page-svg');
    await clickTool('テキスト');
    await clickTool('丸');
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    // Catalog 丸: center near (400,500), tail tip near (352,573), short.
    const bubbleGroup = el.querySelector('svg.page-svg g > path[fill="#ffffff"]')?.parentElement;
    expect(bubbleGroup).toBeTruthy();
    const handle = () => el.querySelector('circle.tail-handle');
    const tip = () => ({
      x: Number(handle()?.getAttribute('cx')),
      y: Number(handle()?.getAttribute('cy')),
    });
    const startTip = tip();
    const startDistance = Math.hypot(startTip.x - 400, startTip.y - 500);

    await act(async () => {
      bubbleGroup?.dispatchEvent(pointer('pointerdown', startTip.x, startTip.y));
    });
    // Boundary is shown while dragging.
    expect(el.querySelector('.tail-orbit-boundary')).not.toBeNull();

    // Orbit inside the bubble to the right: direction changes, the
    // tip stays at the short distance from the outline.
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 440, 500));
    });
    const orbited = tip();
    expect(orbited.x).toBeGreaterThan(400);
    expect(Math.abs(orbited.y - 500)).toBeLessThan(20);
    expect(handle()?.classList.contains('tail-handle-extended')).toBe(false);

    // Drag far outside: snaps extended (orange handle + pulse).
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 400, 760));
    });
    const extended = tip();
    expect(Math.hypot(extended.x - 400, extended.y - 500)).toBeGreaterThan(startDistance + 40);
    expect(handle()?.classList.contains('tail-handle-extended')).toBe(true);
    expect(el.querySelector('.tail-snap-pulse')).not.toBeNull();
    expect(el.querySelector('.statusbar')?.textContent).toContain('カチッ');

    // Back inside: snaps short again.
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 400, 520));
    });
    const back = tip();
    expect(Math.hypot(back.x - 400, back.y - 500)).toBeLessThan(startDistance + 25);
    expect(handle()?.classList.contains('tail-handle-extended')).toBe(false);

    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 400, 520));
    });
    expect(el.querySelector('.tail-orbit-boundary')).toBeNull();
  });
});
