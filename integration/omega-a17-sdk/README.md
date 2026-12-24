# Omega A17 SDK

Portable, zero-dependency ES modules for adding Omega A17 bridge, inference, driver, and sensor capabilities to a web app.

## Ports

- `8787` — B2D bridge
- `8080` — local llama.cpp
- `8088` — offline APK loopback server

## Plain web app

```html
<script type="module">
  import { bootstrapOmegaA17 } from './integration/omega-a17-sdk/bootstrap.js';

  const omega = await bootstrapOmegaA17({ probeOnInit: true });
  console.log(omega.driverReport);

  const payload = omega.createSafeChat({
    messages: [{ role: 'user', content: 'Hello' }],
  });
  console.log(await omega.inference.chat(payload));

  window.addEventListener('pagehide', () => omega.dispose(), { once: true });
</script>
```

## Vite / React

```js
import { useEffect, useRef } from 'react';
import { bootstrapOmegaA17 } from './integration/omega-a17-sdk/bootstrap.js';

export function useOmega() {
  const ref = useRef(null);
  useEffect(() => {
    let active = true;
    bootstrapOmegaA17({ remoteChatUrl: '/api/chat' }).then((client) => {
      if (!active) return void client.dispose();
      ref.current = client;
    });
    return () => {
      active = false;
      ref.current?.dispose();
    };
  }, []);
  return ref;
}
```

## Sensors

Sensors are opt-in:

```js
const network = omega.enableSensor('network', (sample) => console.log(sample));
await network.ready;
network.stop();
```

Motion and geolocation request permission only when started.

## Tests

If Vitest is available:

```bash
bunx vitest run integration/omega-a17-sdk/sdk.test.js
```

## Privacy

No personal identifiers are bundled. Do not add phone numbers, IMEIs, serials, local IPs, or MAC addresses to this package.
