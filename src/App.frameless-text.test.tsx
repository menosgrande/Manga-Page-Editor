// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Frameless vertical dialogue (枠なし縦書き): large vertical text with a
// thick white halo straight on the art, mixed with normal bubbles.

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
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [
      { id: 'only', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 },
    ],
    images: [],
    bubbles: [
      { id: 'framed', x: 80, y: 700, width: 220, height: 280, tailX: 300, tailY: 900, text: '吹き出し', fontSize: 24, vertical: true, kind: 'oval' },
      { id: 'frameless', x: 600, y: 120, width: 68, height: 340, tailX: 634, tailY: 480, text: '文字', fontSize: 32, vertical: true, kind: 'oval', fill: 'none', strokeWidth: 0, tailHidden: true, bold: true, lineSpacing: 1.3, textStrokeColor: '#ffffff', textStrokeWidth: 11 },
    ],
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
  const event = new window.MouseEvent(type, { bubbles: true }) as MouseEvent & { pointerId: number };
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  return event;
}

describe('frameless vertical text', () => {
  it('renders the halo as one pass behind every glyph, unclipped by the invisible outline', async () => {
    const el = await renderApp();
    const groups = [...el.querySelectorAll('svg.page-svg g[data-layer="bubble-text"]')];
    expect(groups).toHaveLength(2);
    const [framed, frameless] = groups;
    expect(framed.getAttribute('clip-path')).toContain('text-clip-');
    expect(frameless.getAttribute('clip-path')).toBeNull();
    const texts = [...frameless.querySelectorAll('text')];
    // Two glyphs: halo pass first (white fill + stroke), then glyph fills.
    expect(texts).toHaveLength(4);
    expect(texts[0].getAttribute('fill')).toBe('#ffffff');
    expect(texts[0].getAttribute('stroke')).toBe('#ffffff');
    expect(texts[0].getAttribute('stroke-width')).toBe('11');
    expect(texts[1].getAttribute('fill')).toBe('#ffffff');
    expect(texts[2].getAttribute('fill')).toBe('#111111');
    expect(texts[2].getAttribute('stroke')).toBeNull();
    expect(texts[3].getAttribute('fill')).toBe('#111111');
    // The panel frame is knocked out around the halo glyphs.
    const maskTexts = [...el.querySelectorAll('mask#frame-knockout-mask text')];
    expect(maskTexts.map((t) => t.textContent)).toEqual(['文', '字']);
  });

  it('places large vertical halo text from the catalog', async () => {
    const el = await renderApp();
    const clickAria = async (label: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
      expect(button, label).toBeTruthy();
      await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    };
    await clickAria('タブ テキスト');
    await clickAria('テキストのみ');
    const svg = el.querySelector('svg.page-svg') as unknown as SVGSVGElement;
    await act(async () => { svg.dispatchEvent(pointer('pointerdown', 400, 560)); });
    const groups = [...el.querySelectorAll('svg.page-svg g[data-layer="bubble-text"]')];
    expect(groups).toHaveLength(3);
    const placed = groups[groups.length - 1];
    const halo = placed.querySelector('text');
    expect(halo?.getAttribute('font-size')).toBe('32');
    expect(halo?.getAttribute('stroke')).toBe('#ffffff');
    expect(halo?.getAttribute('stroke-width')).toBe('11');
    expect(halo?.getAttribute('font-weight')).toBe('700');
    // Vertical: the second glyph sits below the first in the same column.
    const glyphs = [...placed.querySelectorAll('text')].filter((t) => t.getAttribute('fill') === '#111111');
    expect(Number(glyphs[1].getAttribute('y'))).toBeGreaterThan(Number(glyphs[0].getAttribute('y')));
    expect(glyphs[1].getAttribute('x')).toBe(glyphs[0].getAttribute('x'));
  });

  it('grows by columns when long dialogue is typed', async () => {
    const el = await renderApp();
    const framelessPath = [...el.querySelectorAll('svg.page-svg g[data-layer="bubble"] > path')]
      .find((path) => path.getAttribute('fill') === 'none');
    expect(framelessPath).toBeTruthy();
    await act(async () => {
      framelessPath?.dispatchEvent(pointer('pointerdown', 634, 290));
      framelessPath?.dispatchEvent(pointer('pointerup', 634, 290));
    });
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(textarea, 'あいうえおかきくけこ\nさしすせそたちつてと');
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const widthInput = [...el.querySelectorAll('.inspector .field-row')]
      .find((row) => row.querySelector('label')?.textContent === '幅')
      ?.querySelector('input') as HTMLInputElement;
    expect(Number(widthInput.value)).toBeGreaterThan(68);
    const heightInput = [...el.querySelectorAll('.inspector .field-row')]
      .find((row) => row.querySelector('label')?.textContent === '高さ')
      ?.querySelector('input') as HTMLInputElement;
    expect(Number(heightInput.value)).toBeGreaterThanOrEqual(340);
    // Two explicit lines render as exactly two columns: the fitted box
    // includes the layout padding, so no glyph wraps into a third.
    const glyphs = [...el.querySelectorAll('svg.page-svg g[data-layer="bubble-text"] text')]
      .filter((t) => t.getAttribute('fill') === '#111111' && t.getAttribute('font-size') === '32');
    expect(new Set(glyphs.map((t) => t.getAttribute('x'))).size).toBe(2);
  });

  it('grows taller instead of wrapping a long single line, and says so when it must wrap', async () => {
    const el = await renderApp();
    const framelessPath = [...el.querySelectorAll('svg.page-svg g[data-layer="bubble"] > path')]
      .find((path) => path.getAttribute('fill') === 'none');
    await act(async () => {
      framelessPath?.dispatchEvent(pointer('pointerdown', 634, 290));
      framelessPath?.dispatchEvent(pointer('pointerup', 634, 290));
    });
    const textarea = el.querySelector('.inspector textarea') as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
    const type = async (value: string) => {
      await act(async () => {
        setter?.call(textarea, value);
        textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    };
    const columns = () => new Set(
      [...el.querySelectorAll('svg.page-svg g[data-layer="bubble-text"] text')]
        .filter((t) => t.getAttribute('fill') === '#111111' && t.getAttribute('font-size') === '32')
        .map((t) => t.getAttribute('x')),
    ).size;
    // 20 characters, no newline: one tall column, no silent wrap.
    await type('あいうえおかきくけこさしすせそたちつてと');
    expect(columns()).toBe(1);
    // 40 characters outgrow the panel: it wraps, with a notice.
    await type('あ'.repeat(40));
    expect(columns()).toBeGreaterThan(1);
    expect(el.querySelector('.statusbar')?.textContent).toContain('折り返しました');
  });
});
