/**
 * Minimal IndexedDB wrapper for Qada's offline store.
 *
 * v8 : conserve le cache minimal des membres et la file de scans de présence.
 */

const DB_NAME = "qada-offline";
const DB_VERSION = 8;

const OBSOLETE_STORES = [
  "sessions",
  "attendanceQueue",
  "attendanceCache",
  "membershipQueue",
] as const;

export const STORES = {
  reports: "reports",
  meta: "meta",
  outbox: "outbox",
  members: "members",
  scanQueue: "scanQueue",
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this environment"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;

      if (event.oldVersion < 8 && db.objectStoreNames.contains(STORES.members)) {
        request.transaction?.objectStore(STORES.members).clear();
      }
      if (event.oldVersion < 7 && db.objectStoreNames.contains(STORES.scanQueue)) {
        db.deleteObjectStore(STORES.scanQueue);
      }

      for (const name of OBSOLETE_STORES) {
        if (db.objectStoreNames.contains(name)) {
          db.deleteObjectStore(name);
        }
      }
      if (!db.objectStoreNames.contains(STORES.reports)) {
        db.createObjectStore(STORES.reports, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: "key" });
      }
      // File d'attente persistante des écritures faites hors ligne
      // (création de documents) : rejouée au retour du réseau.
      if (!db.objectStoreNames.contains(STORES.outbox)) {
        const outbox = db.createObjectStore(STORES.outbox, { keyPath: "id" });
        outbox.createIndex("next_attempt_at", "next_attempt_at");
      }
      if (!db.objectStoreNames.contains(STORES.members)) {
        db.createObjectStore(STORES.members, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.scanQueue)) {
        db.createObjectStore(STORES.scanQueue, { keyPath: "client_op_id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

async function withStore<T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const request = fn(store);

    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));

    if (request) {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    } else {
      tx.oncomplete = () => resolve(undefined as T);
    }
  });
}

export async function idbGet<T>(
  storeName: StoreName,
  key: IDBValidKey,
): Promise<T | undefined> {
  return withStore<T>(storeName, "readonly", (store) => store.get(key));
}

export async function idbGetAll<T>(storeName: StoreName): Promise<T[]> {
  return withStore<T[]>(storeName, "readonly", (store) => store.getAll());
}

export async function idbDelete(storeName: StoreName, key: IDBValidKey): Promise<void> {
  await withStore(storeName, "readwrite", (store) => store.delete(key));
}

export async function idbPut<T>(storeName: StoreName, value: T): Promise<void> {
  await withStore(storeName, "readwrite", (store) => store.put(value));
}

export async function idbReplaceAll<T>(
  storeName: StoreName,
  values: T[],
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const value of values) store.put(value as any);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}
