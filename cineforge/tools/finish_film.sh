#!/bin/bash
# Join the verified GPU parts, lay the soundtrack under them, write a master and a phone copy.
# usage: tools/finish_film.sh PARTS_DIR SOUNDTRACK.wav MASTER.mp4 PHONE.mp4
set -euo pipefail
P=$1; WAV=$2; MASTER=$3; PHONE=$4
: > "$P/list.txt"; for f in "$P"/s[0-9][0-9].mp4; do echo "file '$(realpath "$f")'" >> "$P/list.txt"; done
echo "parts: $(wc -l < "$P/list.txt")"
# v24: apad + -shortest = the picture sets the length (a mix a fraction of a frame short made -shortest drop the last frame)
ffmpeg -y -v error -f concat -safe 0 -i "$P/list.txt" -i "$WAV" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -af apad -shortest -movflags +faststart "${MASTER%.mp4}.tmp.mp4"
mv "${MASTER%.mp4}.tmp.mp4" "$MASTER"
ffmpeg -y -v error -i "$MASTER" -c:v libx264 -preset veryfast -crf 19 -maxrate 18M -bufsize 36M -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart "${PHONE%.mp4}.tmp.mp4"
mv "${PHONE%.mp4}.tmp.mp4" "$PHONE"
ffprobe -v error -count_frames -show_entries format=duration,size:stream=codec_name,width,height,nb_read_frames -of compact "$PHONE"
