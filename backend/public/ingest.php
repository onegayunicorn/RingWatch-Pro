<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
    exit;
}

$allowedOrigin = getenv('TELEMETRY_ALLOWED_ORIGIN') ?: '';
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    if ($allowedOrigin === '' || !hash_equals($allowedOrigin, $origin)) {
        respond(403, ['error' => 'origin_not_allowed']);
    }
    header('Access-Control-Allow-Origin: ' . $allowedOrigin);
    header('Vary: Origin');
}
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Authorization, Content-Type');
header('Access-Control-Max-Age: 600');

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($method !== 'POST') {
    header('Allow: POST, OPTIONS');
    respond(405, ['error' => 'method_not_allowed']);
}

$expectedToken = getenv('TELEMETRY_API_TOKEN');
if (!$expectedToken) respond(503, ['error' => 'server_not_configured']);
$authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
if (!preg_match('/^Bearer\s+(.+)$/i', $authorization, $matches)) {
    respond(401, ['error' => 'missing_bearer_token']);
}
if (!hash_equals($expectedToken, trim($matches[1]))) {
    respond(401, ['error' => 'invalid_bearer_token']);
}

$contentLength = (int)($_SERVER['CONTENT_LENGTH'] ?? 0);
if ($contentLength > 16384) respond(413, ['error' => 'payload_too_large']);
$raw = file_get_contents('php://input', false, null, 0, 16385);
if ($raw === false || strlen($raw) > 16384) respond(413, ['error' => 'payload_too_large']);
try {
    $data = json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
} catch (JsonException) {
    respond(400, ['error' => 'invalid_json']);
}
if (!is_array($data)) respond(400, ['error' => 'invalid_json']);

if (array_key_exists('schema_version', $data)) {
    if ($data['schema_version'] !== '1.0.0') {
        respond(422, ['error' => 'invalid_schema', 'message' => 'Unsupported schema version']);
    }
    $gates = $data['gates'] ?? null;
    if (!is_array($gates) || ($gates['simulated_data_allowed'] ?? null) !== false || ($gates['verified_decoder'] ?? null) !== false) {
        respond(403, ['error' => 'policy_violation', 'message' => 'Unverified bridge envelopes must disable simulation and decoding']);
    }
    if (($data['mode'] ?? null) !== 'live') {
        respond(422, ['error' => 'invalid_schema', 'message' => 'Bridge mode must be live']);
    }
    $captured = $data['captured_at_ms'] ?? null;
    if (!is_int($captured) || $captured < 1 || $captured > PHP_INT_MAX) {
        respond(422, ['error' => 'invalid_field', 'message' => 'captured_at_ms is invalid']);
    }
    $idle = ($data['packet_id'] ?? null) === 'init-0' && $captured === 0;
    if ($idle) respond(202, ['status' => 'ignored', 'reason' => 'no_frame_yet']);
    $metrics = $data['metrics'] ?? null;
    if (!is_array($metrics)) respond(422, ['error' => 'invalid_schema', 'message' => 'metrics are required']);
    foreach (['heart_rate_bpm', 'spo2_pct', 'ecg_mv', 'eeg_index'] as $metricKey) {
        $metric = $metrics[$metricKey] ?? null;
        if (!is_array($metric) || ($metric['status'] ?? null) !== 'UNAVAILABLE' || ($metric['value'] ?? 'missing') !== null) {
            respond(422, ['error' => 'policy_violation', 'message' => "{$metricKey} must be UNAVAILABLE"]);
        }
    }
    $gatt = $data['gatt'] ?? null;
    if (!is_array($gatt) || ($gatt['direction'] ?? null) !== 'notify'
        || !is_string($gatt['raw_hex'] ?? null) || !preg_match('/^[0-9a-fA-F]{2,512}$/', $gatt['raw_hex'])
        || !is_string($gatt['service_uuid'] ?? null) || strlen($gatt['service_uuid']) > 64
        || !is_string($gatt['char_uuid'] ?? null) || strlen($gatt['char_uuid']) > 64) {
        respond(422, ['error' => 'invalid_field', 'message' => 'gatt evidence is invalid']);
    }
    $sourceInfo = $data['source'] ?? null;
    $bridgeName = is_array($sourceInfo) && is_string($sourceInfo['bridge'] ?? null) ? $sourceInfo['bridge'] : 'android-bridge';
    $deviceName = is_array($sourceInfo) && is_string($sourceInfo['device_name'] ?? null) ? $sourceInfo['device_name'] : null;
    $data = [
        'event_time' => (new DateTimeImmutable('@' . intdiv($captured, 1000)))->setTimezone(new DateTimeZone('UTC'))->format(DateTimeInterface::ATOM),
        'source' => 'android_bridge_raw',
        'device_id' => $deviceName,
        'packet_id' => $data['packet_id'] ?? null,
        'heart_rate_bpm' => null,
        'spo2_percent' => null,
        'motion_g' => null,
        'battery_percent' => null,
        'steps' => null,
        'sleep_duration_hours' => null,
        'rssi_dbm' => null,
        'signal_quality' => 'unknown',
        'quality' => 'raw',
        'provenance' => [[
            'record_id' => $bridgeName,
            'metric' => 'raw_gatt',
            'unit' => 'hex',
            'quality' => 'raw',
            'source' => 'aidl+gatt',
            'sensor' => $gatt['service_uuid'],
            'characteristic_uuid' => $gatt['char_uuid'],
            'raw_hex' => $gatt['raw_hex'],
            'firmware' => null,
        ]],
        'is_test_data' => false,
    ];
}

