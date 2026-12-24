# RingWatch Android bridge (source skeleton)

This folder contains a Kotlin/Ktor source skeleton for a **separate Android application**. The browser PWA cannot call `com.sxr.sdk.ble.keepfit.aidl.IRemoteService`, read protected/bonded GATT data directly, or access vendor secrets. The native bridge owns AIDL lifecycle and auth; the PWA only renders explicit `VERIFIED`, `RAW_UNVERIFIED`, or `UNAVAILABLE` states.

## Status

- Skeleton only: not compiled, not signed, and not tested against the Anko/J09 hardware.
- `BridgeForegroundService.kt` is a foreground service with rebind handling and loopback Ktor endpoints.
- No metric is decoded. Raw GATT frames are wrapped as `RAW_UNVERIFIED`; vitals stay `UNAVAILABLE`.
- Bind the real vendor service, load credentials from Android Keystore/BuildConfig, and implement the vendor callback interface before use.

## Endpoints

- `GET /health` — bridge and AIDL state.
- `GET /telemetry` — latest provenance envelope.
- `POST /telemetry` — loopback ingest with bearer token (stub; wire to local storage/ingest.php).
- `GET /stream` — SSE placeholder for future verified events.

Bind Ktor to `127.0.0.1:8080` only. A PWA served from `https://` cannot fetch `http://127.0.0.1` because of mixed-content rules; test with the PWA served from `http://localhost`, an Android WebView with an explicit local origin, or a trusted HTTPS reverse proxy. Do not expose the bridge on `0.0.0.0`.

## Privacy

Never return `vid`, `appid`, `secret`, contacts, SMS, call state, phone MAC, or FTP credentials to the browser. Keep raw frames minimal, set retention limits, and require explicit user consent for any upload.
