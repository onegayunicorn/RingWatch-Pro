/**
 * Browser storage capability driver. Never throws; reports availability.
 */
export function createStorageDriver() {
  return {
    name: 'storage',
    async probe() {
      const result = { localStorage: false, indexedDB: false, opfs: false };
      try {
        result.localStorage = typeof localStorage !== 'undefined' && !!localStorage;
      } catch { /* blocked */ }
      try {
        result.indexedDB = typeof indexedDB !== 'undefined' && !!indexedDB;
      } catch { /* blocked */ }
      try {
        result.opfs = typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory;
      } catch { /* blocked */ }
      return {
        status: result.localStorage || result.indexedDB || result.opfs ? 'live' : 'unavailable',
        source: 'browser',
        data: result,
      };
    },
    async start() {
      return this.probe();
    },
    async read() {
      return this.probe();
    },
    async dispose() {
      return { status: 'disposed', driver: 'storage' };
    },
  };
}
