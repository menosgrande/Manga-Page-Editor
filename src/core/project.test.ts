import { describe, expect, it } from 'vitest';
import { normalizeProject, replaceImageAsset, splitPanelImagePlacements } from './project';
import { buildPanelTopology } from './topology';

const page = { width: 800, height: 1131, background: 'white' as const };
const panel = { id: 'panel-1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }], strokeWidth: 5 };

describe('project normalization', () => {
  it('migrates a legacy project and deduplicates identical image sources', () => {
    const source = 'data:image/png;base64,abc';
    const result = normalizeProject({
      version: 1, page, panels: [panel], bubbles: [],
      images: [
        { id: 'image-a', src: source, name: 'a.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: null, opacity: 1 },
        { id: 'image-b', src: source, name: 'b.png', x: 10, y: 10, width: 100, height: 100, rotation: 0, panelId: null, opacity: 1 },
      ],
    });
    expect(result.version).toBe(2);
    expect(result.assets).toHaveLength(1);
    expect(result.images[0].assetId).toBe(result.images[1].assetId);
    expect(result.images[0].src).toBeUndefined();
  });

  it('preserves existing v2 assets and placements', () => {
    const asset = { id: 'asset-1', src: 'data:image/png;base64,abc', name: 'a.png', width: 10, height: 20 };
    const image = { id: 'placement-1', assetId: asset.id, name: asset.name, x: 1, y: 2, width: 10, height: 20, rotation: 0, panelId: null, opacity: 1 };
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [image], bubbles: [] });
    expect(result.assets).toEqual([asset]);
    expect(result.images).toEqual([image]);
  });

  it('duplicates placements on both sides of a split while sharing the asset', () => {
    const image = { id: 'placement-1', assetId: 'asset-1', name: 'a.png', x: 5, y: 6, width: 100, height: 80, rotation: 12, panelId: 'panel-old', opacity: 1 };
    const result = splitPanelImagePlacements([image], 'panel-old', 'panel-left', 'panel-right', () => 'placement-2');
    expect(result).toHaveLength(2);
    expect(result[0].panelId).toBe('panel-left');
    expect(result[1].panelId).toBe('panel-right');
    expect(result[0].assetId).toBe('asset-1');
    expect(result[1].assetId).toBe('asset-1');
    expect(result[1].x).toBe(image.x);
    expect(result[1].rotation).toBe(image.rotation);
  });

  it('preserves a validated shared topology in project v2', () => {
    const topology = buildPanelTopology([panel], { width: 800, height: 1131 }).topology;
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [], topology });
    expect(result.topology).toEqual(topology);
  });

  it('rejects a corrupted saved topology', () => {
    const topology = buildPanelTopology([panel], { width: 800, height: 1131 }).topology;
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [], topology: { ...topology, edges: [] } })).toThrow('コマ境界データの整合性がありません');
  });

  it('defaults panel border settings for projects saved before they existed', () => {
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(result.page.panelBorder).toEqual({ color: 'white', visible: true, width: 5, outerWidth: 5 });
  });

  it('preserves saved panel border settings', () => {
    const result = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'black', visible: false } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(result.page.panelBorder).toEqual({ color: 'black', visible: false, width: 5, outerWidth: 5 });
  });

  it('rejects invalid panel border settings', () => {
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'red', visible: true } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: 'yes' } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    const custom = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'black', visible: true, width: 3, outerWidth: 12 } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(custom.page.panelBorder).toEqual({ color: 'black', visible: true, width: 3, outerWidth: 12 });
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: true, width: 0 } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: true, outerWidth: 'thick' } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
  });

  it('preserves flipX and drops non-boolean flipX values', () => {
    const asset = { id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 100, height: 100 };
    const base = { id: 'img-1', assetId: 'asset-1', name: 'a.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: 'panel-1', opacity: 1 };
    const flipped = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...base, flipX: true }], bubbles: [] });
    expect(flipped.images[0].flipX).toBe(true);
    const invalid = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...base, flipX: 'yes' }], bubbles: [] });
    expect(invalid.images[0].flipX).toBeUndefined();
  });

  it('rejects image placements without a source', () => {
    expect(() => normalizeProject({
      version: 2, page, panels: [panel], assets: [], bubbles: [],
      images: [{ id: 'broken', name: 'broken.png', x: 0, y: 0, width: 1, height: 1, rotation: 0, panelId: null, opacity: 1 }],
    })).toThrow('画像データまたは参照先がありません');
  });
});

