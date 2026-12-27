import type { Project } from './types';

export type AutosaveRecord = {
  savedAt: number;
  project: Project;
  /** Slot this record belongs to. Absent on pre-slot (legacy) records. */
  slotId?: string;
  label?: string;
};

export type AutosaveSlotInfo = {
  slotId: string;
  savedAt: number;
  label?: string;
};

export type AutosaveHistoryEntry = AutosaveRecord & {
  historyId: string;
};

const DATABASE_NAME = 'manga-page-editor';
const DATABASE_VERSION = 1;
const STORE_NAME = 'documents';
// Pre-slot autosaves live under this key; it is the legacy spelling of
// the 'main' slot and is still read (and cleared) for compatibility.
const LEGACY_KEY = 'latest';
const SLOT_PREFIX = 'slot:';
const HISTORY_PREFIX = 'history:';
export const DEFAULT_AUTOSAVE_SLOT = 'main';
export const AUTOSAVE_HISTORY_LIMIT = 10;
export const AUTOSAVE_HISTORY_INTERVAL_MS = 60_000;

export function sanitizeAutosaveSlotId(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(value)
    ? value
    : DEFAULT_AUTOSAVE_SLOT;
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open autosave database'));
    request.onblocked = () => reject(new Error('Autosave database upgrade is blocked'));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Autosave transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Autosave transaction was aborted'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Autosave request failed'));
  });
}

async function readAllEntries(): Promise<{ key: string; record: AutosaveRecord }[]> {
  const database = await openDatabase();
  try {
    const store = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys()),
      requestResult(store.getAll()),
    ]);
    const entries: { key: string; record: AutosaveRecord }[] = [];
    keys.forEach((key, index) => {
      const record = values[index] as AutosaveRecord | undefined;
      if (typeof key === 'string' && record && typeof record === 'object') {
        entries.push({ key, record });
      }
    });
    return entries;
  } finally {
    database.close();
  }
}

/**
 * Saves into one named slot and, at most once per history interval,
 * appends a history snapshot (oldest pruned past the limit). Writing one
 * slot never touches another, so an externally injected project can live
 * in its own slot without overwriting the user's main autosave.
 */
export async function saveAutosave(
  project: Project,
  options: { slotId?: string; label?: string; historyIntervalMs?: number; now?: number } = {},
): Promise<AutosaveRecord> {
  const slotId = sanitizeAutosaveSlotId(options.slotId);
  const now = options.now ?? Date.now();
  const interval = options.historyIntervalMs ?? AUTOSAVE_HISTORY_INTERVAL_MS;
  const database = await openDatabase();
  try {
    const record: AutosaveRecord = { savedAt: now, project, slotId, label: options.label };
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    store.put(record, SLOT_PREFIX + slotId);
    if (slotId === DEFAULT_AUTOSAVE_SLOT) store.put(record, LEGACY_KEY);

    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys()),
      requestResult(store.getAll()),
    ]);
    const history = keys
      .map((key, index) => ({ key: String(key), record: values[index] as AutosaveRecord }))
      .filter((entry) => entry.key.startsWith(HISTORY_PREFIX))
      .sort((a, b) => b.record.savedAt - a.record.savedAt);
    const newest = history[0];
    if (!newest || now - newest.record.savedAt >= interval) {
      const historyId = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      store.put({ ...record, label: options.label ?? slotId }, HISTORY_PREFIX + historyId);
      history.unshift({ key: HISTORY_PREFIX + historyId, record });
      for (const stale of history.slice(AUTOSAVE_HISTORY_LIMIT)) store.delete(stale.key);
    }
    await transactionComplete(transaction);
    return record;
  } finally {
    database.close();
  }
}

/** Forces a history snapshot regardless of the interval (e.g. before an external load replaces the editor state). */
export async function saveAutosaveHistory(project: Project, label: string, now = Date.now()): Promise<AutosaveHistoryEntry> {
  const database = await openDatabase();
  try {
    const historyId = `${now}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: AutosaveHistoryEntry = { savedAt: now, project, label, historyId };
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    store.put({ savedAt: now, project, label }, HISTORY_PREFIX + historyId);
    const [keys, values] = await Promise.all([
      requestResult(store.getAllKeys()),
      requestResult(store.getAll()),
    ]);
    const history = keys
      .map((key, index) => ({ key: String(key), record: values[index] as AutosaveRecord }))
      .filter((item) => item.key.startsWith(HISTORY_PREFIX))
      .sort((a, b) => b.record.savedAt - a.record.savedAt);
    for (const stale of history.slice(AUTOSAVE_HISTORY_LIMIT)) store.delete(stale.key);
    await transactionComplete(transaction);
    return entry;
  } finally {
    database.close();
  }
}

export async function loadAutosave(slotId: string = DEFAULT_AUTOSAVE_SLOT): Promise<AutosaveRecord | null> {
  const slot = sanitizeAutosaveSlotId(slotId);
  const database = await openDatabase();
  try {
    const store = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
    const record = await requestResult(store.get(SLOT_PREFIX + slot)) as AutosaveRecord | undefined;
    if (record) return record;
    if (slot === DEFAULT_AUTOSAVE_SLOT) {
      const legacy = await requestResult(store.get(LEGACY_KEY)) as AutosaveRecord | undefined;
      return legacy ?? null;
    }
    return null;
  } finally {
    database.close();
  }
}

export async function listAutosaveSlots(): Promise<AutosaveSlotInfo[]> {
  const entries = await readAllEntries();
  const slots = new Map<string, AutosaveSlotInfo>();
  for (const { key, record } of entries) {
    if (key.startsWith(SLOT_PREFIX)) {
      const slotId = key.slice(SLOT_PREFIX.length);
      slots.set(slotId, { slotId, savedAt: record.savedAt, label: record.label });
    } else if (key === LEGACY_KEY && !slots.has(DEFAULT_AUTOSAVE_SLOT)) {
      slots.set(DEFAULT_AUTOSAVE_SLOT, { slotId: DEFAULT_AUTOSAVE_SLOT, savedAt: record.savedAt, label: record.label });
    }
  }
  return [...slots.values()].sort((a, b) => b.savedAt - a.savedAt);
}

export async function listAutosaveHistory(): Promise<AutosaveHistoryEntry[]> {
  const entries = await readAllEntries();
  return entries
    .filter(({ key }) => key.startsWith(HISTORY_PREFIX))
    .map(({ key, record }) => ({ ...record, historyId: key.slice(HISTORY_PREFIX.length) }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

export async function clearAutosave(slotId: string = DEFAULT_AUTOSAVE_SLOT): Promise<void> {
  const slot = sanitizeAutosaveSlotId(slotId);
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    store.delete(SLOT_PREFIX + slot);
    if (slot === DEFAULT_AUTOSAVE_SLOT) store.delete(LEGACY_KEY);
    await transactionComplete(transaction);
  } finally {
    database.close();
  }
}

export async function deleteAutosaveHistoryEntry(historyId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(HISTORY_PREFIX + historyId);
    await transactionComplete(transaction);
  } finally {
    database.close();
  }
}

export async function clearAutosaveHistory(): Promise<void> {
  const entries = await readAllEntries();
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    for (const { key } of entries) {
      if (key.startsWith(HISTORY_PREFIX)) store.delete(key);
    }
    await transactionComplete(transaction);
  } finally {
    database.close();
  }
}
