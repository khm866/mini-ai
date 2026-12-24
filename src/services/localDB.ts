import { STARTER_KNOWLEDGE } from '../data/starterKnowledge';
import { AppSettings, ChatThread, KnowledgeEntry, PendingLearnItem } from '../types/ai';

const DB_NAME = 'BornoLocalBrainDB';
const DB_VERSION = 1;

const STORE_KNOWLEDGE = 'knowledge';
const STORE_THREADS = 'threads';
const STORE_QUEUE = 'pendingQueue';
const STORE_SETTINGS = 'settings';

const DEFAULT_SETTINGS: AppSettings = {
  runtimeMode: 'auto',
  autoLearnWhenOnline: true,
  lastOnlineSyncAt: null,
  preferChromeBuiltInAI: true,
  alwaysOnVoice: true,
  autoSpeakReplies: true,
  voiceTriggerMode: 'direct',
  voiceLang: 'bn-BD',
  keepScreenAwake: true,
  soundCues: true,
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_KNOWLEDGE)) {
        const kStore = db.createObjectStore(STORE_KNOWLEDGE, { keyPath: 'id' });
        kStore.createIndex('source', 'source', { unique: false });
        kStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_THREADS)) {
        const tStore = db.createObjectStore(STORE_THREADS, { keyPath: 'id' });
        tStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = action(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export async function initializeLocalBrain(): Promise<void> {
  const existing = await getAllKnowledge();
  if (existing.length === 0) {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KNOWLEDGE, 'readwrite');
      const store = tx.objectStore(STORE_KNOWLEDGE);
      for (const entry of STARTER_KNOWLEDGE) {
        store.put(entry);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export async function getAllKnowledge(): Promise<KnowledgeEntry[]> {
  const items = await runTx<KnowledgeEntry[]>(STORE_KNOWLEDGE, 'readonly', (s) => s.getAll());
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveKnowledgeEntry(entry: KnowledgeEntry): Promise<void> {
  await runTx(STORE_KNOWLEDGE, 'readwrite', (s) => s.put(entry));
}

export async function saveKnowledgeBatch(entries: KnowledgeEntry[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_KNOWLEDGE, 'readwrite');
    const store = tx.objectStore(STORE_KNOWLEDGE);
    for (const entry of entries) {
      store.put(entry);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteKnowledgeEntry(id: string): Promise<void> {
  await runTx(STORE_KNOWLEDGE, 'readwrite', (s) => s.delete(id));
}

export async function resetKnowledgeToStarter(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_KNOWLEDGE, 'readwrite');
    const store = tx.objectStore(STORE_KNOWLEDGE);
    store.clear();
    for (const entry of STARTER_KNOWLEDGE) {
      store.put(entry);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllThreads(): Promise<ChatThread[]> {
  const threads = await runTx<ChatThread[]>(STORE_THREADS, 'readonly', (s) => s.getAll());
  return threads.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveThread(thread: ChatThread): Promise<void> {
  await runTx(STORE_THREADS, 'readwrite', (s) => s.put(thread));
}

export async function deleteThread(id: string): Promise<void> {
  await runTx(STORE_THREADS, 'readwrite', (s) => s.delete(id));
}

export async function getPendingQueue(): Promise<PendingLearnItem[]> {
  const items = await runTx<PendingLearnItem[]>(STORE_QUEUE, 'readonly', (s) => s.getAll());
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function savePendingItem(item: PendingLearnItem): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (s) => s.put(item));
}

export async function deletePendingItem(id: string): Promise<void> {
  await runTx(STORE_QUEUE, 'readwrite', (s) => s.delete(id));
}

export async function getAppSettings(): Promise<AppSettings> {
  const row = await runTx<{ key: string; value: AppSettings } | undefined>(
    STORE_SETTINGS,
    'readonly',
    (s) => s.get('app_settings')
  );
  return row?.value ? { ...DEFAULT_SETTINGS, ...row.value } : DEFAULT_SETTINGS;
}

export async function saveAppSettings(settings: AppSettings): Promise<void> {
  await runTx(STORE_SETTINGS, 'readwrite', (s) =>
    s.put({ key: 'app_settings', value: settings })
  );
}

export async function getStorageEstimateKB(): Promise<number> {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        return Math.round(est.usage / 1024);
      }
    }
  } catch {
    // ignore
  }
  const all = await getAllKnowledge();
  const bytes = new Blob([JSON.stringify(all)]).size;
  return Math.max(1, Math.round(bytes / 1024));
}

export async function exportBrainJSON(): Promise<string> {
  const [knowledge, settings] = await Promise.all([getAllKnowledge(), getAppSettings()]);
  return JSON.stringify(
    {
      format: 'BornoLocalBrain-v1',
      exportedAt: new Date().toISOString(),
      knowledge,
      settings,
    },
    null,
    2
  );
}

export async function importBrainJSON(rawJson: string): Promise<number> {
  const parsed = JSON.parse(rawJson);
  const list: KnowledgeEntry[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.knowledge)
      ? parsed.knowledge
      : [];
  const valid = list.filter(
    (item) =>
      item &&
      typeof item.id === 'string' &&
      typeof item.title === 'string' &&
      typeof item.content === 'string'
  );
  if (valid.length > 0) {
    await saveKnowledgeBatch(valid);
  }
  return valid.length;
}
