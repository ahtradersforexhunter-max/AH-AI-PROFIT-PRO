#!/usr/bin/env bash
set -euo pipefail

# Build AH TRADING Android APK (com.ahtraders.ahtrading)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v java >/dev/null 2>&1; then
  echo "Java JDK 17+ is required to compile the APK locally."
  echo "Tip: Open this /android-apk folder in Android Studio -> Build -> Build APK(s),"
  echo "or use PWABuilder.com with manifest: https://ais-pre-wqdslayysk3yuqjkwreg6r-249258541100.asia-southeast1.run.app/manifest.webmanifest"
  exit 1
fi

if command -v gradle >/dev/null 2>&1; then
  gradle assembleDebug
  echo "APK generated at: android-apk/app/build/outputs/apk/debug/AH-TRADING-debug.apk"
else
  npx @bubblewrap/cli build
fi
