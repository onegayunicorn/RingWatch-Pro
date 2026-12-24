# RingWatch Pro ingestion service

Optional PHP 8.4 + SQLite backend. This service is **not executed by the PWA**. It stores decoded, normalized packets only; it does not connect to BLE, EEG, or HostPilot.

## Run locally

Requirements: PHP 8.4 with `pdo_sqlite`, and a trusted HTTPS reverse proxy for browser clients on another device.

```bash
cd backend
export TELEMETRY_API_TOKEN="$(php -r 'echo bin2hex(random_bytes(32));')"
export TELEMETRY_ALLOWED_ORIGIN="https://your-pwa-host.example"
php bin/init-db.php
php -S 127.0.0.1:84 -t public
```

`127.0.0.1` means the computer running PHP. A phone cannot reach a desktop server through that address. For a LAN test, use the desktop's actual LAN address and an HTTPS reverse proxy; do not expose PHP's development server to the internet. Plain HTTP LAN endpoints are blocked when the PWA itself is served over HTTPS, except for browser-recognized localhost.

Keep `var/telemetry.sqlite` outside `public/`, restrict filesystem access, encrypt backups, set retention/deletion procedures, and rotate the bearer token. A token embedded in a public browser client is visible to its users; production deployments need per-user/per-device credential issuance rather than one shared long-lived token.

## Verify without hardware

Use the same environment token in a second terminal:

```bash
curl -i http://127.0.0.1:84/ingest.php \
  -H "Authorization: Bearer YOUR_LOCAL_TEST_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event_time":"2026-12-24T12:00:00Z","source":"integration_test","device_id":"test-client","packet_id":"test-001","heart_rate_bpm":72,"signal_quality":"unknown","quality":"manual","is_test_data":true}'
```

Expected: HTTP 201 and `{"status":"stored",...,"is_test_data":true}`. Repeating the same source/packet ID is idempotent and returns the existing row. Check SQLite locally:

```bash
sqlite3 var/telemetry.sqlite 'SELECT id, source, heart_rate_bpm, is_test_data FROM telemetry;'
```

## Hardware boundary

Only send values decoded from an identified characteristic with a documented packet format. Leave unsupported fields null. Standard BLE Heart Rate Measurement is device-processed heart rate, not raw PPG. Do not infer HRV from one heart-rate value. EEG indices require a separate verified adapter with device/model, preprocessing, calibration, and signal-quality provenance.

Test packets are always labeled `is_test_data: true` and never appear as live device readings in the PWA.
