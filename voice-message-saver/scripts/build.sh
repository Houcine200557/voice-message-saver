#!/usr/bin/env bash
# Builds the zip that is uploaded to the Chrome Web Store (runtime files only).
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./manifest.json').version")
OUT="dist/voice-message-saver-${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"
zip -qrD "$OUT" manifest.json src icons _locales LICENSE
echo "Built $OUT"
unzip -l "$OUT" | tail -1
