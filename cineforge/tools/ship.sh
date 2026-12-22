#!/bin/bash
# CineForge v20: one command from rendered parts to the delivered film, with the checks that used to be separate steps.
#   usage: tools/ship.sh PARTS_DIR SOUNDTRACK.wav|- OUT_PREFIX [PREVIOUS_MASTER.mp4 CUES.json]
#   PARTS_DIR   a tools/localrender.mjs output folder (s00.mp4, s01.mp4, ..., manifest.json) or verified artifact parts
#   SOUNDTRACK  the film's mix (tools/sfxmix*.py, score_*.py); "-" lays a silent track under the picture
# Writes OUT_PREFIX_master.mp4, OUT_PREFIX_phone.mp4 (send this one to the chat), OUT_PREFIX_sheet.jpg (16 frames across
# the film) and OUT_PREFIX_report.txt: parts and frame ranges, frame count against the manifest, black stretches, and with a
# previous master and the cue sheet the per-shot luma diff (catches a camera left inside geometry). Exit 1 if a check fails.
set -euo pipefail
P=${1:?parts dir}; WAV=${2:?soundtrack or -}; PRE=${3:?output prefix}; OLD=${4:-}; CUES=${5:-}
HERE=$(cd "$(dirname "$0")" && pwd); T0=$(date +%s); FAIL=0
REPORT="${PRE}_report.txt"; mkdir -p "$(dirname "$PRE")"; : > "$REPORT"
say() { echo "$@" | tee -a "$REPORT"; }
command -v ffmpeg >/dev/null || { echo "ffmpeg is not installed here: run ship.sh in the cloud workspace after staging the parts"; exit 2; }

say "== parts"
if [ -f "$P/manifest.json" ]; then
  python3 - "$P" >> "$REPORT" <<'EOF' || FAIL=1
import json, os, sys
P = sys.argv[1]; m = json.load(open(os.path.join(P, 'manifest.json'))); bad = 0
print(f"{m['film']} {m['preset']}  {m.get('frames')} frames  {m.get('msPerFrame')} ms/frame  GPU {m.get('gpu')}")
prev = None
for p in m['parts']:
    f = os.path.join(P, p['name']); ok = os.path.exists(f) and os.path.getsize(f) == p['size']
    gap = '' if prev is None or p['f0'] == prev or m['opts'].get('shots') else f'  GAP after frame {prev}'
    if not ok or gap: bad += 1
    print(f"  {p['name']}  frames {p['f0']}-{p['f1']}  {p['size'] / 1e6:.1f} MB  {'ok' if ok else 'MISSING OR WRONG SIZE'}{gap}")
    prev = p['f1']
if not m['ok']: print('  render did not finish:', m.get('error')); bad += 1
sys.exit(1 if bad else 0)
EOF
  cat "$REPORT" | tail -n +2
else say "(no manifest.json: parts not verified)"; fi

if [ "$WAV" = "-" ]; then
  : > "$P/list.txt"; for f in "$P"/s[0-9][0-9].mp4; do echo "file '$(cd "$(dirname "$f")" && pwd)/$(basename "$f")'" >> "$P/list.txt"; done
  DUR=0; for f in "$P"/s[0-9][0-9].mp4; do DUR=$(python3 -c "print($DUR + $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f"))"); done
  WAV="${PRE}_silence.wav"; ffmpeg -y -v error -f lavfi -i anullsrc=r=48000:cl=stereo -t "$DUR" "$WAV"
fi
say "== assemble"
bash "$HERE/finish_film.sh" "$P" "$WAV" "${PRE}_master.mp4" "${PRE}_phone.mp4" | tee -a "$REPORT"

say "== frames"
N=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "${PRE}_phone.mp4")
if [ -f "$P/manifest.json" ]; then
  WANT=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['frames'])" "$P/manifest.json")
  if [ "$N" = "$WANT" ]; then say "phone copy has $N frames (manifest $WANT): ok"; else say "phone copy has $N frames, manifest says $WANT: FAIL"; FAIL=1; fi
else say "phone copy has $N frames"; fi

say "== black stretches (planned ones around titles are fine; anything else is a camera inside geometry or a NaN)"
ffmpeg -v info -i "${PRE}_phone.mp4" -vf "blackdetect=d=0.1:pix_th=0.06" -an -f null - 2>&1 | grep -o "black_start:[^ ]* black_end:[^ ]* black_duration:[^ ]*" | tee -a "$REPORT" || say "none"

if [ -n "$OLD" ] && [ -n "$CUES" ]; then
  say "== per-shot luma against $(basename "$OLD")"
  python3 "$HERE/shotdiff.py" "${PRE}_master.mp4" "$OLD" "$CUES" | tee -a "$REPORT"
  grep -q "FLAT-DARK" "$REPORT" && FAIL=1 || true
fi

say "== contact sheet"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "${PRE}_phone.mp4")
ffmpeg -y -v error -i "${PRE}_phone.mp4" -vf "fps=16/$D,scale=480:-2,tile=4x4" -frames:v 1 -q:v 3 "${PRE}_sheet.jpg" && say "${PRE}_sheet.jpg"

say "== done in $(( $(date +%s) - T0 )) s  ->  ${PRE}_phone.mp4 ($(du -h "${PRE}_phone.mp4" | cut -f1))  $([ $FAIL = 0 ] && echo 'all checks passed' || echo 'CHECKS FAILED: read the report')"
exit $FAIL
