import { createBridgeClient } from './bridge-client.js';
import { createInferenceClient } from './inference-client.js';
import { buildChatPayload, attachSnapshot } from './prompt-helper.js';
import { createDriverRegistry } from './drivers/driver-registry.js';
import { createBridgeDriver } from './drivers/bridge-driver.js';
import { createInferenceDriver } from './drivers/inference-driver.js';
import { createStorageDriver } from './drivers/storage-driver.js';
import { createSensorHub } from './sensors/sensor-hub.js';
import { createWebSensorAdapters } from './sensors/web-sensors.js';

export {
  createBridgeClient,
  createInferenceClient,
  buildChatPayload,
  attachSnapshot,
  createDriverRegistry,
  createBridgeDriver,
  createInferenceDriver,
  createStorageDriver,
  createSensorHub,
  createWebSensorAdapters,
};

/**
 * Create a complete Omega A17 client.
 *
 * @param {{
 *   bridge?: { baseUrl?: string, timeoutMs?: number },
 *   inference?: { localUrl?: string, remoteUrl?: string },
 *   throttleMs?: number,
 *   sensorOptions?: { includeCoordinates?: boolean }
 * }} [options]
 */
export function createOmegaClient(options = {}) {
  const bridge = createBridgeClient(options.bridge || {});
  const inference = createInferenceClient(options.inference || {});
  const drivers = createDriverRegistry();
  const sensors = createSensorHub(options.throttleMs ?? 200);

  drivers.register(createBridgeDriver(bridge));
  drivers.register(createInferenceDriver(inference));
  drivers.register(createStorageDriver());

  for (const adapter of createWebSensorAdapters(options.sensorOptions || {})) {
    sensors.register(adapter);
  }

  return {
    bridge,
    inference,
    drivers,
    sensors,
    dispose: async () => {
      await drivers.disposeAll();
      await sensors.dispose();
      return { status: 'disposed' };
    },
  };
}
