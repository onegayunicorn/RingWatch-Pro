# Omega A17 SDK Skill

Reusable integration skill for attaching Omega A17 local bridge, inference, driver, and sensor capabilities to a web app.

## When to attach

Attach this skill when a project needs any of the following:

- A zero-dependency browser client for the local B2D bridge.
- Local or remote chat inference with a deterministic offline fallback.
- A standard driver lifecycle for bridge, inference, and storage capabilities.
- Opt-in browser sensors with clean unsubscribe and disposal.
- A role-safe chat payload builder that prevents history from impersonating system or assistant roles.

Do not attach it for pure backend work, native Android builds, or apps that must never access localhost.

## Port map

| Port | Purpose | Notes |
| --- | --- | --- |
| `8787` | Local B2D bridge HTTP API and telemetry WebSocket | Default base URL: `http://127.0.0.1:8787` |
| `8080` | Local `llama.cpp` inference server | Health probe timeout: `1200 ms` |
| `8088` | Offline APK loopback web server | Separate from the web SDK; used by the Android wrapper only |

Never hardcode personal phone numbers, IMEIs, serials, local IPs, MAC addresses, or account identifiers.

## Capabilities

### Bridge

- `health()` — bridge availability.
- `status()` — current bridge state.
- `capabilities()` — advertised bridge capabilities.
- `telemetry()` — latest telemetry snapshot.
- `sendCommand()` — optional command passthrough.
- `subscribeTelemetry()` — WebSocket telemetry subscription when available.

All bridge calls are timeout-bounded and never throw. Failures return a structured `simulated` result.

### Inference

- Remote `/api/chat` endpoint when configured.
- Local `llama.cpp` OpenAI-compatible endpoint on `127.0.0.1:8080`.
- Deterministic offline fallback when both are unavailable.

### Drivers

- Bridge driver.
- Inference driver.
- Storage capability driver.

Drivers implement `probe`, `start`, `read`, and `dispose`. The registry catches errors per driver so one failure does not stop the rest.

### Sensors

- Battery status.
- Network online state.
- Device motion and orientation.
- Opt-in geolocation.
- Device capability hints.

Sensitive sensors do not request permission until explicitly started. Geolocation returns coarse status by default and only includes coordinates when configured to do so.

## Fallback rules

1. Prefer the explicitly configured remote chat endpoint.
2. If remote is unavailable, try local inference.
3. If local is unavailable, return a deterministic offline response marked `source: 'fallback'`.
4. Never fabricate live telemetry. Simulated bridge data is always labeled.
5. Never let caller history set `system` or `assistant` roles. `buildChatPayload()` maps it to user context.

## Security guardrails

- Keep secrets out of the SDK. Tokens must be supplied by the host app at call time.
- Keep personal device/network identifiers out of docs, examples, and snapshots.
- Treat localhost services as untrusted unless the host app explicitly allows them.
- Require user gestures for motion and geolocation permission prompts.
- Dispose sensors and drivers when a view unmounts.
- Do not cache raw geolocation or motion streams unless the host app has a clear purpose and consent.

## Integration prompt

See `INTEGRATION-PROMPT.md` for a ready-to-paste prompt block.

## Quick use

```js
import { bootstrapOmegaA17 } from './bootstrap.js';

const omega = await bootstrapOmegaA17({
  remoteChatUrl: '/api/chat',
  probeOnInit: true,
});

const payload = omega.createSafeChat({
  messages: [{ role: 'user', content: 'Summarize local status.' }],
  snapshot: { bridge: await omega.bridge.status() },
});

const reply = await omega.inference.chat(payload);
```

Call `omega.dispose()` when the host app unmounts.
