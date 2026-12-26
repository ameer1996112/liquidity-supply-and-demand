#!/usr/bin/env bash
set -euo pipefail

report=${1:?Expected an absolute evidence directory}
test "$(id -u)" -ne 0
test "$(ip -o link show | awk '{print $2}')" = "lo:"
ip -brief address show lo
export NEXT_TELEMETRY_DISABLED=1 npm_config_offline=true PIP_NO_INDEX=1
python --version
node --version

for zone in Asia/Jerusalem America/Los_Angeles; do
  TZ="$zone" python -m pytest -v tests/api/test_api_dashboard_summary.py \
    --junitxml="$report/api-${zone##*/}.xml"
done

cd frontend
./node_modules/.bin/vitest run --reporter=default --reporter=junit --outputFile.junit="$report/frontend.xml" \
  src/components/dashboard/AggregateBar.test.tsx \
  src/components/dashboard/SignalTable.test.tsx \
  src/components/layout/topBarTodayPnl.test.ts \
  src/components/prop-firm/consistencyLimit.test.tsx \
  preview/app/dashboard.test.tsx preview/app/decisions.test.tsx \
  preview/app/v3/lifecycle.test.ts preview/app/v3/inspector.test.tsx \
  preview/app/evaluation/account.test.ts preview/app/evaluation/cases.test.ts preview/app/evaluation/dashboard.test.tsx \
  preview/app/evaluation/comparison.test.ts \
  preview/app/lifecycle/replay.test.ts preview/app/lifecycle/dashboard.test.tsx \
  preview/app/unified/join.test.ts preview/app/unified/dashboard.test.tsx \
  preview/app/unified/report.test.ts preview/app/unified/costs.test.ts

./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/tsc --project preview/tsconfig.json --noEmit --incremental false
echo 'Both TypeScript checks passed.'
npm run build
# Every preview test, including ones added after the list above was written.
./node_modules/.bin/vitest run preview/app

# Exercise the same build and loopback-only startup command used locally.
sh preview/run.sh --port 3100 &
server=$!
trap 'if kill -0 "$server" 2>/dev/null; then kill "$server"; fi' EXIT
curl --silent --show-error --fail --retry-connrefused --retry 60 --retry-delay 2 --max-time 10 \
  --output /dev/null http://127.0.0.1:3100/
{
  echo '- TypeScript and production builds passed for the dashboard and isolated preview.'
  python ../.github/ci/check_preview.py "$report"
} | tee "$report/checks.txt"
(cd "$report" && sha256sum revision.txt checks.txt *.xml *.png \
  report-a12.json report-a13.json report-a14.json report-a15.json \
  report-c14.json report-e15.json report-h13.json \
  report-i13.json report-i14.json report-i15.json \
  comparison-a14.json comparison-a15.json comparison-e15.json comparison-i14.json comparison-i15.json > SHA256SUMS.txt)
