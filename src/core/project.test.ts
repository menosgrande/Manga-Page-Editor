import { describe, expect, it } from 'vitest';
import { assetsForSave, normalizeProject, normalizeProjectWithReport, replaceImageAsset, splitPanelImagePlacements, unusedAssets } from './project';
import type { ImageAsset, PageData } from './types';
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
    expect(result.version).toBe(3);
    expect(result.pages).toHaveLength(1);
    expect(result.assets).toHaveLength(1);
    expect(result.pages[0].images[0].assetId).toBe(result.pages[0].images[1].assetId);
    expect(result.pages[0].images[0].src).toBeUndefined();
  });

  it('preserves existing v2 assets and placements', () => {
    const asset = { id: 'asset-1', src: 'data:image/png;base64,abc', name: 'a.png', width: 10, height: 20 };
    const image = { id: 'placement-1', assetId: asset.id, name: asset.name, x: 1, y: 2, width: 10, height: 20, rotation: 0, panelId: null, opacity: 1 };
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [image], bubbles: [] });
    expect(result.assets).toEqual([asset]);
    expect(result.pages[0].images).toEqual([image]);
  });

  it('duplicates cover placements on both sides of a split while sharing the asset', () => {
    const image = { id: 'placement-1', assetId: 'asset-1', name: 'a.png', x: 5, y: 6, width: 100, height: 80, rotation: 12, panelId: 'panel-old', opacity: 1, coverMode: true };
    const result = splitPanelImagePlacements([image], 'panel-old', 'panel-left', 'panel-right', () => 'placement-2');
    expect(result).toHaveLength(2);
    expect(result[0].panelId).toBe('panel-left');
    expect(result[1].panelId).toBe('panel-right');
    expect(result[0].assetId).toBe('asset-1');
    expect(result[1].assetId).toBe('asset-1');
    expect(result[1].x).toBe(image.x);
    expect(result[1].rotation).toBe(image.rotation);
  });

  it('keeps foreground cutouts in the left panel when splitting', () => {
    const cutout = { id: 'cutout-1', assetId: 'asset-2', name: 'c.png', x: 5, y: 6, width: 100, height: 80, rotation: 0, panelId: 'panel-old', opacity: 1 };
    const result = splitPanelImagePlacements([cutout], 'panel-old', 'panel-left', 'panel-right', () => 'cutout-2');
    expect(result).toHaveLength(1);
    expect(result[0].panelId).toBe('panel-left');
  });

  it('preserves a validated shared topology in project v2', () => {
    const topology = buildPanelTopology([panel], { width: 800, height: 1131 }).topology;
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [], topology });
    expect(result.pages[0].topology).toEqual(topology);
  });

  it('rejects a corrupted saved topology', () => {
    const topology = buildPanelTopology([panel], { width: 800, height: 1131 }).topology;
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [], topology: { ...topology, edges: [] } })).toThrow('コマ境界データの整合性がありません');
  });

  it('defaults panel border settings for projects saved before they existed', () => {
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(result.pages[0].page.panelBorder).toEqual({ color: '#111111', visible: true, width: 5, outerWidth: 5, gutter: 0, fill: 'none' });
  });

  it('preserves saved panel border settings', () => {
    const result = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'black', visible: false } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(result.pages[0].page.panelBorder).toEqual({ color: '#000000', visible: false, width: 5, outerWidth: 5, gutter: 0, fill: 'none' });
  });

  it('rejects invalid panel border settings', () => {
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'red', visible: true } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: 'yes' } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    const custom = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'black', visible: true, width: 3, outerWidth: 12 } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(custom.pages[0].page.panelBorder).toEqual({ color: '#000000', visible: true, width: 3, outerWidth: 12, gutter: 0, fill: 'none' });
    // Width 0 is valid since the thickness sliders landed (0 = no line).
    const zero = normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: true, width: 0, outerWidth: 0 } }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(zero.pages[0].page.panelBorder).toEqual({ color: '#ffffff', visible: true, width: 0, outerWidth: 0, gutter: 0, fill: 'none' });
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: true, width: -1 } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
    expect(() => normalizeProject({ version: 2, page: { ...page, panelBorder: { color: 'white', visible: true, outerWidth: 'thick' } }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
  });

  it('normalizes the page mat color outside the panels', () => {
    const white = normalizeProject({ version: 2, page: { ...page, background: 'white' }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(white.pages[0].page.background).toBe('#ffffff');
    const custom = normalizeProject({ version: 2, page: { ...page, background: '#123456' }, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(custom.pages[0].page.background).toBe('#123456');
    expect(() => normalizeProject({ version: 2, page: { ...page, background: 'red' }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定が不正です');
  });

  it('normalizes frame colors, gutters, fills, and per-panel styles', () => {
    const styled = normalizeProject({
      version: 2,
      page: { ...page, panelBorder: { color: '#F00', visible: true, gutter: 12, fill: '#808080' } },
      panels: [{ ...panel, fill: '#000', borderColor: 'black', borderWidth: 8, borderVisible: false }],
      assets: [], images: [], bubbles: [],
    });
    expect(styled.pages[0].page.panelBorder).toEqual({ color: '#ff0000', visible: true, width: 5, outerWidth: 5, gutter: 12, fill: '#808080' });
    expect(styled.pages[0].panels[0]).toMatchObject({ fill: '#000000', borderColor: '#000000', borderWidth: 8, borderVisible: false });
    const repaired = normalizeProject({
      version: 2, page,
      panels: [{ ...panel, fill: 'red', borderWidth: 99, borderVisible: 'yes' }],
      assets: [], images: [], bubbles: [],
    });
    expect(repaired.pages[0].panels[0].fill).toBeUndefined();
    expect(repaired.pages[0].panels[0].borderWidth).toBeUndefined();
    expect(repaired.pages[0].panels[0].borderVisible).toBeUndefined();
  });

  it('preserves flipX and drops non-boolean flipX values', () => {
    const asset = { id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 100, height: 100 };
    const base = { id: 'img-1', assetId: 'asset-1', name: 'a.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: 'panel-1', opacity: 1 };
    const flipped = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...base, flipX: true }], bubbles: [] });
    expect(flipped.pages[0].images[0].flipX).toBe(true);
    const invalid = normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...base, flipX: 'yes' }], bubbles: [] });
    expect(invalid.pages[0].images[0].flipX).toBeUndefined();
  });

  it('rejects image placements without a source', () => {
    expect(() => normalizeProject({
      version: 2, page, panels: [panel], assets: [], bubbles: [],
      images: [{ id: 'broken', name: 'broken.png', x: 0, y: 0, width: 1, height: 1, rotation: 0, panelId: null, opacity: 1 }],
    })).toThrow('画像データまたは参照先がありません');
  });
});

