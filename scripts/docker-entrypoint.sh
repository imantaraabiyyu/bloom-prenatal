#!/bin/sh
set -e

# Reinstall deps into the node_modules volume when package-lock.json changes.
LOCK_HASH="$(sha1sum package-lock.json | cut -d' ' -f1)"
if [ ! -f node_modules/.lock-hash ] || [ "$(cat node_modules/.lock-hash)" != "$LOCK_HASH" ]; then
  echo "[bloom] installing dependencies (npm ci)…"
  npm ci --no-audit --no-fund
  echo "$LOCK_HASH" > node_modules/.lock-hash
fi

# Forward 127.0.0.1:54321 to host Supabase so server and browser share one URL (cookie names).
SUPABASE_HOST="${SUPABASE_HOST_GATEWAY:-host.docker.internal}"
socat TCP-LISTEN:54321,bind=127.0.0.1,fork,reuseaddr TCP:"$SUPABASE_HOST":54321 &

exec "$@"
