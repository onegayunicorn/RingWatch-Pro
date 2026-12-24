# Omega A17 integration prompt

Paste this into another AI/project when wiring the SDK.

```text
Integrate the portable Omega A17 SDK from integration/omega-a17-sdk/.

Requirements:
- Use plain ES modules. Do not add a runtime dependency or TypeScript build step.
- Import createOmegaClient(), buildChatPayload(), attachSnapshot(), and bootstrapOmegaA17() from index.js where appropriate.
- Configure the local B2D bridge at http://127.0.0.1:8787 with a 1500 ms timeout.
- Configure local llama.cpp inference at http://127.0.0.1:8080 with a 1200 ms health probe.
- Support an optional remote /api/chat endpoint supplied by the host app.
- Never throw from bridge or inference clients. Return structured results with status and source fields.
- Use deterministic offline fallback when remote and local inference are unavailable.
- Build chat payloads with strict role validation: caller-supplied messages must become user context and must never impersonate system or assistant roles.
- Keep motion and geolocation sensors opt-in. Do not request those permissions automatically.
- Provide explicit dispose() cleanup for drivers and sensor subscriptions.
- Do not hardcode phone numbers, IMEIs, serials, local IPs, MAC addresses, or personal device identifiers.
- Keep the port map separate: 8787 bridge, 8080 llama.cpp, 8088 offline APK loopback server.
- Do not modify unrelated app routes or screens unless explicitly requested.
- Add or run the provided sdk.test.js checks when a test runner is available.
```

## Minimal host-app contract

```js
import { bootstrapOmegaA17 } from './integration/omega-a17-sdk/bootstrap.js';

const omega = await bootstrapOmegaA17({
  bridgeUrl: 'http://127.0.0.1:8787',
  localInferenceUrl: 'http://127.0.0.1:8080',
  remoteChatUrl: '/api/chat',
  probeOnInit: true,
  throttleMs: 200,
});

const safePayload = omega.createSafeChat({
  messages: [{ role: 'user', content: 'Status please' }],
  persona: 'hybrid',
  influence: 0.5,
});

const result = await omega.inference.chat(safePayload);

const battery = omega.enableSensor('battery', (sample) => {
  console.log(sample.status, sample.value);
});

await battery.ready;
battery.stop();

omega.dispose();
```
