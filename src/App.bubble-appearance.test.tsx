// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { readFileSync } from 'node:fs';
import { saveAutosave } from './core/autosave';
import type { Project } from './core/types';

// Bubble appearance: style presets (normal / black bubble / narration /
// frameless), fill and stroke settings, text color and decorations, and
// fitting the bubble size to the text.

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
      { id: 'b1', x: 200, y: 200, width: 400, height: 300, tailX: 400, tailY: 560, text: 'あ', fontSize: 28, vertical: false, kind: 'oval', fontFamily: 'Noto Sans JP' },
    ],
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
  return container;
}

function pointer(type: string, clientX: number, clientY: number): Event {
  const event = new window.MouseEvent(type, { bubbles: true }) as MouseEvent & { pointerId: number };
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'clientX', { value: clientX });
  Object.defineProperty(event, 'clientY', { value: clientY });
  return event;
}

function bubblePath(el: HTMLElement): SVGPathElement {
  const found = el.querySelector('svg.page-svg g > path');
  expect(found).toBeTruthy();
  return found as unknown as SVGPathElement;
}

async function selectBubble(el: HTMLElement) {
  await act(async () => {
    bubblePath(el).dispatchEvent(pointer('pointerdown', 400, 350));
    bubblePath(el).dispatchEvent(pointer('pointerup', 400, 350));
  });
}

async function clickButton(el: HTMLElement, label: string) {
  const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  expect(button, label).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

describe('bubble appearance', () => {
  it('applies the black-bubble preset with white text', async () => {
    const el = await renderApp();
    await selectBubble(el);
    await clickButton(el, '黒フキ');
    const path = bubblePath(el);
    expect(path.getAttribute('fill')).toBe('#111111');
    const text = el.querySelector('svg.page-svg text:not(.panel-number)');
    expect(text?.getAttribute('fill')).toBe('#ffffff');
  });

  it('applies the frameless preset with outlined text', async () => {
    const el = await renderApp();
    await selectBubble(el);
    await clickButton(el, '枠なし');
    const path = bubblePath(el);
    expect(path.getAttribute('fill')).toBe('none');
    expect(path.getAttribute('stroke-width')).toBe('0');
    const text = el.querySelector('svg.page-svg text:not(.panel-number)');
    expect(text?.getAttribute('stroke')).toBe('#ffffff');
    expect(text?.getAttribute('paint-order')).toBe('stroke');
  });

  it('fits the bubble size to short text', async () => {
    const el = await renderApp();
    await selectBubble(el);
    await clickButton(el, '文字量に合わせる');
    const widthInput = [...el.querySelectorAll('.field-row')].find((row) => row.querySelector('label')?.textContent === '幅')?.querySelector('input');
    expect(Number(widthInput?.value)).toBeLessThan(400);
    expect(el.textContent).toContain('文字量に合わせて吹き出しの大きさを調整しました');
  });

  it('offers the rounded font in the font select', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const options = [...el.querySelectorAll('option')].map((option) => option.textContent);
    expect(options).toContain('丸ゴシック');
  });
});

