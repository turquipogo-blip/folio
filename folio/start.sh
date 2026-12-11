#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "==> Folio — install & démarrage"
if [[ ! -d node_modules || ! -f node_modules/vite/package.json ]]; then
  echo "==> npm install --legacy-peer-deps"
  npm install --legacy-peer-deps --no-audit --no-fund
fi

echo "==> npm run dev (http://localhost:5173)"
npm run dev -- --host 0.0.0.0 --port 5173
