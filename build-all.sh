#!/usr/bin/env bash
# Omega A17 — one-shot build, test, SDK package, and optional Termux APK forge.
set -euo pipefail

PATTERN="live"
APP_NAME="Omega A17"
APP_ID="ai.omega.a17"
APP_VERSION="1.0.0"
APP_CODE="1"
LIVE_URL="https://a17-b2d-spark.lovable.app"
LOCAL_PORT="8088"
WEB_DIR=""
SKIP_TESTS=0
SKIP_APK=0
INSTALL_TOOLCHAIN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --pattern) PATTERN="$2"; shift 2 ;;
    --name) APP_NAME="$2"; shift 2 ;;
    --id) APP_ID="$2"; shift 2 ;;
    --version) APP_VERSION="$2"; shift 2 ;;
    --code) APP_CODE="$2"; shift 2 ;;
    --url) LIVE_URL="$2"; shift 2 ;;
    --port) LOCAL_PORT="$2"; shift 2 ;;
    --web-dir) WEB_DIR="$2"; shift 2 ;;
    --install-toolchain) INSTALL_TOOLCHAIN=1; shift ;;
    --skip-tests) SKIP_TESTS=1; shift ;;
    --skip-apk) SKIP_APK=1; shift ;;
    *) echo "Unknown flag: $1" >&2; exit 1 ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_DIR="build/release-$STAMP"
mkdir -p "$OUT_DIR"

echo "[1/5] Checking required tools..."
command -v bun >/dev/null 2>&1 || { echo "Missing bun. Install it first." >&2; exit 1; }
command -v zip >/dev/null 2>&1 || { echo "Missing zip. Install it first." >&2; exit 1; }

echo "[2/5] Running unit tests..."
if [[ "$SKIP_TESTS" -eq 0 ]]; then
  bunx vitest run --maxWorkers=2 integration/omega-a17-sdk/sdk.test.js
else
  echo "  skipped (--skip-tests)"
fi

echo "[3/5] Building web app..."
bun run build

echo "[4/5] Packaging portable Omega A17 SDK..."
SDK_ZIP="$OUT_DIR/omega-a17-sdk-$APP_VERSION.zip"
zip -r "$SDK_ZIP" integration/omega-a17-sdk -x "*/node_modules/*" "*/.DS_Store"
echo "  SDK archive: $SDK_ZIP"

echo "[5/5] Building Android APK ($PATTERN)..."
if [[ "$SKIP_APK" -eq 1 ]]; then
  echo "  skipped (--skip-apk)"
else
  if [[ "$INSTALL_TOOLCHAIN" -eq 1 ]]; then
    ./scripts/forge/fetch-toolchain.sh
  fi
  for tool in aapt2 ecj d8 zipalign apksigner keytool; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "  Missing Android tool '$tool'. Re-run with --install-toolchain in Termux or pass --skip-apk." >&2
      exit 1
    fi
  done
  echo "  Android forge scripts are not included in this miniapp workspace."
  echo "  Copy build-all.sh and the SDK into the a17-b2d-spark repo to run the forge stage."
fi

echo "=== Checksums ==="
find "$OUT_DIR" -maxdepth 3 \( -name '*.zip' -o -name '*.apk' \) -exec sha256sum {} +
echo "[DONE] Release artifacts in $OUT_DIR"
