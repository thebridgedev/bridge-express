#!/usr/bin/env bash
# test-install.sh — what CI's test-install.yml does, on this machine: the packed @nebulr-group/bridge-express installed
# into a fresh folder with Express 4 and with Express 5, its exports checked and a real app booted from it.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PACKAGE_DIR="$ROOT_DIR/bridge-express"

echo "==> Building and packing the library..."
cd "$PACKAGE_DIR"
npm run build
rm -f "$ROOT_DIR"/nebulr-group-bridge-express-*.tgz
npm pack --pack-destination "$ROOT_DIR" > /dev/null
TARBALL=$(ls "$ROOT_DIR"/nebulr-group-bridge-express-*.tgz | sort -V | tail -1)
echo "    Packed: $TARBALL"

for EXPRESS_VERSION in 4 5; do
  echo ""
  echo "==> Express $EXPRESS_VERSION"
  WORK=$(mktemp -d)
  trap 'rm -rf "$WORK"' EXIT
  cd "$WORK"
  npm init -y > /dev/null
  npm install "express@^${EXPRESS_VERSION}.0.0" --silent --no-audit --no-fund
  npm install "$TARBALL" --silent --no-audit --no-fund
  cp "$ROOT_DIR/.github/workflows/scripts/express-boot-smoke.js" .
  node express-boot-smoke.js
  echo "    PASS: Express $EXPRESS_VERSION"
  cd "$ROOT_DIR"
  rm -rf "$WORK"
  trap - EXIT
done

echo ""
echo "==> All install tests passed"
