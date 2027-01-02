#!/usr/bin/env bash
# Switch the app on one port between dev and prod, by hand.
#
#   ./scripts/serve.sh dev    → Next.js dev server (hot reload; slower, for editing)
#   ./scripts/serve.sh prod   → production build + server (fast; no hot reload)
#
# The port is $PORT, or 3001 when it is not set. Runs in the foreground:
# Ctrl-C stops the server, then run the other mode to switch.
#
# It stops only what holds its own port, never other Next.js servers: this
# container also runs dev, work-item previews and the live area.
# The live deployed area starts with scripts/start-live.sh, not this.
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-prod}"
PORT="${PORT:-3001}"

echo "→ Stopping whatever is on port ${PORT}…"
# fuser, not lsof: lsof can't see `next start`'s renamed next-server child,
# which is the process that actually holds the port.
fuser -k "${PORT}/tcp" >/dev/null 2>&1 || true
sleep 2

case "${MODE}" in
  dev)
    echo "→ Starting DEV (hot reload) on 0.0.0.0:${PORT}…"
    exec npx next dev --hostname 0.0.0.0 --port "${PORT}"
    ;;
  prod)
    echo "→ Building production bundle…"
    npx next build
    echo "→ Starting PROD on 0.0.0.0:${PORT}…"
    # Use the logged-in `claude` CLI for Aisling assessments — this container has
    # no ANTHROPIC_API_KEY, so the SDK path would fail. (A real cloud deploy
    # would leave FORCE_CLI unset and set ANTHROPIC_API_KEY instead.)
    export FORCE_CLI=true
    exec npx next start --hostname 0.0.0.0 --port "${PORT}"
    ;;
  *)
    echo "Usage: $0 [dev|prod]" >&2
    exit 1
    ;;
esac
