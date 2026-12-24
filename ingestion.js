const MAX_RESPONSE = 16384;

export function normalizeEndpoint(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new Error('invalid-endpoint');
  const url = new URL(value.trim());
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('invalid-endpoint');
  if (url.username || url.password || url.search || url.hash) throw new Error('invalid-endpoint');
  if (!url.pathname.endsWith('/ingest.php')) throw new Error('invalid-endpoint');
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol === 'http:' && window.isSecureContext && !local) throw new Error('mixed-content');
  return url.href;
}

export async function postTelemetry({ endpoint, token, packet, signal }) {
  const url = normalizeEndpoint(endpoint);
  if (typeof token !== 'string' || token.length < 16 || token.length > 512) throw new Error('invalid-token');
  if (!packet || typeof packet !== 'object' || Array.isArray(packet)) throw new Error('invalid-packet');
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(packet),
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('timeout');
    throw new Error('network');
  }
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_RESPONSE) throw new Error('invalid-response');
  let result;
  try {
    const text = await response.text();
    if (text.length > MAX_RESPONSE) throw new Error('invalid-response');
    result = JSON.parse(text);
  } catch { throw new Error('invalid-response'); }
  if (!response.ok) {
    const error = new Error(typeof result?.error === 'string' ? result.error : `http-${response.status}`);
    error.status = response.status;
    error.detail = typeof result?.message === 'string' ? result.message.slice(0, 300) : '';
    throw error;
  }
  if (result?.status !== 'stored' || !Number.isInteger(result.id)) throw new Error('invalid-response');
  return result;
}

export function buildLivePacket(records, device = {}) {
  if (!Array.isArray(records) || !records.length) throw new Error('no-live-records');
  const latest = new Map();
  for (const record of records) {
    if (!record || typeof record.metric !== 'string' || !Number.isFinite(record.value) || !Number.isFinite(Date.parse(record.timestamp))) continue;
    const current = latest.get(record.metric);
    if (!current || Date.parse(record.timestamp) > Date.parse(current.timestamp)) latest.set(record.metric, record);
  }
  if (!latest.size) throw new Error('no-live-records');
  const value = (metric) => latest.get(metric)?.value ?? null;
  const motion = latest.get('motion_intensity');
  const motionG = motion ? motion.value / 9.80665 : null;
  const timestamps = [...latest.values()].map((record) => Date.parse(record.timestamp));
  const qualities = new Set([...latest.values()].map((record) => record.quality));
  return {
    event_time: new Date(Math.max(...timestamps)).toISOString(),
    source: device.name ? 'web_bluetooth' : 'phone_sensors',
    device_id: typeof device.id === 'string' ? device.id.slice(0, 128) : null,
    packet_id: crypto.randomUUID(),
    heart_rate_bpm: value('heart_rate'),
    spo2_percent: null,
    motion_g: motionG,
    battery_percent: value('battery'),
    steps: value('steps'),
    sleep_duration_hours: value('sleep_duration'),
    signal_quality: 'unknown',
    quality: qualities.size === 1 ? [...qualities][0] : 'mixed',
    provenance: [...latest.values()].map((record) => ({
      record_id: record.id,
      metric: record.metric,
      unit: record.unit,
      quality: record.quality,
      source: record.source,
      sensor: record.provenance?.sensor || null,
      characteristic_uuid: record.provenance?.characteristicUuid || null,
      raw_hex: record.provenance?.rawHex || null,
      firmware: record.provenance?.firmware || null,
    })),
    is_test_data: false,
  };
}

export function sanitizeTestPackets(input) {
  if (!Array.isArray(input)) return [];
  return input.filter((packet) => packet && typeof packet === 'object' && packet.is_test_data === true
    && typeof packet.packet_id === 'string' && packet.packet_id.length <= 128
    && typeof packet.event_time === 'string' && Number.isFinite(Date.parse(packet.event_time))
    && typeof packet.source === 'string' && packet.source.length <= 64).slice(-100);
}
