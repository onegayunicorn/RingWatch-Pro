const DATABASE = 'ringwatch-pro';
const STORE = 'state';
let databasePromise;

function openDatabase() {
  if (databasePromise) return databasePromise;
  if (!window.indexedDB) return Promise.reject(new Error('storage-unavailable'));
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    const timeout = setTimeout(() => reject(new Error('storage-timeout')), 8000);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      const database = request.result;
      database.onversionchange = () => { database.close(); databasePromise = null; };
      resolve(database);
    };
    request.onerror = () => { clearTimeout(timeout); databasePromise = null; reject(request.error || new Error('storage-unavailable')); };
    request.onblocked = () => { clearTimeout(timeout); databasePromise = null; reject(new Error('storage-blocked')); };
  });
  return databasePromise;
}

async function localOperation(mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    let result;
    let settled = false;
    const timeout = setTimeout(() => finish(new Error('storage-timeout')), 8000);
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error); else resolve(result);
    }
    try {
      const transaction = database.transaction(STORE, mode);
      const request = callback(transaction.objectStore(STORE));
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => finish(request.error || new Error('storage-failed'));
      transaction.oncomplete = () => finish();
      transaction.onabort = () => finish(transaction.error || new Error('storage-failed'));
      transaction.onerror = () => finish(transaction.error || new Error('storage-failed'));
    } catch (error) { finish(error); }
  });
}

export function createStorage(key) {
  const platform = window.miniappsAI?.storage;
  return {
    async getItem() {
      if (platform) return platform.getItem(key);
      return (await localOperation('readonly', (store) => store.get(key))) ?? null;
    },
    async setItem(value) {
      if (platform) return platform.setItem(key, value, { sync: false });
      await localOperation('readwrite', (store) => store.put(value, key));
    },
  };
}
