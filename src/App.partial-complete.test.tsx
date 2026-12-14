// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import App from './App';
import { saveAutosave } from './core/autosave';
import { insetPoints, roundedPointsToPath } from './core/geometry';
import { normalizeProject } from './core/project';
import type { Project } from './core/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  const svgProto = SVGSVGElement.prototype as unknown as Record<string, unknown>;
  svgProto.createSVGPoint = function () { return { x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } }; };
  svgProto.getScreenCTM = function () { return { inverse: () => ({}) }; };
});
let container: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(async () => { if (root) await act(async () => root?.unmount()); container?.remove(); root = null; container = null; });

const project: Project = {
  version: 3, assets: [],
  pages: [1, 2].map((n) => ({
    id: `page-${n}`,
    page: { width: 800, height: 1131, background: '#ffffff', panelBorder: { color: '#000000', visible: true, width: 3, outerWidth: 5, gutter: 12, fill: 'none' } },
    panels: [
      { id: `left-${n}`, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5, fill: n === 1 ? 'tone-dark' : undefined, borderStyle: n === 1 ? 'dashed' as const : undefined },
      { id: `right-${n}`, points: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 400, y: 1131 }], strokeWidth: 5 },
    ],
    images: [],
    bubbles: n === 1 ? [{ id: 'b1', x: 100, y: 100, width: 160, height: 200, tailX: 180, tailY: 320, text: 'ぱらり', fontSize: 32, vertical: false, kind: 'oval' as const, fill: 'none', strokeWidth: 0, tailHidden: true, glyphRotation: 10, glyphRotationJitter: 12 }] : [],
  })),
};

async function renderApp() {
  await saveAutosave(project);
  container = document.createElement('div'); document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root?.render(<App />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  const restore = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('復元する'));
  await act(async () => { restore?.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); });
  return container;
}

describe('partial implementations completed', () => {
  it('geometry: rounded corners and inset for double frames', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    expect(roundedPointsToPath(pts)).toContain('Q');
    expect(insetPoints(pts, 10)[0].x).toBeGreaterThan(0);
  });
  it('project roundtrip keeps glyph rotation, border style, tone density', () => {
    const out = normalizeProject(JSON.parse(JSON.stringify(project)));
    expect(out.pages[0].bubbles[0].glyphRotation).toBe(10);
    expect(out.pages[0].bubbles[0].glyphRotationJitter).toBe(12);
    expect(out.pages[0].panels[0].borderStyle).toBe('dashed');
    expect(out.pages[0].panels[0].fill).toBe('tone-dark');
  });
  it('renders dashed frame, dark tone, rotated glyphs; layer rows keyboard-focusable; status live region', async () => {
    const el = await renderApp();
    const svg = el.querySelector('svg.page-svg')!;
    const dashed = [...svg.querySelectorAll('path.panel-frame')].find((f) => f.getAttribute('stroke-dasharray'));
    expect(dashed).toBeTruthy();
    expect([...svg.querySelectorAll('path.panel-fill')].some((f) => f.getAttribute('fill') === 'url(#tone-dots-dark)')).toBe(true);
    const rotated = [...svg.querySelectorAll('text')].filter((t) => (t.getAttribute('transform') ?? '').includes('rotate('));
    expect(rotated.length).toBeGreaterThan(0);
    expect(el.querySelector('footer.statusbar')?.getAttribute('aria-live')).toBe('polite');
    const row = el.querySelector('.layer-row[tabindex="0"]');
    expect(row?.getAttribute('aria-label')).toContain('Alt+上下キー');
  });
});