describe('image asset replacement', () => {
  const bounds = { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 };
  const baseImage = {
    id: 'img-1', assetId: 'asset-old', name: 'old.png',
    x: 0, y: 0, width: 400, height: 300, rotation: 0, panelId: 'panel-1', opacity: 0.8, keepAspectRatio: true, flipX: true,
  };

  it('preserves cover framing, center and zoom ratio for a new aspect', () => {
    // Old: 4:3 image exactly covering 400x300 (zoom ratio 1, center 200,150).
    // New: 1:1 image must cover at 400x400, centered on the same center.
    const [next] = replaceImageAsset([baseImage], 'img-1',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 100, height: 100 }, bounds);
    expect(next.assetId).toBe('asset-new');
    expect(next.name).toBe('new.png');
    expect(next.width).toBe(400);
    expect(next.height).toBe(400);
    expect(next.x + next.width / 2).toBe(200);
    expect(next.y).toBe(-50);
    expect(next.panelId).toBe('panel-1');
    expect(next.opacity).toBe(0.8);
    expect(next.flipX).toBeUndefined();
  });

  it('keeps a zoomed-in cover placement covering the panel after replacement', () => {
    // Old: zoomed 2x into the top-left corner (800x600 at 0,0).
    const zoomed = { ...baseImage, width: 800, height: 600, flipX: undefined };
    const [next] = replaceImageAsset([zoomed], 'img-1',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 200, height: 100 }, bounds);
    // New aspect 2:1 cover base is 600x300; zoom ratio 2 gives 1200x600,
    // centered on (400,300) then pan-clamped inside the panel coverage.
    expect(next.width).toBe(1200);
    expect(next.height).toBe(600);
    expect(next.x).toBeLessThanOrEqual(0);
    expect(next.x + next.width).toBeGreaterThanOrEqual(400);
    expect(next.y).toBeLessThanOrEqual(0);
    expect(next.y + next.height).toBeGreaterThanOrEqual(300);
  });

  it('preserves contain ratio for a placement that does not cover the panel', () => {
    const contained = { ...baseImage, x: 100, y: 75, width: 200, height: 150, flipX: undefined };
    const [next] = replaceImageAsset([contained], 'img-1',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 100, height: 100 }, bounds);
    // Old contain base for 4:3 is 400x300; ratio 0.5. New 1:1 contain base
    // is 300x300, so the replacement is 150x150 around center (200,150).
    expect(next.width).toBe(150);
    expect(next.height).toBe(150);
    expect(next.x + next.width / 2).toBe(200);
    expect(next.y + next.height / 2).toBe(150);
  });

  it('keeps width and center without panel bounds', () => {
    const free = { ...baseImage, panelId: null, x: 50, y: 60, width: 200, height: 100, flipX: undefined };
    const [next] = replaceImageAsset([free], 'img-1',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 100, height: 200 });
    expect(next.width).toBe(200);
    expect(next.height).toBe(400);
    expect(next.x + next.width / 2).toBe(150);
    expect(next.y + next.height / 2).toBe(110);
  });

  it('leaves other placements sharing the old asset untouched', () => {
    const sibling = { ...baseImage, id: 'img-2', panelId: 'panel-2' };
    const result = replaceImageAsset([baseImage, sibling], 'img-1',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 100, height: 100 }, bounds);
    expect(result[1]).toEqual(sibling);
    expect(result[1].assetId).toBe('asset-old');
  });

  it('rejects an asset with invalid dimensions and ignores unknown ids', () => {
    expect(() => replaceImageAsset([baseImage], 'img-1',
      { id: 'bad', src: 'data:,', name: 'bad.png', width: 0, height: 100 }, bounds)).toThrow('画像データが不正です');
    const result = replaceImageAsset([baseImage], 'missing',
      { id: 'asset-new', src: 'data:image/png;base64,new', name: 'new.png', width: 100, height: 100 }, bounds);
    expect(result[0]).toEqual(baseImage);
  });
});
