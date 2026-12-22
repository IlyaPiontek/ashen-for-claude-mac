#!/usr/bin/env bash
# Resilient shot render: retries render.mjs (chunked, resumable) until every chunk exists or 8 attempts are used.
#   usage: tools/runshot.sh <log> <render.mjs args...>     e.g. tools/runshot.sh /tmp/a.log --shots 0,1 --chunk 15
LOG=$1; shift
cd "$(dirname "$0")/.."
for attempt in 1 2 3 4 5 6 7 8; do
  rm -f scenes/ignition/out/shots/chunks/*.tmp.mp4
  if node tools/render.mjs scenes/ignition "$@" >> "$LOG" 2>&1; then echo "DONE $* (attempt $attempt)" >> "$LOG"; exit 0; fi
  echo "RETRY $* after exit $? (attempt $attempt)" >> "$LOG"; pkill -f "chrome.*--use-angle=swiftshader" -P $$ 2>/dev/null; sleep 5
done
echo "FAIL $*" >> "$LOG"; exit 1
