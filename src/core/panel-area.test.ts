import { describe, expect, it } from 'vitest';
import { clampPanelArea, fitPanelsToArea, panelsBounds } from './panel-area';
import type { PageData } from './types';

const page: PageData = {
  id: 'p1',
  page: { width: 800, height: 1131, background: '#ffffff' },
  panels: [
    { id: 'a', strokeWidth: 5, points: [{x:0,y:0},{x:800,y:0},{x:800,y:565},{x:0,y:565}] },
    { id: 'b', strokeWidth: 5, points: [{x:0,y:565},{x:800,y:565},{x:800,y:1131},{x:0,y:1131}] },
  ],
  images: [
    { id: 'i1', name: '', x: 0, y: 0, width: 800, height: 565, rotation: 0, panelId: 'a', opacity: 1 },
    { id: 'title-img', name: '', x: 10, y: 10, width: 100, height: 40, rotation: 0, panelId: null, opacity: 1 },
  ],
  bubbles: [
    { id: 'bub', x: 100, y: 100, width: 150, height: 200, tailX: 200, tailY: 350, text: 'x', fontSize: 22, vertical: true, kind: 'oval', panelId: 'a' },
    { id: 'title', x: 50, y: 20, width: 300, height: 60, tailX: 50, tailY: 20, text: '題', fontSize: 32, vertical: false, kind: 'rect', panelId: null },
  ],
  effects: [{ id: 'e1', kind: 'speed', x: 0, y: 565, width: 800, height: 566, panelId: 'b' }],
};

describe('panel area', () => {
  it('fits panels into an area below a title band', () => {
    const area = { x: 40, y: 140, width: 720, height: 951 };
    const next = fitPanelsToArea(page, area);
    expect(panelsBounds(next.panels)).toEqual(area);
    // panel-bound elements follow
    expect(next.images[0].x).toBeCloseTo(40);
    expect(next.bubbles[0].tailY).toBeCloseTo(140 + 350 * (951 / 1131));
    expect(next.effects[0].width).toBeCloseTo(720);
    // loose title elements stay put
    expect(next.images[1]).toBe(page.images[1]);
    expect(next.bubbles[1]).toBe(page.bubbles[1]);
  });

  it('clamps the area inside the page', () => {
    expect(clampPanelArea({ x: -50, y: 2000, width: 900, height: 100 }, { width: 800, height: 1131 }))
      .toEqual({ x: 0, y: 1031, width: 800, height: 100 });
  });
});
