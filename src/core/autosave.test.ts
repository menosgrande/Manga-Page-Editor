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

import {
  clearAutosaveHistory,
  deleteAutosaveHistoryEntry,
  listAutosaveHistory,
  listAutosaveSlots,
  saveAutosaveHistory,
} from './autosave';

describe('autosave slots and history', () => {
  afterEach(async () => {
    await clearAutosave('external');
    await clearAutosaveHistory();
  });

  it('keeps slots independent so an external load cannot overwrite main', async () => {
    const other: Project = { ...project, pages: [{ ...project.pages[0], id: 'page-ext' }] };
    await saveAutosave(project);
    await saveAutosave(other, { slotId: 'external' });
    expect((await loadAutosave())?.project.pages[0].id).toBe('page-1');
    expect((await loadAutosave('external'))?.project.pages[0].id).toBe('page-ext');
    const slots = await listAutosaveSlots();
    expect(slots.map((s) => s.slotId).sort()).toEqual(['external', 'main']);
  });

  it('appends history at most once per interval and prunes to the limit', async () => {
    await saveAutosave(project, { now: 1_000_000 });
    await saveAutosave(project, { now: 1_001_000 });
    expect(await listAutosaveHistory()).toHaveLength(1);
    await saveAutosave(project, { now: 1_000_000 + 61_000 });
    expect(await listAutosaveHistory()).toHaveLength(2);
    for (let i = 0; i < 12; i++) await saveAutosaveHistory(project, `snap-${i}`, 2_000_000 + i);
    const history = await listAutosaveHistory();
    expect(history).toHaveLength(10);
    expect(history[0].label).toBe('snap-11');
  });

  it('deletes a single history entry without touching slots', async () => {
    await saveAutosave(project);
    const entry = await saveAutosaveHistory(project, 'keep-slot');
    await saveAutosaveHistory(project, 'other');
    await deleteAutosaveHistoryEntry(entry.historyId);
    const history = await listAutosaveHistory();
    expect(history.map((h) => h.label)).not.toContain('keep-slot');
    expect((await loadAutosave())?.project.pages[0].id).toBe('page-1');
  });
});
