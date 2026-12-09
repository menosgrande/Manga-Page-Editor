import { describe, expect, it } from 'vitest';
import { alignSprite, backgroundPlacement, coversBounds, snapSprite, spritePlacement } from './image-placement';
import { normalizeProjectWithReport, replaceImageAsset } from './project';
import type { ImageAsset, ImageItem } from './types';

const pageSize = { width: 800, height: 1131 };

describe('background and sprite placement', () => {
  it('background placement covers the whole page', () => {
    const placement = backgroundPlacement(16 / 9, pageSize);
    expect(coversBounds(placement, { left: 0, top: 0, right: 800, bottom: 1131, width: 800, height: 1131 })).toBe(true);
  });

  it('sprite placement is bottom-anchored at stage positions', () => {
    const center = spritePlacement(0.5, pageSize, 'center');
    expect(center.y + center.height).toBe(pageSize.height);
    expect(center.x + center.width / 2).toBe(pageSize.width / 2);
    expect(center.height).toBeCloseTo(pageSize.height * 0.85);
    const left = spritePlacement(0.5, pageSize, 'left');
    expect(left.x + left.width / 2).toBe(pageSize.width * 0.25);
    const right = spritePlacement(0.5, pageSize, 'right');
    expect(right.x + right.width / 2).toBe(pageSize.width * 0.75);
  });

  it('alignSprite keeps size and moves to the stage position', () => {
    const aligned = alignSprite({ x: 10, y: 10, width: 200, height: 400 }, pageSize, 'right');
    expect(aligned).toEqual({ x: 500, y: 731, width: 200, height: 400 });
  });

  it('snapSprite snaps bottom and stage centers within the threshold', () => {
    const near = snapSprite({ x: 305, y: 725, width: 200, height: 400 }, pageSize, 14);
    expect(near.y).toBe(731);
    expect(near.x).toBe(300);
    const far = snapSprite({ x: 250, y: 600, width: 200, height: 400 }, pageSize, 14);
    expect(far).toEqual({ x: 250, y: 600, width: 200, height: 400 });
  });
});

describe('sprite replacement and background persistence', () => {
  const sprite: ImageItem = {
    id: 'sprite', assetId: 'a1', name: 'char.png', x: 300, y: 131, width: 200, height: 1000,
    rotation: 0, panelId: null, opacity: 1,
  };
  const asset = (id: string, width: number, height: number): ImageAsset => ({
    id, src: 'data:image/png;base64,x', name: `${id}.png`, width, height,
  });

  it('keepRect replacement preserves the rectangle for same-aspect sprites', () => {
    const [next] = replaceImageAsset([sprite], 'sprite', asset('a2', 400, 2000), undefined, 'keepRect');
    expect(next.assetId).toBe('a2');
    expect(next.x).toBe(300);
    expect(next.y).toBe(131);
    expect(next.width).toBe(200);
    expect(next.height).toBe(1000);
  });

  it('keepRect fits a different aspect bottom-aligned inside the rectangle', () => {
    const [next] = replaceImageAsset([sprite], 'sprite', asset('a3', 1000, 1000), undefined, 'keepRect');
    expect(next.width).toBe(200);
    expect(next.height).toBe(200);
    expect(next.y + next.height).toBe(1131);
    expect(next.x + next.width / 2).toBe(400);
  });

  it('normalize migrates a valid backgroundAssetId into a locked page-cover image and drops a dangling one', () => {
    const base = {
      version: 3,
      assets: [asset('bg', 800, 600), asset('a1', 200, 1000)],
      pages: [{
        id: 'page-1',
        page: { width: 800, height: 1131, background: 'transparent', backgroundAssetId: 'bg' },
        panels: [{ id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
        images: [{ ...sprite }],
        bubbles: [],
      }],
    };
    const ok = normalizeProjectWithReport(base);
    expect(ok.project.pages[0].page.backgroundAssetId).toBeUndefined();
    const migrated = ok.project.pages[0].images.find((image) => image.assetId === 'bg');
    expect(migrated?.locked).toBe(true);
    expect(migrated?.panelId).toBeNull();
    expect(migrated?.width).toBeGreaterThanOrEqual(800);
    expect(migrated?.height).toBeGreaterThanOrEqual(1131);

    const dangling = structuredClone(base);
    dangling.pages[0].page.backgroundAssetId = 'missing';
    const repaired = normalizeProjectWithReport(dangling);
    expect(repaired.project.pages[0].page.backgroundAssetId).toBeUndefined();
    expect(repaired.repairs.join(' ')).toContain('背景画像');
  });
});
