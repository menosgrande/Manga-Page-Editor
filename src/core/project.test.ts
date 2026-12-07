import { describe, expect, it } from 'vitest';
import { normalizeProject, splitPanelImagePlacements } from './project';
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
    expect(result.page.panelBorder).toEqual({ color: 'white', visible: true });
  });

  it('preserves saved panel border settings', () => {
    const result = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'black', visible: false } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(result.page.panelBorder).toEqual({ color: 'black', visible: false });
  });

  it('rejects invalid panel border settings', () => {
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'red', visible: true } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: 'yes' } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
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
