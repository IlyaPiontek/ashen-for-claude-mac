#!/bin/zsh
# Two films of the same scene, one above the other, lined up on the moment that matters.
#   tools/compare.sh out.mp4 ABOVE from frames hit "label" BELOW hit "label" [width]
# ABOVE is a film or a folder of numbered pictures. `from` is the first frame of the scene in it, `frames` how many there are, `hit` the
# frame of the scene in which it happens. BELOW is the longer one and brings the sound. The upper picture waits for the lower one on its
# first frame and rests on its last. Its label then says so, or it would look as if the video had stopped. Two empty labels: no labels.
set -e
ROOT=${0:A:h:h}
[[ $# -lt 9 ]] && { sed -n 2,6p $0; exit 1; }
out=$1; a=$2; from=$3; n=$4; ha=$5; la=$6; b=$7; hb=$8; lb=$9; W=${10:-1920}; H=$(( W * 9 / 16 / 2 * 2 )); T=$(mktemp -d)
wait_=$(( hb - ha )); total=$(ffprobe -v error -select_streams v -count_packets -show_entries stream=nb_read_packets -of csv=p=0 $b); rest=$(( total - wait_ - n ))
(( wait_ < 0 || rest < 0 )) && { echo "the lower film is too short"; exit 1; }
if [[ -n $la$lb ]]; then $ROOT/gabriel tag $la $T/a.png; $ROOT/gabriel tag "$la · the end" $T/e.png; $ROOT/gabriel tag $lb $T/b.png; fi
if [[ -d $a ]]; then in=(-framerate 24 -start_number $from -i "$a/%04d.jpg"); cut="trim=end_frame=$n"; else in=(-i $a); cut="trim=start_frame=$from:end_frame=$(( from + n ))"; fi
k=$(( W / 1920. )); m=$(( W * 36 / 1920 )); end=$(( wait_ + n ))
tags=(-i $T/a.png -i $T/b.png -i $T/e.png); stack="
[2:v]scale=iw*${k}:-1[ta];[3:v]scale=iw*${k}:-1[tb];[4:v]scale=iw*${k}:-1[te];
[a][ta]overlay=x=${m}:y=H-h-${m}:enable='lt(n,${end})'[a1];[a1][te]overlay=x=${m}:y=H-h-${m}:enable='gte(n,${end})'[A];[b][tb]overlay=x=${m}:y=H-h-${m}[B];[A][B]vstack,format=yuv420p[v]"
[[ -z $la$lb ]] && tags=() && stack="[a][b]vstack,format=yuv420p[v]"
ffmpeg -v error -y $in -i $b $tags -filter_complex "
[0:v]${cut},setpts=N/24/TB,fps=24,scale=${W}:${H}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,tpad=start=${wait_}:start_mode=clone:stop=${rest}:stop_mode=clone[a];
[1:v]fps=24,scale=${W}:${H}:flags=lanczos,setsar=1[b];
$stack" \
  -map "[v]" -map "1:a?" -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a copy -movflags +faststart $out
rm -r $T
echo "$out · $total frames, the upper film starts after $wait_ and rests for $rest"
