import type { Project } from './types';

export type AutosaveRecord = {
  savedAt: number;
  project: Project;
};

const DATABASE_NAME = 'manga-page-editor';
const DATABASE_VERSION = 1;
const STORE_NAME = 'documents';
const AUTOSAVE_KEY = 'latest';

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

export async function saveAutosave(project: Project): Promise<AutosaveRecord> {
  const database = await openDatabase();
  try {
    const record: AutosaveRecord = { savedAt: Date.now(), project };
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(record, AUTOSAVE_KEY);
    await transactionComplete(transaction);
    return record;
  } finally {
    database.close();
  }
}

export async function loadAutosave(): Promise<AutosaveRecord | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(AUTOSAVE_KEY);
    const result = await new Promise<AutosaveRecord | undefined>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result as AutosaveRecord | undefined);
      request.onerror = () => reject(request.error ?? new Error('Failed to read autosave'));
    });
    return result ?? null;
  } finally {
    database.close();
  }
}

export async function clearAutosave(): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(AUTOSAVE_KEY);
    await transactionComplete(transaction);
  } finally {
    database.close();
  }
}