function optionalNumber(array $data, string $key): ?float {
    if (!array_key_exists($key, $data) || $data[$key] === null) return null;
    if (!is_int($data[$key]) && !is_float($data[$key])) {
        throw new InvalidArgumentException("{$key} must be a number or null");
    }
    $value = (float)$data[$key];
    if (!is_finite($value)) throw new InvalidArgumentException("{$key} must be finite");
    return $value;
}

function bounded(?float $value, string $key, float $min, float $max): ?float {
    if ($value !== null && ($value < $min || $value > $max)) {
        throw new InvalidArgumentException("{$key} is outside the accepted range");
    }
    return $value;
}

function optionalText(array $data, string $key, int $maxLength): ?string {
    $value = $data[$key] ?? null;
    if ($value === null) return null;
    if (!is_string($value) || $value === '' || strlen($value) > $maxLength) {
        throw new InvalidArgumentException("{$key} is invalid");
    }
    return $value;
}

try {
    $source = $data['source'] ?? null;
    if (!is_string($source) || !preg_match('/^[a-zA-Z0-9_.:-]{1,64}$/', $source)) {
        throw new InvalidArgumentException('source is invalid');
    }
    $eventTime = $data['event_time'] ?? null;
    if (!is_string($eventTime) || strlen($eventTime) > 80) {
        throw new InvalidArgumentException('event_time is invalid');
    }
    try {
        $eventTime = (new DateTimeImmutable($eventTime))->format(DateTimeInterface::ATOM);
    } catch (Exception) {
        throw new InvalidArgumentException('event_time is invalid');
    }
    $deviceId = optionalText($data, 'device_id', 128);
    $packetId = optionalText($data, 'packet_id', 128);
    if ($packetId === null) throw new InvalidArgumentException('packet_id is required');
    $hr = bounded(optionalNumber($data, 'heart_rate_bpm'), 'heart_rate_bpm', 20, 250);
    $spo2 = bounded(optionalNumber($data, 'spo2_percent'), 'spo2_percent', 50, 100);
    $motion = bounded(optionalNumber($data, 'motion_g'), 'motion_g', 0, 100);
    $battery = bounded(optionalNumber($data, 'battery_percent'), 'battery_percent', 0, 100);
    $stepsValue = optionalNumber($data, 'steps');
    $steps = bounded($stepsValue, 'steps', 0, 100000000);
    $sleep = bounded(optionalNumber($data, 'sleep_duration_hours'), 'sleep_duration_hours', 0, 48);
    $rssiValue = bounded(optionalNumber($data, 'rssi_dbm'), 'rssi_dbm', -150, 0);
    $quality = $data['quality'] ?? 'manual';
    if (!in_array($quality, ['raw', 'vendor', 'vendor_processed', 'estimated', 'derived', 'manual', 'mixed'], true)) {
        throw new InvalidArgumentException('quality is invalid');
    }
    $signalQuality = $data['signal_quality'] ?? 'unknown';
    if (!in_array($signalQuality, ['good', 'fair', 'poor', 'unknown'], true)) {
        throw new InvalidArgumentException('signal_quality is invalid');
    }
    if (!array_key_exists('is_test_data', $data) || !is_bool($data['is_test_data'])) {
        throw new InvalidArgumentException('is_test_data must be boolean');
    }
    $isTestData = $data['is_test_data'] ? 1 : 0;
    if ($source === 'integration_test' && !$isTestData) {
        throw new InvalidArgumentException('integration_test must be marked as test data');
    }
    $provenance = null;
    if (array_key_exists('provenance', $data)) {
        if (!is_array($data['provenance']) || count($data['provenance']) > 50) {
            throw new InvalidArgumentException('provenance is invalid');
        }
        $clean = [];
        foreach ($data['provenance'] as $item) {
            if (!is_array($item)) throw new InvalidArgumentException('provenance is invalid');
            $entry = [];
            foreach (['record_id', 'metric', 'unit', 'quality', 'source', 'sensor', 'characteristic_uuid', 'raw_hex', 'firmware'] as $field) {
                $value = $item[$field] ?? null;
                if ($value !== null && (!is_string($value) || strlen($value) > 512)) {
                    throw new InvalidArgumentException('provenance is invalid');
                }
                $entry[$field] = $value;
            }
            $clean[] = $entry;
        }
        $provenance = json_encode($clean, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    $dbPath = getenv('TELEMETRY_DB') ?: dirname(__DIR__) . '/var/telemetry.sqlite';
    if (!is_file($dbPath)) respond(503, ['error' => 'database_not_initialized']);
    $pdo = new PDO('sqlite:' . $dbPath, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 3000;');
    $stmt = $pdo->prepare(<<<'SQL'
INSERT INTO telemetry (
    event_time, received_at, source, device_id, packet_id,
    heart_rate_bpm, spo2_percent, motion_g, battery_percent, steps,
    sleep_duration_hours, rssi_dbm, signal_quality, quality, provenance_json, is_test_data
) VALUES (
    :event_time, :received_at, :source, :device_id, :packet_id,
    :heart_rate_bpm, :spo2_percent, :motion_g, :battery_percent, :steps,
    :sleep_duration_hours, :rssi_dbm, :signal_quality, :quality, :provenance_json, :is_test_data
) ON CONFLICT(source, packet_id) DO NOTHING
SQL);
    $stmt->execute([
        ':event_time' => $eventTime,
        ':received_at' => (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM),
        ':source' => $source, ':device_id' => $deviceId, ':packet_id' => $packetId,
        ':heart_rate_bpm' => $hr, ':spo2_percent' => $spo2, ':motion_g' => $motion,
        ':battery_percent' => $battery, ':steps' => $steps === null ? null : (int)$steps,
        ':sleep_duration_hours' => $sleep, ':rssi_dbm' => $rssiValue === null ? null : (int)round($rssiValue),
        ':signal_quality' => $signalQuality, ':quality' => $quality, ':provenance_json' => $provenance, ':is_test_data' => $isTestData,
    ]);
    $duplicate = $stmt->rowCount() === 0;
    $id = (int)$pdo->lastInsertId();
    if ($duplicate) {
        $lookup = $pdo->prepare('SELECT * FROM telemetry WHERE source = ? AND packet_id = ?');
        $lookup->execute([$source, $packetId]);
        $existing = $lookup->fetch();
        if (!$existing) respond(409, ['error' => 'packet_conflict']);
        $samePayload = $existing['event_time'] === $eventTime
            && (float)$existing['heart_rate_bpm'] === (float)$hr
            && (int)$existing['is_test_data'] === $isTestData;
        if (!$samePayload) respond(409, ['error' => 'packet_conflict']);
        respond(200, ['status' => 'stored', 'id' => (int)$existing['id'], 'is_test_data' => (bool)$existing['is_test_data'], 'duplicate' => true]);
    }
    respond(201, ['status' => 'stored', 'id' => $id, 'is_test_data' => (bool)$isTestData, 'duplicate' => false]);
} catch (InvalidArgumentException $e) {
    respond(422, ['error' => 'invalid_field', 'message' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('Telemetry ingest failure: ' . $e->getMessage());
    respond(500, ['error' => 'internal_error']);
}