describe('strict validation and repairs', () => {
  const bubble = { id: 'bubble-1', x: 10, y: 10, width: 200, height: 100, tailX: 100, tailY: 200, text: 'hi', fontSize: 24, vertical: false, kind: 'oval' };
  const asset = { id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 100, height: 100 };
  const image = { id: 'img-1', assetId: 'asset-1', name: 'a.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: 'panel-1', opacity: 1 };

  it('reports no repairs for a valid project', () => {
    const { repairs } = normalizeProjectWithReport({ version: 2, page, panels: [panel], assets: [asset], images: [image], bubbles: [bubble] });
    expect(repairs).toEqual([]);
  });

  it('rejects duplicate ids within and across collections', () => {
    expect(() => normalizeProject({ version: 2, page, panels: [panel, panel], assets: [], images: [], bubbles: [] })).toThrow('重複');
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [image], bubbles: [{ ...bubble, id: 'img-1' }] })).toThrow('重複');
  });

  it('rejects degenerate panels and non-finite geometry', () => {
    expect(() => normalizeProject({ version: 2, page, panels: [{ id: 'p', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], strokeWidth: 5 }], assets: [], images: [], bubbles: [] })).toThrow('形状');
    expect(() => normalizeProject({ version: 2, page, panels: [{ id: 'p', points: [{ x: 0, y: 0 }, { x: Infinity, y: 1 }, { x: 2, y: 2 }], strokeWidth: 5 }], assets: [], images: [], bubbles: [] })).toThrow('形状');
    expect(() => normalizeProject({ version: 2, page, panels: [], assets: [], images: [], bubbles: [] })).toThrow('コマがありません');
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...image, x: NaN }], bubbles: [] })).toThrow('配置データ');
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [{ ...bubble, width: 0 }] })).toThrow('配置データ');
  });

  it('rejects invalid page sizes and assets', () => {
    expect(() => normalizeProject({ version: 2, page: { ...page, width: 0 }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定');
    expect(() => normalizeProject({ version: 2, page: { ...page, width: 99999 }, panels: [panel], assets: [], images: [], bubbles: [] })).toThrow('ページ設定');
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [{ ...asset, width: 0 }], images: [], bubbles: [] })).toThrow('画像データ');
    expect(() => normalizeProject({ version: 2, page, panels: [panel], assets: [{ ...asset, src: '' }], images: [], bubbles: [] })).toThrow('画像データ');
  });

  it('repairs dangling panel references and reports them', () => {
    const { project, repairs } = normalizeProjectWithReport({ version: 2, page, panels: [panel], assets: [asset], images: [{ ...image, panelId: 'missing-panel' }], bubbles: [] });
    expect(project.pages[0].images[0].panelId).toBeNull();
    expect(repairs.join()).toContain('参照先のない画像配置');
  });

  it('repairs bubble kind, text and font size', () => {
    const { project, repairs } = normalizeProjectWithReport({
      version: 2, page, panels: [panel], assets: [], images: [],
      bubbles: [{ ...bubble, kind: 'star', text: 42, fontSize: 200 }],
    });
    expect(project.pages[0].bubbles[0].kind).toBe('oval');
    expect(project.pages[0].bubbles[0].text).toBe('');
    expect(project.pages[0].bubbles[0].fontSize).toBe(96);
    expect(repairs.length).toBeGreaterThanOrEqual(3);
  });

  it('clamps opacity and drops invalid extra tails', () => {
    const { project } = normalizeProjectWithReport({
      version: 2, page, panels: [panel], assets: [asset],
      images: [{ ...image, opacity: 5 }],
      bubbles: [{ ...bubble, extraTails: [{ x: 1, y: 2 }, { x: 'bad', y: 3 }] }],
    });
    expect(project.pages[0].images[0].opacity).toBe(1);
    expect(project.pages[0].bubbles[0].extraTails).toEqual([{ x: 1, y: 2 }]);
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

describe('library material persistence', () => {
  const placed: ImageAsset = { id: 'placed', src: 'data:,a', name: 'a.png', width: 10, height: 10 };
  const library: ImageAsset = { id: 'library', src: 'data:,b', name: 'b.png', width: 10, height: 10, library: true };
  const dead: ImageAsset = { id: 'dead', src: 'data:,c', name: 'c.png', width: 10, height: 10 };
  const pages: PageData[] = [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: '#ffffff' },
    panels: [{ id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 }],
    images: [{ id: 'img-1', assetId: 'placed', name: 'a.png', x: 0, y: 0, width: 10, height: 10, rotation: 0, panelId: 'p1', opacity: 1 }],
    bubbles: [],
  }];

  it('saves referenced and library assets, drops unregistered dead ones', () => {
    expect(assetsForSave(pages, [placed, library, dead]).map((a) => a.id)).toEqual(['placed', 'library']);
  });

  it('reports unplaced assets as unused in registration order', () => {
    expect(unusedAssets(pages, [placed, library, dead]).map((a) => a.id)).toEqual(['library', 'dead']);
  });

  it('round-trips unplaced library material through normalize', () => {
    const saved = {
      version: 3,
      assets: [placed, library],
      pages: [{ ...pages[0], page: { ...pages[0].page, background: '#ffffff' } }],
    };
    const result = normalizeProject(JSON.parse(JSON.stringify(saved)));
    expect(result.assets.find((a) => a.id === 'library')?.library).toBe(true);
    expect(assetsForSave(result.pages, result.assets).map((a) => a.id)).toEqual(['placed', 'library']);
  });

  it('treats a saved unplaced asset without the flag as library material', () => {
    const saved = {
      version: 3,
      assets: [placed, dead],
      pages: [{ ...pages[0], page: { ...pages[0].page, background: '#ffffff' } }],
    };
    const result = normalizeProject(JSON.parse(JSON.stringify(saved)));
    expect(result.assets.find((a) => a.id === 'dead')?.library).toBe(true);
  });
});

