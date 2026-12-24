import { bootstrapOmegaA17 } from '../bootstrap.js';

const omega = await bootstrapOmegaA17({
  remoteChatUrl: '/api/chat',
  probeOnInit: true,
});

console.log('Drivers:', omega.driverReport);

const network = omega.enableSensor('network', (sample) => {
  console.log('Network sample:', sample);
});
await network.ready;

const payload = omega.createSafeChat({
  messages: [{ role: 'user', content: 'Report local status.' }],
  snapshot: {
    bridge: await omega.bridge.status(),
    sensors: [{ name: 'network', status: 'live' }],
  },
});

console.log('Reply:', await omega.inference.chat(payload));

network.stop();
omega.dispose();
