# Omega A17 SDK roadmap

## Completed

- [x] Portable `integration/omega-a17-sdk/` package committed as `6e8588b`
- [x] AI skill guide, integration prompt, README, and package metadata
- [x] Bridge, inference, transport, and prompt helper modules
- [x] Driver registry plus bridge, inference, and storage drivers
- [x] Opt-in sensor hub and browser sensor adapters
- [x] Bootstrap helper and plain web app example
- [x] Contract tests for driver lifecycle, role-safe prompts, and offline fallbacks
- [x] One-shot `build-all.sh` for tests, web build, SDK ZIP, and optional APK forge

## Remaining

- [ ] Run final browser verification on the deployed Lovable app
- [ ] Run the Android forge on a real device and verify with `apksigner`
- [ ] Back up the Forge signing keystore off-device
- [ ] Test opt-in sensors on a real phone
- [ ] Publish a packaged SDK ZIP from the target repository's Files panel

## Port map

- `8787` — local B2D bridge API and telemetry WebSocket
- `8080` — local llama.cpp inference server
- `8088` — offline APK loopback server

## Usage

```bash
# Tests, web build, and SDK ZIP (no APK)
bash scripts/build-all.sh --skip-apk

# Live APK on a device with Termux tooling
bash scripts/build-all.sh --install-toolchain --pattern live

# Offline APK with a static web export
bash scripts/build-all.sh --pattern offline --web-dir ./static-dist --port 8088
```

No personal device or network identifiers belong in this package.
