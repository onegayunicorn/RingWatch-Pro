export const METRIC_RULES = Object.freeze({
  heart_rate: { unit: 'bpm', min: 1, max: 300 },
  steps: { unit: 'steps', min: 0, max: 100000000 },
  sleep_duration: { unit: 'hours', min: 0, max: 48 },
  blood_oxygen: { unit: '%', min: 50, max: 100 },
  motion_intensity: { unit: 'm/s²', min: 0, max: 1000 },
  battery: { unit: '%', min: 0, max: 100 },
});
export const METRIC_IDS = new Set(Object.keys(METRIC_RULES));
export const QUALITY_IDS = new Set(['raw', 'vendor', 'vendor_processed', 'estimated', 'derived', 'manual']);

function validValue(metric, value, unit) {
  const rule = METRIC_RULES[metric];
  return Boolean(rule && rule.unit === unit && Number.isFinite(value) && value >= rule.min && value <= rule.max);
}
function validTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 && value < 8640000000000000;
  return typeof value === 'string' && value.length <= 80 && Number.isFinite(Date.parse(value));
}
function cleanText(value, maximum = 120) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, maximum) : '';
}
function sanitizeProvenance(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};
  for (const [key, maximum] of [['sensor', 80], ['characteristicUuid', 80], ['serviceUuid', 80], ['rawHex', 2048], ['firmware', 80]]) {
    const text = cleanText(value[key], maximum);
    if (text) result[key] = text;
  }
  return result;
}

export function sanitizeRecords(input) {
  if (!Array.isArray(input)) return [];
  const ids = new Set();
  return input.filter((record) => {
    if (!record || typeof record !== 'object') return false;
    if (!METRIC_IDS.has(record.metric) || !validValue(record.metric, record.value, record.unit)) return false;
    if (!validTimestamp(record.timestamp) || !QUALITY_IDS.has(record.quality)) return false;
    if (!cleanText(record.source)) return false;
    if (record.id !== undefined && (typeof record.id !== 'string' || !record.id || record.id.length > 80 || ids.has(record.id))) return false;
    if (typeof record.id === 'string') ids.add(record.id);
    return true;
  }).map((record, index) => ({
    id: typeof record.id === 'string' ? record.id : `rec_restored_${index}`,
    metric: record.metric, value: record.value, unit: record.unit, quality: record.quality,
    source: cleanText(record.source), timestamp: new Date(record.timestamp).toISOString(),
    provenance: sanitizeProvenance(record.provenance),
  })).slice(-500);
}

export function createRecord(metric, value, unit, quality, source, sequence, now = Date.now(), provenance = {}) {
  if (!METRIC_IDS.has(metric)) throw new Error('unsupported-metric');
  if (!validValue(metric, value, unit)) throw new Error('invalid-value');
  if (!QUALITY_IDS.has(quality)) throw new Error('invalid-quality');
  if (!cleanText(source)) throw new Error('invalid-source');
  if (!Number.isInteger(sequence) || sequence < 0 || !Number.isFinite(now) || !validTimestamp(now)) throw new Error('invalid-record-metadata');
  return {
    id: `rec_${now}_${sequence}`, metric, value, unit, quality,
    source: cleanText(source), timestamp: new Date(now).toISOString(), provenance: sanitizeProvenance(provenance),
  };
}

export function filterRecordsByRange(records, range, now = Date.now()) {
  if (!Array.isArray(records) || !Number.isFinite(now)) return [];
  const durations = { '7d': 7, '30d': 30, '90d': 90 };
  let cutoff;
  if (range === 'today') {
    const start = new Date(now); start.setHours(0, 0, 0, 0); cutoff = start.getTime();
  } else {
    const days = durations[range];
    if (!days) return [];
    cutoff = now - days * 86400000;
  }
  return records.filter((record) => {
    const timestamp = Date.parse(record?.timestamp);
    return Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= now + 300000;
  });
}

export function latestByMetric(records) {
  const latest = new Map();
  if (!Array.isArray(records)) return latest;
  records.forEach((record) => {
    const current = latest.get(record?.metric);
    if (!current || Date.parse(record.timestamp) >= Date.parse(current.timestamp)) latest.set(record.metric, record);
  });
  return latest;
}
