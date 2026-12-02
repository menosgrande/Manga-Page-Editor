import { describe, expect, it } from 'vitest';
import { resizePageContents } from './page';
import type { Bubble, ImageItem, Panel } from './types';

const from = { width: 800, height: 1131 };
const to = { width: 728, height: 1031 };
const panels: Panel[] = [{
  id: 'page', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5,
}];
const images: ImageItem[] = [{
  id: 'image', assetId: 'asset', name: 'source.png', x: 100, y: 200, width: 300, height: 150, rotation: 0, panelId: 'page', opacity: 1,
}];
const bubbles: Bubble[] = [{
  id: 'bubble', x: 200, y: 300, width: 200, height: 100, tailX: 300, tailY: 450, text: 'test', fontSize: 24, vertical: false, kind: 'oval', tailWidth: 20, tailLength: 60,
}];

describe('page resizing', () => {
  it('keeps panel outer edges aligned to the new page bounds', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    const points = result.panels[0].points;
    expect(Math.min(...points.map((point) => point.x))).toBe(0);
    expect(Math.max(...points.map((point) => point.x))).toBe(to.width);
    expect(Math.min(...points.map((point) => point.y))).toBe(0);
    expect(Math.max(...points.map((point) => point.y))).toBe(to.height);
    expect(result.topology.page).toEqual(to);
  });

  it('preserves image aspect ratio while scaling its placement', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    expect(result.images[0].width / result.images[0].height).toBeCloseTo(2, 6);
  });

  it('scales bubble typography and tail geometry', () => {
    const result = resizePageContents(panels, images, bubbles, from, to);
    expect(result.bubbles[0].fontSize).toBeLessThan(bubbles[0].fontSize);
    expect(result.bubbles[0].tailWidth).toBeLessThan(bubbles[0].tailWidth!);
    expect(result.bubbles[0].tailLength).toBeLessThan(bubbles[0].tailLength!);
  });
});
