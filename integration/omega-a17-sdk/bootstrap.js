import { createOmegaClient, buildChatPayload, attachSnapshot } from './index.js';

/**
 * Single-call bootstrap for host web apps.
 * Sensitive sensors are never started automatically.
 *
 * @param {{
 *   bridgeUrl?: string,
 *   localInferenceUrl?: string,
 *   remoteChatUrl?: string,
 *   probeOnInit?: boolean,
 *   throttleMs?: number,
 *   includeCoordinates?: boolean
 * }} [options]
 */
export async function bootstrapOmegaA17(options = {}) {
  const {
    bridgeUrl = 'http://127.0.0.1:8787',
    localInferenceUrl = 'http://127.0.0.1:8080',
    remoteChatUrl,
    probeOnInit = true,
    throttleMs = 200,
    includeCoordinates = false,
  } = options;

  const client = createOmegaClient({
    bridge: { baseUrl: bridgeUrl },
    inference: {
      localUrl: localInferenceUrl,
      ...(remoteChatUrl ? { remoteUrl: remoteChatUrl } : {}),
    },
    throttleMs,
    sensorOptions: { includeCoordinates },
  });

  const driverReport = probeOnInit ? await client.drivers.probeAll() : null;

  function createSafeChat({ messages, persona = 'hybrid', influence = 0.5, snapshot } = {}) {
    const base = buildChatPayload({ messages, persona, influence });
    return snapshot ? attachSnapshot(base, snapshot) : base;
  }

  function enableSensor(name, onSample) {
    const unsub = client.sensors.subscribe(name, onSample);
    const ready = client.sensors.start(name);
    return {
      ready,
      stop: async () => {
        unsub();
        await client.sensors.stop(name);
      },
    };
  }

  return {
    ...client,
    driverReport,
    createSafeChat,
    enableSensor,
    dispose: () => client.dispose(),
  };
}
