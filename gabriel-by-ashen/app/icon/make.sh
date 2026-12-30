#!/bin/zsh
# The icon, from the scene emblem.cpp beside this to app/Gabriel.icns. More words go to the engine, such as --spp 64 for a quick look.
set -e
I=${0:A:h}; ROOT=${I:h:h}; T=$ROOT/engine/trace; S=$(mktemp -d)
mkdir -p $T/films/emblem; cp $I/emblem.cpp $T/films/emblem/emblem.cpp
trap "rm -rf $T/films/emblem $S" EXIT
GAB_EARS=0 GABRIEL_FILM=emblem $T/gabriel still 0 --scale 2 --spp 512 "$@"
swift $I/cut.swift $T/out/emblem/still_0000.png $S/icon.png
mkdir $S/G.iconset
for n in 16 32 128 256 512; do
  sips -z $n $n $S/icon.png --out $S/G.iconset/icon_${n}x$n.png > /dev/null
  sips -z $((2*n)) $((2*n)) $S/icon.png --out $S/G.iconset/icon_${n}x$n@2x.png > /dev/null
done
iconutil -c icns $S/G.iconset -o $ROOT/app/Gabriel.icns
cp $S/icon.png /tmp/gabriel-icon.png
echo $ROOT/app/Gabriel.icns
