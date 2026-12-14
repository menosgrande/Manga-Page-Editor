import { describe, expect, it } from 'vitest';
import { snapRectEdges, snapRectMove } from './snap';

const page = { x: 0, y: 0, width: 800, height: 1131 };

describe('snapRectMove', () => {
  it('snaps the left edge to the page edge and reports a guide', () => {
    const result = snapRectMove({ x: 6, y: 300, width: 200, height: 100 }, [page], 10);
    expect(result.x).toBe(0);
    expect(result.y).toBe(300);
    expect(result.guides).toContainEqual({ axis: 'x', position: 0, from: 0, to: 1131 });
  });

  it('snaps the center to the page center', () => {
    const result = snapRectMove({ x: 303, y: 100, width: 200, height: 100 }, [page], 10);
    expect(result.x).toBe(300);
    expect(result.guides.some((g) => g.axis === 'x' && g.position === 400)).toBe(true);
  });

  it('snaps to another element edge and spans the guide across both', () => {
    const other = { x: 100, y: 500, width: 150, height: 80 };
    const result = snapRectMove({ x: 104, y: 200, width: 120, height: 60 }, [other], 10);
    expect(result.x).toBe(100);
    const guide = result.guides.find((g) => g.axis === 'x' && g.position === 100);
    expect(guide).toBeTruthy();
    expect(guide!.from).toBeLessThanOrEqual(200);
    expect(guide!.to).toBeGreaterThanOrEqual(580);
  });

  it('does not snap beyond the threshold', () => {
    const result = snapRectMove({ x: 30, y: 300, width: 200, height: 100 }, [page], 10);
    expect(result).toEqual({ x: 30, y: 300, guides: [] });
  });

  it('snaps both axes at once', () => {
    const result = snapRectMove({ x: 594, y: 1025, width: 200, height: 100 }, [page], 10);
    expect(result.x).toBe(600);
    expect(result.y).toBe(1031);
    expect(result.guides.length).toBeGreaterThanOrEqual(2);
  });

  it('prefers the nearest line when several are in reach', () => {
    const a = { x: 100, y: 0, width: 50, height: 50 };
    const b = { x: 112, y: 0, width: 50, height: 50 };
    const result = snapRectMove({ x: 106, y: 300, width: 40, height: 40 }, [a, b], 10);
    // left edge 106 is 6 from 100 and 6 from 112; center 126 is 1 from
    // a's center 125, so the center snap wins.
    expect(result.x).toBe(105);
  });
});

describe('snapRectEdges', () => {
  it('snaps a resized right edge to a panel edge', () => {
    const panel = { x: 12, y: 12, width: 376, height: 500 };
    const result = snapRectEdges({ right: 384 }, [panel], 10, { x: 100, y: 100, width: 284, height: 120 });
    expect(result.edges.right).toBe(388);
    expect(result.guides).toContainEqual(expect.objectContaining({ axis: 'x', position: 388 }));
  });

  it('leaves edges outside the threshold alone', () => {
    const result = snapRectEdges({ left: 50, top: 60 }, [page], 10, { x: 50, y: 60, width: 100, height: 100 });
    expect(result.edges).toEqual({ left: 50, top: 60 });
    expect(result.guides).toEqual([]);
  });
});

describe('frame targets', () => {
  it('does not snap an element edge to the panel center line', () => {
    const panel = { x: 12, y: 12, width: 776, height: 1107, frame: true };
    // Bubble bottom (571) passes near the panel center (565.5): no snap.
    const result = snapRectMove({ x: 384, y: 448, width: 92, height: 123 }, [panel], 14);
    expect(result.y).toBe(448);
  });

  it('still snaps center to center and edge to edge on frames', () => {
    const panel = { x: 12, y: 12, width: 776, height: 1107, frame: true };
    const centered = snapRectMove({ x: 358, y: 100, width: 92, height: 100 }, [panel], 14);
    expect(centered.x).toBe(354);
    const flush = snapRectMove({ x: 18, y: 100, width: 92, height: 100 }, [panel], 14);
    expect(flush.x).toBe(12);
  });
});
