#!/usr/bin/env bash
# Join the rendered shots of a scene, add the synthesized soundtrack, write the final film.
#   usage: tools/assemble.sh scenes/ignition [output.mp4]
set -euo pipefail
SCENE=${1:?scene dir}
OUTDIR="$SCENE/out"
FINAL=${2:-$OUTDIR/film.mp4}
LIST="$OUTDIR/shots.txt"
: > "$LIST"
for f in $(ls "$OUTDIR"/shots/[0-9][0-9]_*.mp4 | grep -v '\.tmp\.mp4$' | sort); do
  echo "file '$(realpath "$f")'" >> "$LIST"
done
echo "joining $(wc -l < "$LIST") shots"
AUDIO=${AUDIO:-audio.py}
if [ "$AUDIO" = "sfxmix.py" ]; then python3 "$(dirname "$0")/sfxmix.py" "$OUTDIR/cues.json" "$OUTDIR/soundtrack.wav" "${SFX_DIR:-$(dirname "$0")/../sounds}"; else python3 "$(dirname "$0")/audio.py" "$OUTDIR/cues.json" "$OUTDIR/soundtrack.wav"; fi
ffmpeg -y -v error -f concat -safe 0 -i "$LIST" -i "$OUTDIR/soundtrack.wav" \
  -map 0:v -map 1:a -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -r 30 \
  -c:a aac -b:a 256k -shortest -movflags +faststart "$FINAL.tmp.mp4"
mv "$FINAL.tmp.mp4" "$FINAL"
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,nb_frames -of compact "$FINAL"
