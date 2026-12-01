/** IndexedDB 极简 Promise 封装。 */

export const DB_NAME = 'paperlog';
export const DB_VERSION = 1;
export const STORE_ENTRIES = 'entries';
export const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDatabase(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
          const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    });
  }
  return dbPromise;
}

/** 结构化请求类型：兼容各 IDBRequest<T> 的逆变签名 */
interface RequestLike<T> {
  onsuccess: ((this: unknown, ev: Event) => unknown) | null;
  onerror: ((this: unknown, ev: Event) => unknown) | null;
  result: T;
  error: unknown;
}

export function idbRequest<T>(request: RequestLike<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject((request.error as Error | null) ?? new Error('IndexedDB request failed'));
  });
}

async function withStore<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const db = await openDatabase();
  const tx = db.transaction(storeNames, mode);
  const result = await run(tx);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  return result;
}

export function dbGetAll<T>(storeName: string): Promise<T[]> {
  return withStore(storeName, 'readonly', (tx) =>
    idbRequest(tx.objectStore(storeName).getAll() as RequestLike<T[]>),
  );
}

export function dbPut<T>(storeName: string, value: T): Promise<void> {
  return withStore(storeName, 'readwrite', (tx) =>
    idbRequest(tx.objectStore(storeName).put(value) as RequestLike<IDBValidKey>).then(() => undefined),
  );
}

export function dbPutMany<T>(storeName: string, values: T[]): Promise<void> {
  return withStore(storeName, 'readwrite', (tx) => {
    const store = tx.objectStore(storeName);
    for (const value of values) store.put(value);
    return idbRequest(store.getAll() as RequestLike<T[]>).then(() => undefined);
  });
}

export function dbDelete(storeName: string, key: string): Promise<void> {
  return withStore(storeName, 'readwrite', (tx) =>
    idbRequest(tx.objectStore(storeName).delete(key) as RequestLike<undefined>).then(() => undefined),
  );
}

export function dbClear(storeName: string): Promise<void> {
  return withStore(storeName, 'readwrite', (tx) =>
    idbRequest(tx.objectStore(storeName).clear() as RequestLike<undefined>).then(() => undefined),
  );
}

export function dbGetMeta<T>(key: string): Promise<T | undefined> {
  return withStore(STORE_META, 'readonly', (tx) =>
    idbRequest(tx.objectStore(STORE_META).get(key) as RequestLike<T | undefined>),
  );
}

export function dbSetMeta<T>(key: string, value: T): Promise<void> {
  return withStore(STORE_META, 'readwrite', (tx) =>
    idbRequest(tx.objectStore(STORE_META).put(value, key) as RequestLike<IDBValidKey>).then(
      () => undefined,
    ),
  );
}