describe('narration tail', () => {
  it('hides the tail with the narration preset', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const withTail = bubblePath(el).getAttribute('d')!;
    await clickButton(el, 'ナレーション');
    const withoutTail = bubblePath(el).getAttribute('d')!;
    expect(withoutTail).not.toBe(withTail);
    // The tail tip at y=560 is far below the bubble (200..500); the
    // tailless outline must stay inside the bubble box.
    const ys = [...withoutTail.matchAll(/[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBeLessThanOrEqual(501);
    expect(el.textContent).toContain('トゲを隠す');
  });
});

describe('inspector density', () => {
  it('groups frequent controls in short open sections and folds the rest into 詳細', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const labels = [...el.querySelectorAll('.inspector .property-section > label')].map((node) => node.textContent);
    expect(labels).toEqual(['文字', '形状', 'トゲ', '色']);
    const details = el.querySelector('details.property-section') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('詳細');
    // Rarely touched numbers live in 詳細, not in the open sections.
    expect(details.textContent).toContain('位置・サイズ');
    expect(details.querySelector('input[aria-label="二重フチの太さ"]')).toBeTruthy();
    // Tail toggles belong to トゲ, not to 文字.
    const textSection = [...el.querySelectorAll('.inspector .property-section')][0];
    expect(textSection.textContent).not.toContain('トゲを隠す');
    expect(el.querySelectorAll('.field-grid').length).toBeGreaterThanOrEqual(2);
  });
});

describe('text outline', () => {
  it('renders a double outline as two layered text strokes', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const widthSlider = el.querySelector('input[aria-label="文字のフチの太さ"]') as HTMLInputElement;
    const outerSlider = el.querySelector('input[aria-label="二重フチの太さ"]') as HTMLInputElement;
    expect(widthSlider).toBeTruthy();
    expect(outerSlider).toBeTruthy();
    const setValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    await act(async () => setValue(widthSlider, '4'));
    await act(async () => setValue(outerSlider, '3'));
    const texts = [...el.querySelectorAll('svg.page-svg text:not(.panel-number)')];
    expect(texts.length).toBe(2);
    const outer = texts.find((node) => node.getAttribute('stroke') === '#111111');
    expect(outer).toBeTruthy();
    expect(Number(outer!.getAttribute('stroke-width'))).toBeGreaterThan(4);
    const inner = texts.find((node) => node.getAttribute('stroke') === '#ffffff');
    expect(inner).toBeTruthy();
  });

  it('toggles a same-color double frame around the bubble', async () => {
    const el = await renderApp();
    await selectBubble(el);
    expect(el.querySelector('input[aria-label="吹き出しのフチ色"]')).toBeNull();
    const frameCheckbox = [...el.querySelectorAll('input[type="checkbox"]')].find((node) => node.closest('label')?.textContent?.includes('二重線')) as HTMLInputElement;
    expect(frameCheckbox).toBeTruthy();
    await act(async () => { frameCheckbox.click(); });
    const framePaths = [...el.querySelectorAll('svg.page-svg g > path')].filter((node) => node.getAttribute('stroke') === '#17191d');
    expect(framePaths.length).toBe(2);
    const outer = framePaths.find((node) => node.getAttribute('fill') === 'none');
    expect(outer).toBeTruthy();
  });
});

describe('font lineup', () => {
  it('offers manga fonts and renders antique per glyph', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const select = el.querySelector('select[aria-label="フォント"]') as HTMLSelectElement;
    expect(select).toBeTruthy();
    const labels = [...select.querySelectorAll('option')].map((node) => node.textContent);
    expect(labels).toContain('アンチック（漫画文字）');
    expect(labels).toContain('佑字 肅（筆文字）');
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, '漢あ');
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
      textarea.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await act(async () => {
      select.value = 'antique';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    const texts = [...el.querySelectorAll('svg.page-svg text:not(.panel-number)')];
    const kanji = texts.find((node) => node.textContent === '漢');
    const kana = texts.find((node) => node.textContent === 'あ');
    expect(kanji?.getAttribute('font-family')).toContain('Noto Serif JP');
    expect(kana?.getAttribute('font-family')).toContain('Noto Sans JP');
  });
});

describe('bubble auto-grow', () => {
  it('grows the bubble height when long text is typed', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const heightInput = [...el.querySelectorAll('.inspector .field-row')].find((row) => row.textContent?.includes('高さ'))?.querySelector('input') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(heightInput, '80');
      heightInput.dispatchEvent(new window.Event('input', { bubbles: true }));
      heightInput.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
    });
    const before = 80;
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, 'これは少し長めのセリフです。文字と吹き出しの余白のバランスを見ています。さらに続きます。');
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
      textarea.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    const after = Number(([...el.querySelectorAll('.inspector .field-row')].find((row) => row.textContent?.includes('高さ'))?.querySelector('input') as HTMLInputElement).value);
    expect(after).toBeGreaterThan(before);
    const glyphs = [...el.querySelectorAll('svg.page-svg text:not(.panel-number)')];
    expect(glyphs.length).toBeGreaterThan(10);
  });
});

describe('bubble auto-grow aspect', () => {
  it('widens a horizontal bubble instead of only growing taller', async () => {
    const el = await renderApp();
    await selectBubble(el);
    const textarea = el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, 'これは少し長めのセリフです。文字と吹き出しの余白のバランスを見ています。さらに続きの文章も入れてみます。もっと長くして横に広がるか確かめます。');
      textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
      textarea.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    const width = Number(([...el.querySelectorAll('.inspector .field-row')].find((row) => row.querySelector('label')?.textContent === '幅')?.querySelector('input') as HTMLInputElement).value);
    const height = Number(([...el.querySelectorAll('.inspector .field-row')].find((row) => row.textContent?.includes('高さ'))?.querySelector('input') as HTMLInputElement).value);
    expect(width).toBeGreaterThan(300);
    expect(width).toBeGreaterThan(height);
  });
});

