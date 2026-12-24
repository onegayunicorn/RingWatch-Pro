/**
 * Wrap an inference client in the standard driver lifecycle.
 *
 * @param {ReturnType<import('../inference-client.js').createInferenceClient>} client
 */
export function createInferenceDriver(client) {
  return {
    name: 'inference',
    async probe() {
      const health = await client.health();
      return { status: health.status, source: health.source, error: health.error || null };
    },
    async start() {
      return { status: 'ready', driver: 'inference', remoteUrl: client.remoteUrl || null };
    },
    async read(payload) {
      return client.chat(payload);
    },
    async dispose() {
      return { status: 'disposed', driver: 'inference' };
    },
  };
}
