#!/bin/bash
# CineForge v21: run a Chrome-launching tool in the cloud workspace with at most TWO Chromes at once (two lock slots), so
# several workers can check their parts in parallel without the memory cgroup killing a render (FAILURE_MODES 18, 40).
#   tools/cloudchrome.sh node tools/variants.mjs scenes/siyalab --q "part=room" --t 0.5,1.5 --w 540 --h 960 --out /tmp/x
# On the Mac (GPU) it just runs the command.
if [ "$(uname)" = "Darwin" ]; then exec "$@"; fi
while true; do
  for s in 1 2; do
    exec 9>/tmp/cf_chrome_$s.lock
    if flock -n 9; then "$@"; rc=$?; flock -u 9; exit $rc; fi
  done
  sleep 2
done
