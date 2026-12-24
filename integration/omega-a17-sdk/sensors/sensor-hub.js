/**
 * Pub/sub hub for opt-in browser sensors.
 */
export function createSensorHub(throttleMs = 200) {
  /** @type {Map<string, any>} */
  const adapters = new Map();
  /** @type {Map<string, Set<Function>>} */
  const subscribers = new Map();
  /** @type {Map<string, number>} */
  const lastEmit = new Map();

  function emit(name, sample) {
    const listeners = subscribers.get(name);
    if (!listeners) return;
    const now = Date.now();
    const previous = lastEmit.get(name) || 0;
    if (now - previous < throttleMs) return;
    lastEmit.set(name, now);
    for (const listener of listeners) {
      try { listener(sample); } catch { /* listener errors are isolated */ }
    }
  }

  return {
    register(adapter) {
      if (!adapter?.name) throw new Error('Sensor adapter requires a name');
      adapters.set(adapter.name, adapter);
      return adapter;
    },
    subscribe(name, listener) {
      if (typeof listener !== 'function') return () => {};
      if (!subscribers.has(name)) subscribers.set(name, new Set());
      subscribers.get(name).add(listener);
      return () => subscribers.get(name)?.delete(listener);
    },
    async start(name) {
      const adapter = adapters.get(name);
      if (!adapter?.start) return { status: 'unavailable', sensor: name };
      try {
        const result = await adapter.start((sample) => emit(name, sample));
        return { status: 'ok', sensor: name, data: result ?? null };
      } catch (error) {
        return { status: 'error', sensor: name, error: error?.message || 'sensor_error' };
      }
    },
    async stop(name) {
      const adapter = adapters.get(name);
      if (!adapter?.stop) return { status: 'unavailable', sensor: name };
      try {
        await adapter.stop();
        return { status: 'ok', sensor: name };
      } catch (error) {
        return { status: 'error', sensor: name, error: error?.message || 'sensor_error' };
      }
    },
    list() {
      return [...adapters.keys()];
    },
    async dispose() {
      await Promise.all([...adapters.keys()].map((name) => this.stop(name)));
      subscribers.clear();
      lastEmit.clear();
      return { status: 'disposed' };
    },
  };
}
