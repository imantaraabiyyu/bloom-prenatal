#!/bin/sh
# Vercel crons don't fire locally; usage: npm run cron:local -- reminders morning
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
