#!/bin/zsh
# GABRIEL · the whole way to a film in one command, for people and for the buttons in the app.
#   ./gabriel film state                          how many frames there are, and whether they show the scene as it is now
#   ./gabriel film preview [--keep]               half size, in minutes
#   ./gabriel film final [--changed | --keep | --fresh]   full size. Draws the preview first when there is none for this scene
# It goes on where it was stopped. After a change only the frames that look different by now are drawn again. For a preview that
# goes without saying. The final film ends with 3 instead when there are frames of an older scene, because they may be hours of
# work: --changed draws again what no longer fits, --keep goes on as if all did, --fresh begins from nothing.
set -e
ROOT=${0:A:h:h}; FILM=${GABRIEL_FILM:-stubborn-egg}; O=$ROOT/out/$FILM; KIND=$1; HOW=$2
now() { (cd $ROOT; cat engine/*.(h|mm) engine/shaders/*(.) films/kitchen/*(.) films/$FILM/*(.) | shasum | cut -c1-40); }
frames() { local f=($1/light/*.gbl(N)); print $#f; }
state() {  # none, same, done (same, and the film is made of them), or other
  (( $(frames $1) )) || { print none; return; }
  [[ -f $1/light/scene && "$(<$1/light/scene)" == $(now) ]] || { print other; return; }
  local late=($1/light/(*.gbl|scene)(Nom[1]))
  [[ $1/$FILM.mp4 -nt $late ]] && print done || print same
}
clear_() { rm -rf $1/light $1/need; }
begin() { mkdir -p $1/light; now > $1/light/scene; }
C=0
step() { $BIN "$@" & C=$!; wait $C; }  # in the background, so that a stop gets through at once
trap '(( C )) && kill $C 2>/dev/null; exit 143' TERM INT HUP

[[ $KIND == state ]] && { print "preview $(frames $O/preview) $(state $O/preview)"; print "final $(frames $O) $(state $O)"; exit 0; }
[[ $KIND == preview || $KIND == final ]] || { sed -n '3,8s/^# *//p' $0; exit 2; }
if [[ $KIND == final && $(state $O) == other && $HOW != --(fresh|keep|changed) ]]; then
  echo "There are $(frames $O) finished frames of another version of this scene. Say --changed, --keep or --fresh." >&2; exit 3
fi
$ROOT/gabriel build
BIN=$ROOT/build/$FILM.film; cp -f $ROOT/build/$FILM $BIN  # its own copy: somebody may change and build the scene meanwhile
/usr/bin/caffeinate -i -w $$ &                             # the Mac stays awake as long as this runs
export GAB_EARS=0                                          # what a person says is for an agent, and none is reading here

preview() {
  step preview $1 ${=GAB_FILM_MORE}
  step movie --out $O/preview ${=GAB_FILM_MORE}
}
if [[ $KIND == preview ]]; then
  [[ $HOW == --fresh ]] && clear_ $O/preview
  begin $O/preview; preview ${(M)HOW:#--keep}
else
  if [[ $HOW == --keep ]]; then plans=($O/preview/need/*(N)); (( $#plans )) || { begin $O/preview; preview; }
  else
    [[ $HOW == --fresh ]] && clear_ $O
    begin $O/preview; preview
  fi
  [[ $HOW == --keep && $(state $O) != none ]] || begin $O
  step render ${${HOW:#--fresh}:---changed} ${=GAB_FILM_MORE}
  step movie ${=GAB_FILM_MORE}
fi
echo done
