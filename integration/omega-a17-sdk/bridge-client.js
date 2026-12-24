import { joinUrl, safeFetchJson, shortError } from './transport.js';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8787';
const DEFAULT_TIMEOUT = 1500;

/**
 * Create a zero-dependency client for the local B2D bridge.
 * Every method resolves with a structured result and never throws.
 *
 * @param {{ baseUrl?: string, timeoutMs?: number }} [options]
 */
export function createBridgeClient(options = {}) {
  const baseUrl = options.baseUrl || DEFAULT_BASE_URL;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT;

  async function get(path, label) {
    const result = await safeFetchJson(joinUrl(baseUrl, path), { method: 'GET' }, timeoutMs);
    if (!result.ok) {
      return {
        status: 'simulated',
        source: 'fallback',
        label,
        error: shortError(result),
        data: null,
      };
    }
    return { status: 'live', source: 'bridge', label, data: result.data };
  }

  return {
    baseUrl,
    timeoutMs,
    health: () => get('/health', 'bridge-health'),
    status: () => get('/status', 'bridge-status'),
    capabilities: () => get('/capabilities', 'bridge-capabilities'),
    telemetry: () => get('/telemetry', 'bridge-telemetry'),

    /**
     * @param {any} payload
     */
    async sendCommand(payload) {
      const result = await safeFetchJson(
        joinUrl(baseUrl, '/command'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        },
        timeoutMs,
      );
      if (!result.ok) {
        return { status: 'simulated', source: 'fallback', label: 'bridge-command', error: shortError(result), data: null };
      }
      return { status: 'live', source: 'bridge', label: 'bridge-command', data: result.data };
    },

    /**
     * Subscribe to bridge telemetry over WebSocket when available.
     * Returns an unsubscribe function; failures resolve to a no-op.
     *
     * @param {(sample: any) => void} onSample
     */
    subscribeTelemetry(onSample) {
      try {
        const url = new URL(baseUrl);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.pathname = '/ws/telemetry';
        const socket = new WebSocket(url.toString());
        const handler = (event) => {
          try {
            const data = JSON.parse(event.data);
            onSample?.({ status: 'live', source: 'bridge', data });
          } catch {
            onSample?.({ status: 'live', source: 'bridge', data: event.data });
          }
        };
        socket.addEventListener('message', handler);
        socket.addEventListener('error', () => {
          onSample?.({ status: 'simulated', source: 'fallback', label: 'bridge-ws-error' });
        });
        return () => {
          try { socket.removeEventListener('message', handler); socket.close(); } catch { /* noop */ }
        };
      } catch {
        return () => {};
      }
    },
  };
}
