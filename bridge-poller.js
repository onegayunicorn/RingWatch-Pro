const MAX_RESPONSE = 16384;
const ALLOWED_STATUSES = new Set(['VERIFIED', 'RAW_UNVERIFIED', 'UNAVAILABLE']);

export function normalizeBridgeUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new Error('invalid-endpoint');
  const url = new URL(value.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('invalid-endpoint');
  if (url.username || url.password || url.search || url.hash) throw new Error('invalid-endpoint');
  if (!['localhost', '127.0.0.1', '::1'].includes(url.hostname)) throw new Error('invalid-endpoint');
  if (url.protocol === 'http:' && window.isSecureContext) throw new Error('mixed-content');
  return url.href;
}

function finiteInteger(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validateBridgePacket(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-packet');
  if (value.schema_version !== '1.0.0') throw new Error('invalid-schema');
  if (typeof value.packet_id !== 'string' || value.packet_id.length < 8 || value.packet_id.length > 128) throw new Error('invalid-packet-id');
  if (!finiteInteger(value.captured_at_ms, 1, Number.MAX_SAFE_INTEGER)) throw new Error('invalid-timestamp');
  const awaiting = value.packet_id === 'init-0' && value.captured_at_ms === 0;
  if (value.mode !== 'live') throw new Error('invalid-mode');
  if (!value.gates || value.gates.simulated_data_allowed !== false || value.gates.verified_decoder !== false) throw new Error('invalid-gates');
  const gatt = value.gatt;
  if (!gatt || typeof gatt !== 'object' || Array.isArray(gatt)) throw new Error('invalid-gatt');
  if (gatt.direction !== 'notify') throw new Error('invalid-gatt');
  if (awaiting) {
    if (gatt.raw_hex != null || gatt.service_uuid != null || gatt.char_uuid != null) throw new Error('invalid-gatt');
  } else if (typeof gatt.raw_hex !== 'string' || !/^[0-9a-f]{2,512}$/i.test(gatt.raw_hex)
    || typeof gatt.service_uuid !== 'string' || gatt.service_uuid.length > 64
    || typeof gatt.char_uuid !== 'string' || gatt.char_uuid.length > 64) {
    throw new Error('invalid-gatt');
  }
  const metrics = value.metrics;
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) throw new Error('invalid-metrics');
  for (const key of ['heart_rate_bpm', 'spo2_pct', 'ecg_mv', 'eeg_index']) {
    const metric = metrics[key];
    if (!metric || metric.status !== 'UNAVAILABLE' || metric.value !== null) throw new Error('invalid-metric');
  }
  const state = ['DISCONNECTED', 'BINDING', 'CONNECTED', 'SERVICE_DIED'].includes(value.bridge_state) ? value.bridge_state : 'DISCONNECTED';
  return {
    packet_id: value.packet_id,
    captured_at_ms: value.captured_at_ms,
    bridge_state: state,
    last_error: typeof value.last_error === 'string' ? value.last_error.slice(0, 300) : null,
    service_uuid: typeof gatt.service_uuid === 'string' ? gatt.service_uuid : null,
    char_uuid: typeof gatt.char_uuid === 'string' ? gatt.char_uuid : null,
    raw_hex: typeof gatt.raw_hex === 'string' ? gatt.raw_hex : null,
  };
}

export function createBridgePoller({ endpoint, onState, onPacket, onError }) {
  let stopped = false;
  let timer = null;
  let controller = null;
  let backoff = 1000;
  let lastPacketId = null;

  function schedule(delay) {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, delay);
  }

  function fail(error) {
    const key = error.message === 'mixed-content' ? 'errors.bridgeMixedContent'
      : error.message === 'invalid-endpoint' ? 'errors.bridgeEndpoint'
        : error.message === 'timeout' ? 'errors.bridgeTimeout'
          : 'errors.bridgeNetwork';
    onState?.({ status: 'DISCONNECTED', bridgeState: 'DISCONNECTED', error: key });
    onError?.(key);
    backoff = Math.min(backoff * 2, 15000);
    schedule(backoff);
  }

  async function tick() {
    if (stopped) return;
    if (document.hidden) { schedule(2000); return; }
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const url = normalizeBridgeUrl(endpoint);
      const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: controller.signal });
      const text = await response.text();
      if (text.length > MAX_RESPONSE) throw new Error('invalid-packet');
      let payload;
      try { payload = JSON.parse(text); } catch { throw new Error('invalid-packet'); }
      const packet = validateBridgePacket(payload);
      if (!response.ok || packet.bridge_state !== 'CONNECTED') {
        onState?.({ status: 'DEGRADED', bridgeState: packet.bridge_state, error: packet.last_error });
        backoff = Math.min(Math.round(backoff * 1.5), 15000);
        schedule(backoff);
        return;
      }
      backoff = 1000;
      onState?.({ status: 'CONNECTED', bridgeState: packet.bridge_state, error: null });
      if (packet.packet_id !== lastPacketId) {
        lastPacketId = packet.packet_id;
        onPacket?.(packet);
      }
      if (packet.packet_id === 'init-0' || packet.captured_at_ms === 0) {
        onState?.({ status: 'AWAITING', bridgeState: packet.bridge_state, error: null });
      }
      schedule(1000);
    } catch (error) {
      fail(error.name === 'AbortError' ? new Error('timeout') : error);
    } finally {
      clearTimeout(timeout);
      controller = null;
    }
  }

  const onVisibility = () => { if (!document.hidden && !stopped) schedule(0); };
  document.addEventListener('visibilitychange', onVisibility);
  schedule(0);
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