describe('bubble catalog', () => {
  it('places a hex bubble from the catalog at its catalog size', async () => {
    const el = await renderApp();
    const clickAria = async (label: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
      expect(button, label).toBeTruthy();
      await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    };
    await clickAria('タブ テキスト');
    // The catalog is frameless: no card items, shapes carry visible labels.
    expect(el.querySelector('.bubble-catalog')).toBeTruthy();
    expect(el.querySelector('.bubble-catalog .preset-item')).toBeNull();
    await clickAria('六角');
    const svg = el.querySelector('svg.page-svg') as unknown as SVGSVGElement;
    await act(async () => { svg.dispatchEvent(pointer('pointerdown', 400, 500)); });
    // Placed and selected: the property pane shows the catalog size and
    // the hex shape choice selected.
    const width = Number(([...el.querySelectorAll('.inspector .field-row')].find((row) => row.querySelector('label')?.textContent === '幅')?.querySelector('input') as HTMLInputElement).value);
    expect(width).toBe(350);
    const hexChoice = [...el.querySelectorAll('.inspector .bubble-choice')].find((b) => b.textContent?.includes('六角'));
    expect(hexChoice?.className).toContain('selected');
    expect(el.querySelector('input[aria-label="輪郭の揺れ"]')).toBeTruthy();
  });

  it('places text-only without a bubble frame', async () => {
    const el = await renderApp();
    const clickAria = async (label: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
      expect(button, label).toBeTruthy();
      await act(async () => { button?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
    };
    await clickAria('タブ テキスト');
    await clickAria('テキストのみ');
    const svg = el.querySelector('svg.page-svg') as unknown as SVGSVGElement;
    await act(async () => { svg.dispatchEvent(pointer('pointerdown', 400, 800)); });
    const paths = [...el.querySelectorAll('svg.page-svg g > path')];
    const frameless = paths.find((path) => path.getAttribute('fill') === 'none' && path.getAttribute('stroke-width') === '0');
    expect(frameless).toBeTruthy();
  });
});

describe('shout spike controls', () => {
  it('adjusts a shout bubble by spike count, outer and inner radii', async () => {
    const el = await renderApp();
    await selectBubble(el);
    await clickButton(el, '叫び');
    const outer = el.querySelector('input[aria-label="外側（凸）"]') as HTMLInputElement;
    const inner = el.querySelector('input[aria-label="内側（凹）"]') as HTMLInputElement;
    expect(outer).toBeTruthy();
    expect(inner).toBeTruthy();
    expect(el.querySelector('input[aria-label="とげ数"]')).toBeTruthy();
    expect(Number(outer.value)).toBeCloseTo(1);
    expect(Number(inner.value)).toBeCloseTo(0.7);
    const setValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    const before = bubblePath(el).getAttribute('d');
    await act(async () => setValue(outer, '1.3'));
    expect(bubblePath(el).getAttribute('d')).not.toBe(before);
    expect(el.textContent).toContain('130%');
    const grown = bubblePath(el).getAttribute('d');
    await act(async () => setValue(inner, '0.4'));
    expect(bubblePath(el).getAttribute('d')).not.toBe(grown);
    expect(el.textContent).toContain('40%');
  });
});

describe('left panel scrolling', () => {
  it('wraps every tab in the single scrollable panel body', async () => {
    const el = await renderApp();
    const tab = el.querySelector('button[aria-label="タブ テキスト"]') as HTMLButtonElement;
    expect(tab).toBeTruthy();
    await act(async () => tab.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    const body = el.querySelector('.left-panel > .left-panel-body');
    expect(body).toBeTruthy();
    expect(body?.querySelector('.bubble-catalog')).toBeTruthy();
    // The scroll region must be able to shrink inside the flex column
    // (min-height:0) and scroll itself; without either, the catalog is
    // clipped and cannot scroll.
    const css = readFileSync('src/styles.css', 'utf8');
    const rule = css.match(/\.left-panel-body\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('overflow-y:auto');
    expect(rule).toContain('min-height:0');
  });
});
