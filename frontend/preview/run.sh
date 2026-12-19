#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
./node_modules/.bin/next build preview
exec ./node_modules/.bin/next start preview --hostname 127.0.0.1 "$@"
