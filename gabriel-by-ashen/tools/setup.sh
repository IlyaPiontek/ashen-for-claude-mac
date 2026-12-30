#!/bin/zsh
# Brings Ashen and the path tracer in. Run it once after cloning, and again when gabriel/ has changed.
#   tools/setup.sh [trace|studio]
set -e
ROOT=${0:A:h:h}; cd $ROOT
if [[ ${1:-trace} == trace ]]; then
    FROM=${GABRIEL_SOURCE:-$ROOT/../gabriel}
    [[ -f $FROM/engine/main.mm ]] || { echo "The path tracer is not at $FROM"; exit 1; }
    rm -rf engine/trace.new; mkdir -p engine/trace.new
    rsync -a --exclude out --exclude build --exclude given --exclude .DS_Store "$FROM/" engine/trace.new/
    cp tools/trace/{layers,set}.h engine/trace.new/engine/
    for step in tools/trace/[0-9]*.py; do python3 $step engine/trace.new; done
    git -C "$FROM" rev-parse HEAD > engine/trace.new/SOURCE-COMMIT 2>/dev/null || true
    rm -rf engine/trace; mv engine/trace.new engine/trace
    for film in starter stubborn-egg heavy-feather; do GABRIEL_ROOT=$ROOT/engine/trace GABRIEL_FILM=$film zsh engine/trace/gabriel build > /dev/null; done
    echo "The path tracer is ready"
fi
engine/media/build.sh
if [[ ${1:-studio} == studio && ! -d engine/studio ]]; then python3 engine/core/update.py; fi
