// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Bubble layer order vs the panel frame (仕切り線の枠): each panel is its
// own layer stack with the frame as one step in it, so a bubble's arrows
// step bubble -> frame -> image inside its own panel. Page-wide stepping
// swapped with other panels' layers first and looked broken.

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
    { id: 'a1', src: 'data:image/png;base64,one', name: 'one.png', width: 800, height: 600 },
    { id: 'a2', src: 'data:image/png;base64,two', name: 'two.png', width: 800, height: 600 },
  ],
  pages: [{
    id: 'page-1',
    page: {
      width: 800, height: 1131, background: '#ffffff',
      panelBorder: { color: '#111111', visible: true, width: 5, outerWidth: 5, gutter: 12, fill: 'none' },
    },
    panels: [
      { id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 565 }, { x: 0, y: 565 }], strokeWidth: 5 },
      { id: 'p2', points: [{ x: 0, y: 565 }, { x: 800, y: 565 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
    ],
    images: [
      { id: 'i1', assetId: 'a1', name: 'one.png', x: 0, y: 0, width: 800, height: 565, rotation: 0, panelId: 'p1', opacity: 1 },
      { id: 'i2', assetId: 'a2', name: 'two.png', x: 0, y: 565, width: 800, height: 566, rotation: 0, panelId: 'p2', opacity: 1 },
    ],
    bubbles: [
      { id: 'b1', x: 500, y: 80, width: 160, height: 200, tailX: 520, tailY: 320, text: 'あ', fontSize: 22, vertical: true, kind: 'oval', panelId: 'p1' },
      { id: 'b2', x: 500, y: 650, width: 160, height: 200, tailX: 520, tailY: 890, text: 'い', fontSize: 22, vertical: true, kind: 'oval', panelId: 'p2' },
    ],
  }],
};

