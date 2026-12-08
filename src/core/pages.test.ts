import { describe, expect, it } from 'vitest';
import { createBlankPage, duplicatePage } from './pages';
import { validatePanelTopology } from './topology';
import { normalizeProject } from './project';
import type { PageData } from './types';

let counter = 0;
const createId = () => `id-${++counter}`;

const settings: PageData['page'] = { width: 800, height: 1131, background: 'transparent' };

describe('page helpers', () => {
  it('creates a blank page whose topology covers the page', () => {
    counter = 0;
    const page = createBlankPage(settings, createId);
    expect(page.panels).toHaveLength(1);
    expect(page.images).toEqual([]);
    expect(page.bubbles).toEqual([]);
    expect(validatePanelTopology(page.topology!)).toEqual([]);
  });

  it('duplicates a page with fresh ids everywhere and a valid topology', () => {
    counter = 0;
    const original = createBlankPage(settings, createId);
    const panelId = original.panels[0].id;
    original.images.push({
      id: 'img-1', assetId: 'asset-1', name: 'a.png', x: 0, y: 0, width: 800, height: 1131,
      rotation: 0, panelId, opacity: 1,
    });
    original.bubbles.push({
      id: 'bub-1', x: 100, y: 100, width: 200, height: 100, tailX: 200, tailY: 250,
      text: 'hi', fontSize: 24, vertical: false, kind: 'oval', extraTails: [{ x: 50, y: 50 }],
    });
    const copy = duplicatePage(original, createId);
    expect(copy.id).not.toBe(original.id);
    expect(copy.panels[0].id).not.toBe(panelId);
    expect(copy.images[0].id).not.toBe('img-1');
    expect(copy.images[0].panelId).toBe(copy.panels[0].id);
    expect(copy.images[0].assetId).toBe('asset-1');
    expect(copy.bubbles[0].id).not.toBe('bub-1');
    expect(copy.bubbles[0].extraTails).toEqual([{ x: 50, y: 50 }]);
    expect(validatePanelTopology(copy.topology!)).toEqual([]);
    expect(copy.topology!.faces[0].panelId).toBe(copy.panels[0].id);
    // The pair must survive strict project validation (no id collisions).
    const project = normalizeProject({
      version: 3,
      pages: [original, copy],
      assets: [{ id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 800, height: 1131 }],
    });
    expect(project.pages).toHaveLength(2);
  });
});

describe('multi-page normalization', () => {
  const page = { width: 800, height: 1131, background: 'transparent' };
  const panel = { id: 'p1', points: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 1131 }, { x: 0, y: 1131 }], strokeWidth: 5 };

  it('migrates a v2 project to a single v3 page', () => {
    const project = normalizeProject({ version: 2, page, panels: [panel], assets: [], images: [], bubbles: [] });
    expect(project.version).toBe(3);
    expect(project.pages).toHaveLength(1);
    expect(project.pages[0].panels[0].id).toBe('p1');
  });

  it('rejects duplicate ids across pages with the page number', () => {
    const mk = (id: string) => ({ id, page, panels: [panel], images: [], bubbles: [] });
    expect(() => normalizeProject({ version: 3, pages: [mk('page-a'), mk('page-b')], assets: [] }))
      .toThrow('ページ2のコマのIDが重複しています');
  });

  it('rejects a v3 project without pages', () => {
    expect(() => normalizeProject({ version: 3, pages: [], assets: [] })).toThrow('ページがありません');
  });

  it('repairs a dangling panel reference on the second page only', () => {
    const image = { id: 'img-2', assetId: 'asset-1', name: 'a.png', x: 0, y: 0, width: 100, height: 100, rotation: 0, panelId: 'missing', opacity: 1 };
    const project = normalizeProject({
      version: 3,
      pages: [
        { id: 'page-a', page, panels: [panel], images: [], bubbles: [] },
        { id: 'page-b', page, panels: [{ ...panel, id: 'p2' }], images: [image], bubbles: [] },
      ],
      assets: [{ id: 'asset-1', src: 'data:image/png;base64,x', name: 'a.png', width: 100, height: 100 }],
    });
    expect(project.pages[1].images[0].panelId).toBeNull();
  });
});
