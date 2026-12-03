#!/bin/bash
# Runs the end-to-end scenarios (tests/scenarios.js) in headless Chrome.
#
#   tools/run-e2e.sh
#
# Starts its own test server, opens the harness in headless Chrome, waits for
# the scenarios to finish (about half a minute) and prints the result.
# Exits 0 if everything passed.
set -u
cd "$(dirname "$0")/.."

PORT="${PORT:-8766}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="$(mktemp -d "${TMPDIR:-/tmp}/colonist-assist-e2e.XXXXXX")"

python3 tests/serve.py "$PORT" >/dev/null 2>&1 &
SERVER=$!
CHROME_PID=""
cleanup() {
  [ -n "$CHROME_PID" ] && kill "$CHROME_PID" 2>/dev/null
  kill "$SERVER" 2>/dev/null
  sleep 0.5
  rm -rf "$PROFILE"
}
trap cleanup EXIT

for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/tests/harness.html" && break
  sleep 0.3
done

"$CHROME" --headless=new --disable-gpu --no-first-run --no-default-browser-check \
  --user-data-dir="$PROFILE" --window-size=1300,900 \
  "http://127.0.0.1:$PORT/tests/harness.html?autorun=1" >/dev/null 2>&1 &
CHROME_PID=$!

RESULT=""
for _ in $(seq 1 120); do
  RESULT="$(curl -s "http://127.0.0.1:$PORT/__e2e-result")"
  [ -n "$RESULT" ] && break
  sleep 1
done

if [ -z "$RESULT" ]; then
  echo "No result after 2 minutes (did Chrome start?)"
  exit 2
fi
printf '%s\n' "$RESULT"
case "$RESULT" in
  "E2E PASS"*) exit 0 ;;
  *) exit 1 ;;
esac
