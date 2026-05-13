#!/usr/bin/env bash
set -euo pipefail

bun run --cwd apps/server dev &
server_pid=$!

bun run --cwd apps/web dev &
web_pid=$!

cleanup() {
  kill "$server_pid" "$web_pid" 2>/dev/null || true
}

trap cleanup EXIT

wait
