#!/usr/bin/env bash
# Start moving-fairy's live deployed area: a production build, then the
# production server, on the port Code Fairy gives it.
#
# This is the area's start script. The container boots the area with it, and a
# promotion restarts the area through it. It builds on every start, so a
# restart after a promotion always serves the code that was promoted.
#
# It stops nothing. Code Fairy stops the area's previous process before it runs
# this; killing anything else here would take down dev, work-item previews or
# another repo's server.
#
# Aisling runs through the container's logged-in `claude` CLI (FORCE_CLI), so
# no Anthropic API key is needed. See isCliMode() in src/lib/claude-cli.ts.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${PORT:-}" ]; then
  echo "start-live.sh: PORT is not set. Code Fairy sets it from the area's port." >&2
  exit 1
fi

echo "→ Building the production bundle…"
npx next build

echo "→ Starting the production server on 0.0.0.0:${PORT}…"
export FORCE_CLI=true
exec npx next start --hostname 0.0.0.0 --port "${PORT}"
