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
    return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } };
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

describe('divider width sliders', () => {
  it('shows inner/outer sliders and draws the outer frame even with a gutter', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root?.render(<App />); });
    const tab = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('コマ割り'));
    await act(async () => { tab?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });

    const inner = container.querySelector('input[aria-label="仕切り線の太さスライダー"]') as HTMLInputElement;
    const outer = container.querySelector('input[aria-label="外枠の太さスライダー"]') as HTMLInputElement;
    expect(inner).toBeTruthy();
    expect(outer).toBeTruthy();

    // Initial page has a 16px gutter; the outer frame follows outerWidth.
    const frame = container.querySelector('svg.page-svg rect.outer-frame');
    expect(frame).toBeTruthy();
    expect(frame?.getAttribute('stroke-width')).toBe(outer.value);
    expect(Number(frame?.getAttribute('x'))).toBe(16);

    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(outer, '9');
      outer.dispatchEvent(new window.Event('input', { bubbles: true }));
      outer.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(container.querySelector('svg.page-svg rect.outer-frame')?.getAttribute('stroke-width')).toBe('9');
  });
});
