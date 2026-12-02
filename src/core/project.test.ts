import { describe, expect, it } from 'vitest';
import { normalizeProject } from './project';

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

  it('rejects image placements without a source', () => {
    expect(() => normalizeProject({
      version: 2, page, panels: [panel], assets: [], bubbles: [],
      images: [{ id: 'broken', name: 'broken.png', x: 0, y: 0, width: 1, height: 1, rotation: 0, panelId: null, opacity: 1 }],
    })).toThrow('画像データまたは参照先がありません');
  });
});
