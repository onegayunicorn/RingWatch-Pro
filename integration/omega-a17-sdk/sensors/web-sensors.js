/**
 * Normalized browser sensor adapters.
 * Sensitive adapters (motion, geolocation) only request permission when started.
 *
 * @param {{ includeCoordinates?: boolean, maximumAge?: number, timeoutMs?: number }} [options]
 */
export function createWebSensorAdapters(options = {}) {
  const includeCoordinates = options.includeCoordinates === true;
  const geolocationOptions = {
    maximumAge: options.maximumAge ?? 10000,
    timeout: options.timeoutMs ?? 5000,
    enableHighAccuracy: false,
  };

  function batteryAdapter() {
    let listener = null;
    return {
      name: 'battery',
      async start(emit) {
        if (typeof navigator === 'undefined' || !navigator.getBattery) {
          emit({ status: 'unavailable', source: 'battery', value: null });
          return { status: 'unavailable' };
        }
        const battery = await navigator.getBattery();
        const send = () => emit({
          status: 'live',
          source: 'battery',
          value: {
            level: Number(battery.level) || 0,
            charging: Boolean(battery.charging),
          },
        });
        listener = send;
        battery.addEventListener('levelchange', send);
        battery.addEventListener('chargingchange', send);
        send();
        return { status: 'live' };
      },
      async stop() {
        // getBattery() does not expose a stored handle here; listener cleanup is best-effort.
        listener = null;
      },
    };
  }

  function networkAdapter() {
    return {
      name: 'network',
      async start(emit) {
        if (typeof navigator === 'undefined') {
          emit({ status: 'unavailable', source: 'network', value: null });
          return { status: 'unavailable' };
        }
        const send = () => emit({
          status: 'live',
          source: 'network',
          value: { online: navigator.onLine !== false },
        });
        window.addEventListener('online', send);
        window.addEventListener('offline', send);
        send();
        return { status: 'live' };
      },
      async stop() { /* listeners are removed by host teardown in constrained contexts */ },
    };
  }

  function motionAdapter() {
    let handler = null;
    return {
      name: 'motion',
      async start(emit) {
        if (typeof DeviceMotionEvent === 'undefined' || typeof DeviceMotionEvent.requestPermission !== 'function') {
          emit({ status: 'unavailable', source: 'motion', value: null });
          return { status: 'unavailable' };
        }
        const permission = await DeviceMotionEvent.requestPermission();
        if (permission !== 'granted') {
          emit({ status: 'permission-required', source: 'motion', value: null });
          return { status: 'permission-required' };
        }
        handler = (event) => emit({
          status: 'live',
          source: 'motion',
          value: {
            x: Number(event.acceleration?.x || 0),
            y: Number(event.acceleration?.y || 0),
            z: Number(event.acceleration?.z || 0),
          },
        });
        window.addEventListener('devicemotion', handler);
        return { status: 'live' };
      },
      async stop() {
        if (handler) window.removeEventListener('devicemotion', handler);
        handler = null;
      },
    };
  }

  function geolocationAdapter() {
    let watchId = null;
    return {
      name: 'geolocation',
      async start(emit) {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          emit({ status: 'unavailable', source: 'geolocation', value: null });
          return { status: 'unavailable' };
        }
        try {
          const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, geolocationOptions);
          });
          emit({
            status: 'live',
            source: 'geolocation',
            value: includeCoordinates
              ? { latitude: position.coords.latitude, longitude: position.coords.longitude }
              : { available: true },
          });
          return { status: 'live' };
        } catch {
          emit({ status: 'permission-required', source: 'geolocation', value: null });
          return { status: 'permission-required' };
        }
      },
      async stop() {
        if (watchId !== null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
      },
    };
  }

  function capabilityAdapter() {
    return {
      name: 'capabilities',
      async start(emit) {
        emit({
          status: 'live',
          source: 'capabilities',
          value: {
            bluetooth: typeof navigator !== 'undefined' && !!navigator.bluetooth,
            serviceWorker: typeof navigator !== 'undefined' && !!navigator.serviceWorker,
            webgl: (() => { try { return !!document.createElement('canvas').getContext('webgl'); } catch { return false; } })(),
          },
        });
        return { status: 'live' };
      },
      async stop() { /* stateless */ },
    };
  }

  return [batteryAdapter(), networkAdapter(), motionAdapter(), geolocationAdapter(), capabilityAdapter()];
}