describe('doujin bubble fields round-trip', () => {
  it('keeps wavy stroke style and text arc, clamping the arc', () => {
    const bubble = {
      id: 'bubble-1', x: 100, y: 100, width: 180, height: 220,
      tailX: 190, tailY: 360, text: '｜漢字《かんじ》', fontSize: 22,
      vertical: true, kind: 'oval', strokeStyle: 'wavy', textArc: 2,
    };
    const result = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [bubble] });
    expect(result.pages[0].bubbles[0].strokeStyle).toBe('wavy');
    expect(result.pages[0].bubbles[0].textArc).toBe(1);
    expect(result.pages[0].bubbles[0].text).toBe('｜漢字《かんじ》');
  });
});

describe('effect lines round-trip', () => {
  it('keeps effects and drops unknown panel references', () => {
    const effect = {
      id: 'effect-1', kind: 'concentration', x: 10, y: 20, width: 300, height: 200,
      panelId: 'missing-panel', density: 80, innerRadius: 0.4, seed: 3, color: '#111111',
    };
    const result = normalizeProject({
      version: 3, assets: [],
      pages: [{ id: 'page-1', page, panels: [panel], images: [], bubbles: [], effects: [effect] }],
    });
    expect(result.pages[0].effects).toHaveLength(1);
    expect(result.pages[0].effects?.[0].panelId).toBeNull();
    expect(result.pages[0].effects?.[0].density).toBe(80);
  });

  it('rejects malformed effects', () => {
    expect(() => normalizeProject({
      version: 3, assets: [],
      pages: [{ id: 'page-1', page, panels: [panel], images: [], bubbles: [], effects: [{ id: 'e', kind: 'sparkle', x: 0, y: 0, width: 10, height: 10, panelId: null }] }],
    })).toThrow('効果線');
  });
});

describe('print settings round-trip', () => {
  it('keeps bleed/safe and clamps them', () => {
    const result = normalizeProject({
      version: 3, assets: [],
      pages: [{ id: 'page-1', page: { ...page, print: { bleed: 999, safe: 30 } }, panels: [panel], images: [], bubbles: [] }],
    });
    expect(result.pages[0].page.print).toEqual({ bleed: 200, safe: 30 });
  });
});
