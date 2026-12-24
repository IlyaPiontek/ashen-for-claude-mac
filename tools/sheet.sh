#!/bin/zsh
# contact sheet: tools/sheet.sh out.jpg columns width image...
o=$1; c=$2; w=$3; shift 3; n=$#; r=$(( (n + c - 1) / c )); in=(); for f in "$@"; do in+=(-i $f); done
ffmpeg -v error -y $in -filter_complex "$(for i in {0..$((n-1))}; do printf '[%d]scale=%d:-2[s%d];' $i $w $i; done)$(for i in {0..$((n-1))}; do printf '[s%d]' $i; done)xstack=inputs=${n}:grid=${c}x${r}:fill=black" -q:v 3 $o
