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

async function renderApp(): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<App />);
  });
  await act(async () => {});
  return container;
}

async function click(el: Element | null | undefined) {
  await act(async () => {
    el?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
}

async function clickTool(label: string) {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  await click(button);
}

async function createBubble(el: HTMLElement, x: number, y: number) {
  await clickTool('テキスト');
    await clickTool('丸');
  const svg = el.querySelector('svg.page-svg');
  await act(async () => {
    svg?.dispatchEvent(pointer('pointerdown', x, y));
  });
  await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'v', bubbles: true })); });
  // Placement keeps the text tab open; open layers explicitly.
  await clickTool('レイヤー');
}

function itemRows(el: HTMLElement): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>('.layer-row')].filter((row) => row.querySelector('.layer-btns'));
}

function rowButton(row: HTMLElement | undefined, label: string): HTMLButtonElement | undefined {
  return [...(row?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label || b.getAttribute('aria-label') === label);
}

function bubbleGroups(el: HTMLElement): SVGGElement[] {
  return [...el.querySelectorAll<SVGGElement>('svg.page-svg > g')].filter((g) => g.querySelector('path[fill="#ffffff"]'));
}

describe('layers', () => {
  it('hides and shows a bubble from the layer list', async () => {
    const el = await renderApp();
    await createBubble(el, 400, 500);
    expect(bubbleGroups(el)).toHaveLength(1);
    await click(rowButton(itemRows(el)[0], '非表示'));
    expect(bubbleGroups(el)).toHaveLength(0);
    await click(rowButton(itemRows(el)[0], '表示'));
    expect(bubbleGroups(el)).toHaveLength(1);
  });

  it('moves a bubble behind the panel borders', async () => {
    const el = await renderApp();
    await createBubble(el, 400, 500);
    const borders = el.querySelector('.borders-layer');
    const bubbleGroup = bubbleGroups(el)[0];
    expect(borders).toBeTruthy();
    expect(bubbleGroup.compareDocumentPosition(borders!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    await click(rowButton(itemRows(el)[0], '背面へ'));
    const moved = bubbleGroups(el)[0];
    expect(moved.compareDocumentPosition(borders!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('prevents dragging a locked bubble', async () => {
    const el = await renderApp();
    await createBubble(el, 400, 500);
    await click(rowButton(itemRows(el)[0], 'ロック'));
    const svg = el.querySelector('svg.page-svg');
    const group = bubbleGroups(el)[0];
    await act(async () => {
      group.dispatchEvent(pointer('pointerdown', 400, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 500, 560));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 500, 560));
    });
    const inputs = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
    expect(inputs[0]?.value).toBe('350');
    await click(rowButton(itemRows(el)[0], '解除'));
    await act(async () => {
      bubbleGroups(el)[0].dispatchEvent(pointer('pointerdown', 400, 500));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 500, 560));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 500, 560));
    });
    const inputsAfter = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
    expect(inputsAfter[0]?.value).toBe('450');
  });

  it('moves grouped bubbles together', async () => {
    const el = await renderApp();
    await createBubble(el, 300, 300);
    await createBubble(el, 500, 700);
    const rows = itemRows(el);
    expect(rows).toHaveLength(2);
    // Group the front bubble (first row) with the other one.
    await click(rowButton(rows[0], 'グループ化'));
    await click(rows[1].querySelector('.layer-name'));
    expect(el.textContent).toContain('グループ化しました');
    // Drag the second bubble (at 500,700) by (+60,+40); the first follows.
    const svg = el.querySelector('svg.page-svg');
    const groups = bubbleGroups(el);
    await act(async () => {
      groups[1].dispatchEvent(pointer('pointerdown', 500, 700));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointermove', 560, 740));
    });
    await act(async () => {
      svg?.dispatchEvent(pointer('pointerup', 560, 740));
    });
    // Select the first bubble via its layer row and check its X moved too.
    const firstRow = itemRows(el)[1];
    await click(firstRow?.querySelector('.layer-name'));
    const inputs = [...el.querySelectorAll('.inspector .field-row')].filter(r=>['X位置','Y位置','幅','高さ'].includes(r.querySelector('label')?.textContent??'')).map(r=>r.querySelector('input')) as HTMLInputElement[];
    expect(inputs[0]?.value).toBe('310');
  });
});
