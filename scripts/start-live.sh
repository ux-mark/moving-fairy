#!/usr/bin/env bash
# Start moving-fairy's live deployed area: the production server, on the port
# Code Fairy gives it, serving the build the last promotion made.
#
# This is the area's start script. The container boots the area with it, and a
# promotion restarts the area through it. It never builds: the promotion's
# install step does (`npm ci && npx next build` in .fairy-release.json), so a
# container restart serves exactly what was last promoted and nothing changes
# without somebody pressing Promote.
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

if [ ! -f .next/BUILD_ID ]; then
  echo "start-live.sh: there is no production build to serve. A promotion builds it:" >&2
  echo "  press Promote on the live area in Code Fairy, whose install step builds it." >&2
  exit 1
fi

echo "→ Starting the production server on 0.0.0.0:${PORT}…"
export FORCE_CLI=true
exec npx next start --hostname 0.0.0.0 --port "${PORT}"
