/**
 * Wrap a bridge client in the standard driver lifecycle.
 *
 * @param {ReturnType<import('../bridge-client.js').createBridgeClient>} client
 */
export function createBridgeDriver(client) {
  let latest = null;
  return {
    name: 'bridge',
    async probe() {
      const health = await client.health();
      return { status: health.status, source: health.source, error: health.error || null };
    },
    async start() {
      latest = await client.status();
      return latest;
    },
    async read() {
      latest = await client.telemetry();
      return latest;
    },
    async dispose() {
      latest = null;
      return { status: 'disposed', driver: 'bridge' };
    },
  };
}
