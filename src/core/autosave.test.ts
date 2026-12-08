import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { clearAutosave, loadAutosave, saveAutosave } from './autosave';
import type { Project } from './types';

const project: Project = {
  version: 3,
  pages: [{
    id: 'page-1',
    page: { width: 800, height: 1131, background: 'transparent' },
    panels: [],
    images: [],
    bubbles: [],
  }],
  assets: [],
};

afterEach(async () => {
  await clearAutosave();
});

describe('IndexedDB autosave', () => {
  it('stores and restores the latest editable project', async () => {
    const saved = await saveAutosave(project);
    const loaded = await loadAutosave();
    expect(loaded?.project).toEqual(project);
    expect(loaded?.savedAt).toBe(saved.savedAt);
  });

  it('returns null when no recovery record exists', async () => {
    expect(await loadAutosave()).toBeNull();
  });

  it('clears the recovery record', async () => {
    await saveAutosave(project);
    await clearAutosave();
    expect(await loadAutosave()).toBeNull();
  });
});