async function renderApp(project: Project = seededProject) {
  await saveAutosave(project);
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

function groupRows(el: HTMLElement, groupIndex: number): string[] {
  const group = el.querySelectorAll('.layer-group')[groupIndex];
  expect(group, `layer group ${groupIndex}`).toBeTruthy();
  return [...group.querySelectorAll('.layer-row .layer-name')].map((node) => node.textContent ?? '');
}

function rowArrow(el: HTMLElement, groupIndex: number, rowText: string, label: string): HTMLButtonElement {
  const group = el.querySelectorAll('.layer-group')[groupIndex];
  const row = [...group.querySelectorAll<HTMLElement>('.layer-row')]
    .find((candidate) => candidate.querySelector('.layer-name')?.textContent?.includes(rowText));
  expect(row, `row ${rowText}`).toBeTruthy();
  const button = [...row!.querySelectorAll('button')]
    .find((candidate) => candidate.getAttribute('aria-label') === label) as HTMLButtonElement;
  expect(button, `arrow ${label}`).toBeTruthy();
  return button;
}

async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

function canvasOrder(el: HTMLElement): string[] {
  // Back-to-front DOM order of the page layers, labelled by content.
  return [...el.querySelectorAll('svg.page-svg > g')]
    .map((g) => {
      if (g.classList.contains('borders-layer')) return 'frame';
      if (g.getAttribute('data-layer') === 'bubble') return `bubble:${g.textContent}`;
      if (g.getAttribute('data-layer') === 'image') {
        return `image:${g.querySelector('image')?.getAttribute('href')}`;
      }
      return 'other';
    })
    .filter((label) => label !== 'other');
}

describe('bubble layer order against the panel frame', () => {
  it('lists the frame inside each panel stack and steps the bubble past it, then past the image', async () => {
    const el = await renderApp();

    // Front-to-back per panel: bubble, frame, image.
    expect(groupRows(el, 0)).toEqual(['「あ」', 'コマ枠', '画像1（コマ1（上））']);
    expect(groupRows(el, 1)).toEqual(['「い」', 'コマ枠', '画像2（コマ2（下））']);
    // Front of its own panel: the up arrow is at its end even though the
    // other panel's bubble sits higher in the page-wide order.
    expect(rowArrow(el, 0, 'あ', '前面へ').disabled).toBe(true);
    expect(rowArrow(el, 0, 'あ', '前面へ').className).toContain('layer-arrow-end');
    expect(rowArrow(el, 0, '画像1', '背面へ').disabled).toBe(true);

    // One press: behind the frame, still in front of the panel image.
    await click(rowArrow(el, 0, 'あ', '背面へ'));
    expect(groupRows(el, 0)).toEqual(['コマ枠', '「あ」', '画像1（コマ1（上））']);
    expect(groupRows(el, 1)).toEqual(['「い」', 'コマ枠', '画像2（コマ2（下））']);
    let order = canvasOrder(el);
    expect(order.indexOf('bubble:あ')).toBeLessThan(order.indexOf('frame'));
    expect(order.indexOf('bubble:あ')).toBeGreaterThan(order.indexOf('image:data:image/png;base64,one'));

    // Second press: behind the panel image, at the back end of the panel.
    await click(rowArrow(el, 0, 'あ', '背面へ'));
    expect(groupRows(el, 0)).toEqual(['コマ枠', '画像1（コマ1（上））', '「あ」']);
    expect(rowArrow(el, 0, 'あ', '背面へ').disabled).toBe(true);
    expect(rowArrow(el, 0, 'あ', '背面へ').className).toContain('layer-arrow-end');
    order = canvasOrder(el);
    expect(order.indexOf('bubble:あ')).toBeLessThan(order.indexOf('image:data:image/png;base64,one'));
    // The other panel's bubble never moved.
    expect(order.indexOf('bubble:い')).toBeGreaterThan(order.indexOf('frame'));

    // And back up one step at a time.
    await click(rowArrow(el, 0, 'あ', '前面へ'));
    expect(groupRows(el, 0)).toEqual(['コマ枠', '「あ」', '画像1（コマ1（上））']);
    await click(rowArrow(el, 0, 'あ', '前面へ'));
    expect(groupRows(el, 0)).toEqual(['「あ」', 'コマ枠', '画像1（コマ1（上））']);
    expect(rowArrow(el, 0, 'あ', '前面へ').disabled).toBe(true);
  });

  it('knocks the frame out where a bubble breaks out of its panel, even behind the frame with a transparent fill', async () => {
    const project: Project = JSON.parse(JSON.stringify(seededProject)) as Project;
    // b1 straddles the shared frame between the panels, sits behind the
    // frame in layer order, and has no fill to hide the line behind.
    Object.assign(project.pages[0].bubbles[0], { y: 480, fill: 'none', strokeWidth: 3, zIndex: 2500 });
    // Frameless text knocks the frame out around its glyphs; a コマで切る bubble keeps it intact.
    project.pages[0].bubbles.push(
      { id: 'b3', x: 80, y: 480, width: 160, height: 200, tailX: 100, tailY: 720, text: 'う', fontSize: 22, vertical: true, kind: 'oval', panelId: 'p1', fill: 'none', strokeWidth: 0 },
      { id: 'b4', x: 280, y: 480, width: 160, height: 200, tailX: 300, tailY: 720, text: 'え', fontSize: 22, vertical: true, kind: 'oval', panelId: 'p1', clipToPanel: true },
    );
    const el = await renderApp(project);

    const borders = el.querySelector('svg.page-svg > g.borders-layer');
    expect(borders?.getAttribute('mask')).toBe('url(#frame-knockout-mask)');
    const mask = el.querySelector('#frame-knockout-mask');
    expect(mask).toBeTruthy();
    const knockedOut = [...mask!.querySelectorAll(':scope > g')];
    // b1 and b2 knock out around their outlines; frameless b3 around its glyphs.
    expect(knockedOut).toHaveLength(3);
    const bubblePaths = [...el.querySelectorAll('svg.page-svg > g[data-layer="bubble"] > path')];
    const outlineOf = (index: number) => bubblePaths[index]?.getAttribute('d');
    const maskPaths = knockedOut.map((g) => g.querySelector('path')?.getAttribute('d')).filter(Boolean);
    expect(maskPaths).toContain(outlineOf(0));
    expect(maskPaths).not.toContain(outlineOf(2));
    expect(maskPaths).not.toContain(outlineOf(3));
    const glyphKnockout = knockedOut.find((g) => g.querySelector('text'));
    expect(glyphKnockout?.querySelector('text')?.textContent).toBe('う');
  });
});
