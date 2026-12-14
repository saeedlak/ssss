const DB_NAME = 'sherkat_payroll_scanned_docs_v1';
const DB_VERSION = 1;
const STORE_NAME = 'files';

const memoryFallback = new Map<string, Blob>();

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB open error'));
  });
}

export async function saveScannedDocBlob(
  docId: string,
  blob: Blob
): Promise<void> {
  memoryFallback.set(docId, blob);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(blob, docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB write error'));
      };
    });
  } catch {
    // Keep memoryFallback so current session remains functional even if IndexedDB is blocked
  }
}

export async function loadScannedDocBlob(docId: string): Promise<Blob | null> {
  const inMemory = memoryFallback.get(docId);
  if (inMemory) return inMemory;
  if (!hasIndexedDb()) return null;
  try {
    const db = await openDb();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(docId);
      req.onsuccess = () => {
        const result = req.result instanceof Blob ? req.result : null;
        if (result) {
          memoryFallback.set(docId, result);
        }
        db.close();
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('IndexedDB read error'));
      };
    });
  } catch {
    return null;
  }
}

export async function deleteScannedDocBlob(docId: string): Promise<void> {
  memoryFallback.delete(docId);
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB delete error'));
      };
    });
  } catch {
    // Ignore storage cleanup failure gracefully
  }
}

export async function deleteScannedDocBlobs(docIds: string[]): Promise<void> {
  if (docIds.length === 0) return;
  for (const id of docIds) {
    memoryFallback.delete(id);
  }
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of docIds) {
        store.delete(id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB batch delete error'));
      };
    });
  } catch {
    // Ignore storage cleanup failure gracefully
  }
}

export async function clearAllScannedDocBlobs(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDb()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB clear error'));
      };
    });
  } catch {
    // Ignore storage cleanup failure gracefully
  }
}
