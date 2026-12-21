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
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
});

let container: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove(); root = null; container = null;
});

async function click(label: string) {
  const btn = [...container!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  expect(btn, label).toBeTruthy();
  await act(async () => { btn?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return btn!;
}

describe('inspection preview', () => {
  it('toggles order/area badges, gray, silent and small inside preview only', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root?.render(<App />); });
    for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); });

    // No inspect bar while editing.
    expect(container.querySelector('.inspect-bar')).toBeFalsy();
    await click('プレビュー');
    expect(container.querySelector('.inspect-bar')).toBeTruthy();
    const svg = () => container!.querySelector('svg.page-svg')!;
    expect(svg().classList.contains('preview')).toBe(true);
    const fullWidth = (svg() as SVGSVGElement).style.width;

    await click('読み順');
    const badges = container.querySelectorAll('.inspect-order-num');
    expect(badges.length).toBeGreaterThan(0);
    expect(badges[0].textContent).toBe('1');
    // Badges are editor-only so PNG/ORA/SVG export strips them.
    expect(container.querySelector('.inspect-only')?.classList.contains('editor-only')).toBe(true);

    await click('面積率');
    const area = container.querySelector('.inspect-area-text');
    expect(area?.textContent).toMatch(/^\d+\.\d%$/);

    await click('グレースケール');
    expect(svg().classList.contains('inspect-gray')).toBe(true);
    await click('無言版');
    expect(svg().classList.contains('inspect-silent')).toBe(true);

    await click('縮小');
    expect(parseFloat((svg() as SVGSVGElement).style.width)).toBeLessThan(parseFloat(fullWidth));
    await click('縮小');
    expect((svg() as SVGSVGElement).style.width).toBe(fullWidth);

    // Leaving preview hides the bar and the badges.
    await click('編集に戻る');
    expect(container.querySelector('.inspect-bar')).toBeFalsy();
    expect(container.querySelector('.inspect-only')).toBeFalsy();
    expect(svg().classList.contains('inspect-gray')).toBe(false);
  });
});
