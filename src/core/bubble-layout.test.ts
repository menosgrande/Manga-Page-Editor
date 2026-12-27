import { describe, expect, it } from 'vitest';
import {
  anchoredBubblePosition,
  centerBubbleInPanel,
  bubbleFaceZoneCoverage,
  placeBubbleInPanel,
  repositionBubblesInPanel,
  snapBubbleToPanelEdges,
  type PanelBounds,
} from './bubble-layout';
import type { Bubble } from './types';

const bounds: PanelBounds = { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 };

function bubble(partial: Partial<Bubble> = {}): Bubble {
  return {
    id: 'b1', x: 150, y: 100, width: 100, height: 140,
    tailX: 200, tailY: 280, text: '文字を入力', fontSize: 22,
    vertical: true, kind: 'oval', panelId: 'panel-1',
    ...partial,
  };
}

describe('placeBubbleInPanel', () => {
  it('puts the first bubble in the top-right reading-order corner', () => {
    const placed = placeBubbleInPanel(bubble(), bounds, []);
    expect(placed.x + placed.width).toBe(bounds.right + 8);
    expect(placed.y).toBe(bounds.top - 8);
    // Tail points diagonally inward (down-left), short of the center.
    expect(placed.tailX).toBeLessThan(placed.x + placed.width / 2);
    expect(placed.tailY).toBeGreaterThan(placed.y + placed.height / 2);
    expect(placed.tailY).toBeLessThan(bounds.bottom);
  });

  it('puts the second bubble in the diagonal opposite corner', () => {
    const first = placeBubbleInPanel(bubble(), bounds, []);
    const second = placeBubbleInPanel(bubble({ id: 'b2' }), bounds, [first]);
    expect(second.x).toBe(bounds.left - 8);
    expect(second.y + second.height).toBe(bounds.bottom + 8);
    expect(second.tailX).toBeGreaterThan(second.x + second.width / 2);
    expect(second.tailY).toBeLessThan(second.y + second.height / 2);
  });

  it('starts a large bubble from the lower diagonal to leave the face area', () => {
    const placed = placeBubbleInPanel(bubble({ width: 180, height: 220 }), bounds, []);
    expect(placed.x).toBe(bounds.left - 8);
    expect(placed.y + placed.height).toBe(bounds.bottom + 8);
    expect(bubbleFaceZoneCoverage(placed, bounds)).toBeLessThan(
      bubbleFaceZoneCoverage({ x: 228, y: -8, width: 180, height: 220 }, bounds),
    );
  });

  it('avoids corners already occupied by existing bubbles', () => {
    const first = placeBubbleInPanel(bubble(), bounds, []);
    const second = placeBubbleInPanel(bubble({ id: 'b2' }), bounds, [first]);
    const third = placeBubbleInPanel(bubble({ id: 'b3' }), bounds, [first, second]);
    const overlaps = (a: Bubble, b: Bubble) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlaps(third, first)).toBe(false);
    expect(overlaps(third, second)).toBe(false);
  });
});

describe('repositionBubblesInPanel', () => {
  it('re-seats centered bubbles into opposite corners without resizing', () => {
    const first = bubble({ x: 150, y: 70 });
    const second = bubble({ id: 'b2', x: 140, y: 90, text: '返事' });
    const [movedFirst, movedSecond] = repositionBubblesInPanel([first, second], bounds);
    expect(movedFirst.x + movedFirst.width).toBe(bounds.right + 8);
    expect(movedFirst.y).toBe(bounds.top - 8);
    expect(movedSecond.x).toBe(bounds.left - 8);
    expect(movedSecond.y + movedSecond.height).toBe(bounds.bottom + 8);
    expect(movedFirst.width).toBe(first.width);
    expect(movedSecond.height).toBe(second.height);
  });

  it('leaves locked and frameless bubbles where they are', () => {
    const locked = bubble({ locked: true, x: 150, y: 80 });
    const frameless = bubble({ id: 'b2', x: 40, y: 40, fill: 'none', strokeWidth: 0 });
    const [movedLocked, movedFrameless] = repositionBubblesInPanel([locked, frameless], bounds);
    expect(movedLocked).toBe(locked);
    expect(movedFrameless).toBe(frameless);
  });
});

