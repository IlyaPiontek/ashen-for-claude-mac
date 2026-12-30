#!/bin/zsh
# Makes the disk image: builds the app, puts the engine in, signs everything, and with `notarise` has Apple check it.
#   ./package.sh               signed
#   ./package.sh notarise      signed, checked by Apple and stapled. Needs a profile in the keychain: xcrun notarytool store-credentials
set -euo pipefail
ROOT=${0:A:h}; cd $ROOT
NAME="Gabriel by Ashen"; APP="$ROOT/build/$NAME.app"; IN="$APP/Contents/Resources/engine"; OUT="$ROOT/build/Gabriel-by-Ashen.dmg"
IDENTITY=${IDENTITY:-$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p' | head -1)}
PROFILE=${PROFILE:-notary}
[[ -n $IDENTITY ]] || { echo "There is no Developer ID Application certificate in the keychain"; exit 1; }

rm -rf "$APP" "$OUT"
engine/media/build.sh
app/build.sh release
mkdir -p "$IN"

# The studio renderer as its maker released and signed it. Without what it made while it ran here
rsync -a --exclude '/studio/takes/*' --exclude '/studio/.build/once' --exclude '/studio/.build/*.lock' --exclude '__pycache__' --exclude '.DS_Store' engine/studio "$IN/"
rsync -a --exclude '__pycache__' --exclude '.DS_Store' engine/core engine/media engine/thumbs engine/gabriel engine/scenes.json "$IN/"
# The path tracer with the programs of its films ready, so nobody needs Xcode to draw them
for film in stubborn-egg heavy-feather starter; do GABRIEL_ROOT="$ROOT/engine/trace" GABRIEL_FILM=$film engine/trace/gabriel build > /dev/null; done
rsync -a --exclude '/trace/out' --exclude '/trace/build' --exclude '/trace/given' --exclude '/trace/app' --exclude '.DS_Store' --exclude '__pycache__' engine/trace "$IN/"
find "$IN/trace/films" -type l -delete
mkdir -p "$IN/trace/build"
for film in stubborn-egg heavy-feather starter; do cp engine/trace/build/$film "$IN/trace/build/"; done
# CineForge with its films, without its games and the tools for working on it
rsync -a --exclude '/forge/games' --exclude '/forge/tools' --exclude '/forge/web' --exclude '/forge/sounds' --exclude '/forge/skills' --exclude '/forge/package.json' --exclude '/forge/.*' --exclude '/forge/START_HERE.md' --exclude '.DS_Store' engine/forge "$IN/"
date +%Y%m%d%H%M%S > "$IN/BUILD"

# Nothing of this Mac goes along
if hits=$(grep -rlI -- "$HOME" "$APP" 2>/dev/null) && [[ -n $hits ]]; then echo "These files name a folder of this Mac:"; echo $hits; exit 1; fi
for f in "$IN"/trace/build/* "$IN/media/gabriel-media" "$APP/Contents/MacOS/Gabriel"; do
    if strings - "$f" | grep -q -- "$HOME"; then echo "$f names a folder of this Mac"; exit 1; fi
done

# What Ashen's maker signed stays as it is. The rest gets this signature
for f in "$IN"/trace/build/* "$IN/media/gabriel-media"; do codesign --force --options runtime --timestamp --sign "$IDENTITY" "$f"; done
find "$IN" -type f \( -perm +111 -o -name '*.so' -o -name '*.dylib' \) -print0 | xargs -0 file | grep 'Mach-O' | sed 's/:[[:space:]].*//; s/ (for architecture.*//' | sort -u | while read -r f; do
    codesign --verify --strict "$f" 2>/dev/null || { echo "Not signed: $f"; exit 1; }
done
codesign --force --options runtime --timestamp --sign "$IDENTITY" "$APP"
codesign --verify --deep --strict "$APP"

check() {   # send to Apple, wait, and stop when it is not accepted
    local said; said=$(xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait --output-format json)
    echo "$said"
    [[ $(plutil -extract status raw -o - - <<< "$said") == Accepted ]] || { xcrun notarytool log "$(plutil -extract id raw -o - - <<< "$said")" --keychain-profile "$PROFILE"; exit 1; }
}
if [[ ${1:-} == notarise ]]; then
    ditto -c -k --keepParent "$APP" build/app.zip
    check build/app.zip
    rm build/app.zip
    xcrun stapler staple "$APP"
fi
rm -rf build/image; mkdir build/image
ditto "$APP" "build/image/$NAME.app"
ln -s /Applications build/image/Applications
hdiutil create -quiet -volname "$NAME" -srcfolder build/image -fs APFS -format ULFO -ov "$OUT"
rm -rf build/image
codesign --timestamp --sign "$IDENTITY" "$OUT"
if [[ ${1:-} == notarise ]]; then
    check "$OUT"
    xcrun stapler staple "$OUT"
    spctl -a -t open --context context:primary-signature -v "$OUT"
fi
ls -lh "$OUT"; shasum -a 256 "$OUT"
