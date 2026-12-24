/**
 * Standard driver contract:
 * { name, probe?, start?, read?, dispose? }
 * Every lifecycle call is isolated so one driver cannot stop the others.
 */
export function createDriverRegistry() {
  /** @type {Map<string, any>} */
  const drivers = new Map();

  async function call(name, method, ...args) {
    const driver = drivers.get(name);
    if (!driver || typeof driver[method] !== 'function') {
      return { status: 'unavailable', driver: name, method };
    }
    try {
      const data = await driver[method](...args);
      return { status: 'ok', driver: name, method, data };
    } catch (error) {
      return { status: 'error', driver: name, method, error: error?.message || 'driver_error' };
    }
  }

  return {
    register(driver) {
      if (!driver?.name) throw new Error('Driver requires a name');
      drivers.set(driver.name, driver);
      return driver;
    },
    unregister(name) {
      drivers.delete(name);
    },
    get(name) {
      return drivers.get(name);
    },
    list() {
      return [...drivers.keys()];
    },
    probe(name) {
      return call(name, 'probe');
    },
    start(name) {
      return call(name, 'start');
    },
    read(name) {
      return call(name, 'read');
    },
    dispose(name) {
      return call(name, 'dispose');
    },
    async probeAll() {
      const entries = await Promise.all([...drivers.keys()].map((name) => call(name, 'probe')));
      return Object.fromEntries(entries.map((entry) => [entry.driver, entry]));
    },
    async disposeAll() {
      const entries = await Promise.all([...drivers.keys()].map((name) => call(name, 'dispose')));
      return Object.fromEntries(entries.map((entry) => [entry.driver, entry]));
    },
  };
}
