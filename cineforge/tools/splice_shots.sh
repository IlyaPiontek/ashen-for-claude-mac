#!/bin/bash
# Splice re-rendered shots into a finished master without re-rendering the film (CineForge v13b/v14).
# usage: tools/splice_shots.sh MASTER.mp4 OUT.mp4 FIXDIR FPS F0 [F0 ...]
#   FIXDIR/k_<F0>.mp4 is a shot re-rendered from frame F0 (the "Render fixes (GPU)" button names its parts by frame range).
# A streaming overlay at each start time (trim+concat buffers the whole film and ran out of memory). Audio is copied.
set -euo pipefail
M=$1; OUT=$2; FIX=$3; FPS=$4; shift 4
IN=(-i "$M"); FC=""; LAST="0:v"; n=1
for F0 in "$@"; do
  T=$(python3 -c "print($F0/$FPS)"); IN+=(-i "$FIX/k_$F0.mp4")
  FC+="[$n:v]setpts=PTS-STARTPTS+$T/TB[s$n];[$LAST][s$n]overlay=eof_action=pass[o$n];"; LAST="o$n"; n=$((n+1))
done
FC+="[$LAST]format=yuv420p[v]"
ffmpeg -y -v error "${IN[@]}" -filter_complex "$FC" -map "[v]" -map 0:a? -c:v libx264 -preset veryfast -crf 14 -c:a copy -movflags +faststart "${OUT%.mp4}.tmp.mp4"
mv "${OUT%.mp4}.tmp.mp4" "$OUT"
ffprobe -v error -count_frames -show_entries format=duration,size:stream=codec_name,nb_read_frames -of compact "$OUT"
