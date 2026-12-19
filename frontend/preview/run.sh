#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
if [ ! -x ./node_modules/.bin/next ]; then
  echo 'Install the locked frontend dependencies once with npm --prefix frontend ci from the repository root.' >&2
  exit 1
fi
usage() {
  echo 'Usage: sh frontend/preview/run.sh [--port PORT] (1–65535)' >&2
  exit 2
}

port=''
if [ "$#" -ne 0 ]; then
  [ "$#" -eq 2 ] || usage
  case "$1" in
    -p|--port) port=$2 ;;
    *) usage ;;
  esac
  case "$port" in
    ''|*[!0-9]*|??????*) usage ;;
  esac
  [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || usage
fi
export NEXT_TELEMETRY_DISABLED=1
export npm_config_offline=true
./node_modules/.bin/next build preview
if [ -z "$port" ]; then
  # The original dashboard may already own 3000. Probe by binding locally,
  # without sending a request to the application that is listening there.
  port=$(node <<'NODE'
const server = require('node:net').createServer();
server.once('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  server.listen(0, '127.0.0.1');
});
server.once('listening', () => {
  console.log(server.address().port);
  server.close();
});
server.listen(3000, '127.0.0.1');
NODE
  )
fi
echo "TradeOps synthetic dashboard · http://127.0.0.1:$port"
exec ./node_modules/.bin/next start preview --hostname 127.0.0.1 --port "$port"
