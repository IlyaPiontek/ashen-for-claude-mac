#!/bin/zsh
# Builds the app into build/. Without words a quick one for trying, which uses the engine in this folder. `release` is optimised.
set -e
HERE=${0:A:h}; ROOT=${HERE:h}; APP="$ROOT/build/Gabriel by Ashen.app"; [[ $1 == release ]] || APP="$ROOT/build/try/Gabriel try.app"
VERSION=1.3.1
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
how=(-Onone -D DRIVE); [[ $1 == release ]] && how=(-O -whole-module-optimization)
xcrun swiftc -swift-version 5 -parse-as-library $how -target arm64-apple-macosx26.0 -suppress-warnings \
    -framework SwiftUI -framework AVFoundation -framework CoreImage -framework Metal -framework IOKit \
    $HERE/Sources/*.swift -o "$APP/Contents/MacOS/Gabriel"
sed "s/@VERSION@/$VERSION/; s/@BUILD@/$(date +%Y%m%d%H%M)/" "$HERE/Info.plist" > "$APP/Contents/Info.plist"
[[ -f $HERE/Gabriel.icns ]] && cp "$HERE/Gabriel.icns" "$APP/Contents/Resources/Gabriel.icns"
cp "$ROOT/NOTICES.txt" "$APP/Contents/Resources/NOTICES.txt" 2>/dev/null || true
# A build for trying has settings of its own, so it never touches those of the installed app
[[ $1 == release ]] || plutil -replace CFBundleIdentifier -string com.siyaya-digital.gabriel-by-ashen.try "$APP/Contents/Info.plist"
[[ $1 == release ]] || codesign --force --sign - "$APP" 2>/dev/null
echo "$APP"
