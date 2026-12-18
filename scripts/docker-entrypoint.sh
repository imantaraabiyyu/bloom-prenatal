#!/bin/sh
# Entrypoint for the local dev container (Dockerfile.local).
set -e

# 1) Install dependencies into the node_modules named volume when it's empty
#    or package-lock.json changed since the last install. The volume keeps
#    Linux-built deps separate from your Mac's own node_modules.
LOCK_HASH="$(sha1sum package-lock.json | cut -d' ' -f1)"
if [ ! -f node_modules/.lock-hash ] || [ "$(cat node_modules/.lock-hash)" != "$LOCK_HASH" ]; then
  echo "[bloom] installing dependencies (npm ci)…"
  npm ci --no-audit --no-fund
  echo "$LOCK_HASH" > node_modules/.lock-hash
fi

# 2) Make http://127.0.0.1:54321 (the local Supabase API, published on the
#    Docker host by `supabase start`) reachable from inside this container
#    too. The browser already reaches it at that address; forwarding it here
#    means server routes use the exact same URL, so Supabase auth cookie
#    names match on both sides.
SUPABASE_HOST="${SUPABASE_HOST_GATEWAY:-host.docker.internal}"
socat TCP-LISTEN:54321,bind=127.0.0.1,fork,reuseaddr TCP:"$SUPABASE_HOST":54321 &

exec "$@"