describe('snapBubbleToPanelEdges', () => {
  it('snaps a near-edge bubble flush to the frame and carries the tail', () => {
    const near = bubble({ x: 268, y: 20, tailX: 300, tailY: 270 });
    const snapped = snapBubbleToPanelEdges(near, bounds);
    expect(snapped.x + snapped.width).toBe(bounds.right + 8);
    expect(snapped.y).toBe(bounds.top - 8);
    expect(snapped.tailX - near.tailX).toBe(snapped.x - near.x);
    expect(snapped.tailY - near.tailY).toBe(snapped.y - near.y);
  });

  it('leaves a deliberately centered bubble alone', () => {
    const centered = bubble({ x: 150, y: 80 });
    expect(snapBubbleToPanelEdges(centered, bounds)).toBe(centered);
  });
});

describe('anchoredBubblePosition', () => {
  it('keeps the frame edge and grows inward when text lengthens', () => {
    const anchored = { x: 292, y: 8, width: 100, height: 140 };
    const grown = anchoredBubblePosition(anchored, 150, 190, bounds);
    expect(grown.x + 150).toBe(bounds.right - 8);
    expect(grown.y).toBe(bounds.top + 8);
  });

  it('preserves a chosen frame margin and grows inward', () => {
    const nearRight = { x: 260, y: 36, width: 100, height: 140 };
    const grown = anchoredBubblePosition(nearRight, 150, 190, bounds);
    expect(bounds.right - (grown.x + 150)).toBe(40);
    expect(grown.y).toBe(36);
  });

  it('keeps the center of a free-floating bubble', () => {
    const floating = { x: 150, y: 80, width: 100, height: 140 };
    const grown = anchoredBubblePosition(floating, 150, 190, bounds);
    expect(grown.x + 75).toBe(200);
    expect(grown.y + 95).toBe(150);
  });

  it('clamps growth inside the panel', () => {
    const anchored = { x: 292, y: 8, width: 100, height: 140 };
    const grown = anchoredBubblePosition(anchored, 390, 290, bounds);
    expect(grown.x).toBeGreaterThanOrEqual(bounds.left);
    expect(grown.y).toBeGreaterThanOrEqual(bounds.top);
    expect(grown.x + 390).toBeLessThanOrEqual(bounds.right);
    expect(grown.y + 290).toBeLessThanOrEqual(bounds.bottom);
  });
});

describe('centerBubbleInPanel', () => {
  it('centers a fresh bubble in the panel and carries the tail along', () => {
    const placed = centerBubbleInPanel(bubble(), bounds, 0);
    expect(placed.x + placed.width / 2).toBe(200);
    expect(placed.y + placed.height / 2).toBe(150);
    expect(placed.tailX - placed.x).toBe(200 - 150);
    expect(placed.tailY - placed.y).toBe(280 - 100);
  });
  it('cascades successive bubbles instead of stacking them', () => {
    const first = centerBubbleInPanel(bubble(), bounds, 0);
    const second = centerBubbleInPanel(bubble({ id: 'b2' }), bounds, 1);
    expect(second.x).toBeGreaterThan(first.x);
    expect(second.y).toBeGreaterThan(first.y);
  });
  it('clamps a bubble larger than the panel inside the frame', () => {
    const placed = centerBubbleInPanel(bubble({ width: 500, height: 400 }), bounds, 0);
    expect(placed.x).toBe(bounds.left - 8);
    expect(placed.y).toBe(bounds.top - 8);
  });
});


describe('placeBubbleInPanel focal avoidance', () => {
  it('avoids the panel image focal point instead of the default zone', () => {
    // Focal face in the top-right: first bubble should not sit there.
    const placed = placeBubbleInPanel(bubble(), bounds, [], undefined, { x: 350, y: 60 });
    const overlapsFocal = placed.x < 350 && placed.x + placed.width > 350 && placed.y < 60 && placed.y + placed.height > 60;
    expect(overlapsFocal).toBe(false);
  });
});
