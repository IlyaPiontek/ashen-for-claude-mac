#!/bin/zsh
# GABRIEL · the logo, from the scene in films/logo to app/icon/icon.png. More words go to the engine, such as --spp 64 for a quick look.
set -e
I=${0:A:h}; ROOT=${I:h:h}
GAB_EARS=0 GABRIEL_FILM=logo $ROOT/gabriel still 0 --scale 2 --spp 512 "$@"
swift $I/cut.swift $ROOT/out/logo/still_0000.png $I/icon.png
echo "$I/icon.png"
