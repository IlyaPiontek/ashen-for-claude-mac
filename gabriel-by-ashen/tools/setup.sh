#!/bin/zsh
# Brings the three renderers in. Run it once after cloning, and again when gabriel/ or cineforge/ has changed.
#   tools/setup.sh [trace|forge|studio]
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
if [[ ${1:-forge} == forge ]]; then
    FROM=${CINEFORGE_SOURCE:-$ROOT/../cineforge}
    [[ -f $FROM/engine/core.js ]] || { echo "CineForge is not at $FROM"; exit 1; }
    rm -rf engine/forge.new; mkdir -p engine/forge.new
    for part in assets docs engine scenes CLAUDE.md FAILURE_MODES.md LICENSE NOTICE PIPELINE.md README.md; do [[ -e $FROM/$part ]] && cp -R "$FROM/$part" engine/forge.new/; done
    rm -rf engine/forge.new/docs/gallery
    cp -R tools/forge/gabriel tools/forge/lib engine/forge.new/      # the page that Gabriel draws with, and what it needs of three.js
    rm -rf engine/forge; mv engine/forge.new engine/forge
    echo "CineForge is ready"
fi
engine/media/build.sh
if [[ ${1:-studio} == studio && ! -d engine/studio ]]; then python3 engine/core/update.py; fi
