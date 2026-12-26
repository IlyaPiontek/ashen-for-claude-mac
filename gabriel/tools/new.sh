#!/bin/zsh
# GABRIEL · a new film, as a copy of the starter: a table, an egg, light and a camera that moves. It can be drawn at once.
#   ./gabriel new my-film ["My Film"]    the folder in films/, and the title
set -e
ROOT=${0:A:h:h}; FILM=$1; NAME=${2:-}
no() { echo "$1" >&2; exit 2; }
[[ -n $FILM ]] || { sed -n '3s/^# *//p' $0; exit 2; }
[[ $FILM =~ '^[a-z0-9]+(-[a-z0-9]+)*$' && $#FILM -le 48 ]] || no "A film's folder has small letters, digits and single dashes, such as my-film."
[[ -e $ROOT/films/$FILM ]] && no "There is a film called $FILM already."
[[ $FILM == app-new || -e $ROOT/out/$FILM ]] && no "The name $FILM is taken. Choose another."
[[ -n $NAME ]] || { NAME=(${(C)${(s:-:)FILM}}); NAME="$NAME"; }
NAME=${NAME//[[:cntrl:]]/ }; NAME=${NAME//\\/\\\\}; NAME=${NAME//\"/\\\"}
new=$(mktemp -d $ROOT/films/.new.XXXXXX); trap 'rm -rf $new' EXIT
# the text goes in as it is, whatever characters are in it
while IFS= read -r line; do
  case $line in
    '// Starter · '*) print -r -- "// $FILM · begun as a copy of films/starter: an egg rocks to rest on the oak table while the camera comes closer." ;;
    '//   ./gabriel new '*) ;;
    '        name = "starter";') print -r -- "        name = \"$FILM\";" ;;
    '        title = "Starter";') print -r -- "        title = \"$NAME\";" ;;
    *) print -r -- "$line" ;;
  esac
done < $ROOT/films/starter/starter.cpp > $new/film.cpp
[[ $(grep -c "^        name = \"$FILM\";$" $new/film.cpp) == 1 && $(grep -c '^        title = "' $new/film.cpp) == 1 ]] || no "The starter film has changed, and tools/new.sh does not know it any more."
chmod 755 $new; mv $new $ROOT/films/$FILM; trap - EXIT
echo "films/$FILM/film.cpp"
