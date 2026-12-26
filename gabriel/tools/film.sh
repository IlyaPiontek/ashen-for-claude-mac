#!/bin/zsh
# GABRIEL · the whole way to a film in one command, for people and for the buttons in the app.
#   ./gabriel film state                          how many frames there are, and whether they show the scene as it is now
#   ./gabriel film preview [--keep]               half size, in minutes
#   ./gabriel film final [--fresh | --keep]       full size. Draws the preview first when there is none for this scene
# It goes on where it was stopped. Frames of an older scene are thrown away for a preview. For the final film it ends with 3
# instead, because they may be hours of work: --fresh throws them away, --keep goes on with them.
set -e
ROOT=${0:A:h:h}; FILM=${GABRIEL_FILM:-stubborn-egg}; O=$ROOT/out/$FILM; KIND=$1; HOW=$2
now() { (cd $ROOT; cat engine/*.(h|mm) engine/shaders/*(.) films/kitchen/*(.) films/$FILM/*(.) | shasum | cut -c1-40); }
frames() { local f=($1/light/*.gbl(N)); print $#f; }
state() {  # none, same, done (same, and the film is made of them), or other
  (( $(frames $1) )) || { print none; return; }
  [[ -f $1/light/scene && "$(<$1/light/scene)" == $(now) ]] || { print other; return; }
  local late=($1/light/*.gbl(Nom[1]))
  [[ $1/$FILM.mp4 -nt $late ]] && print done || print same
}
clear_() { rm -rf $1/light $1/need; }
begin() { mkdir -p $1/light; now > $1/light/scene; }
C=0
step() { $BIN "$@" & C=$!; wait $C; }  # in the background, so that a stop gets through at once
trap '(( C )) && kill $C 2>/dev/null; exit 143' TERM INT HUP

[[ $KIND == state ]] && { print "preview $(frames $O/preview) $(state $O/preview)"; print "final $(frames $O) $(state $O)"; exit 0; }
[[ $KIND == preview || $KIND == final ]] || { sed -n '3,5s/^# *//p' $0; exit 2; }
if [[ $KIND == final && $(state $O) == other && $HOW != --fresh && $HOW != --keep ]]; then
  echo "There are $(frames $O) finished frames of another version of this scene. Say --fresh or --keep." >&2; exit 3
fi
$ROOT/gabriel build
BIN=$ROOT/build/$FILM-film; cp -f $ROOT/build/$FILM $BIN  # its own copy: somebody may change and build the scene meanwhile
/usr/bin/caffeinate -i -w $$ &                             # the Mac stays awake as long as this runs
export GAB_EARS=0                                          # what a person says is for an agent, and none is reading here

preview() {
  step preview ${=GAB_FILM_MORE}
  step movie --out $O/preview ${=GAB_FILM_MORE}
}
if [[ $KIND == preview ]]; then
  [[ $HOW != --keep && $(state $O/preview) == other ]] && clear_ $O/preview
  [[ $(state $O/preview) == none ]] && begin $O/preview
  preview
else
  if [[ $HOW == --keep ]]; then plans=($O/preview/need/*(N)); (( $#plans )) || { begin $O/preview; preview; }
  else
    [[ $HOW == --fresh ]] && clear_ $O
    [[ $(state $O/preview) == other ]] && clear_ $O/preview
    [[ $(state $O/preview) == none ]] && begin $O/preview
    preview
  fi
  [[ $(state $O) == none ]] && begin $O
  step render ${=GAB_FILM_MORE}
  step movie ${=GAB_FILM_MORE}
fi
echo done
