#!/bin/sh
# Vercel crons don't fire locally — trigger one by hand against the dev
# server (http://localhost:3000) using the CRON_SECRET from .env.docker.
#
#   npm run cron:local -- reminders morning
#   npm run cron:local -- career
set -e
cd "$(dirname "$0")/.."

NAME="${1:-}"
KIND="${2:-}"
if [ -z "$NAME" ]; then
  echo "Usage: npm run cron:local -- <reminders|career> [kind]" >&2
  exit 1
fi

SECRET="$(grep '^CRON_SECRET=' .env.docker 2>/dev/null | cut -d= -f2-)"
URL="http://localhost:3000/api/cron/$NAME"
[ -n "$KIND" ] && URL="$URL?kind=$KIND"

curl -sS -H "Authorization: Bearer $SECRET" "$URL"
echo
