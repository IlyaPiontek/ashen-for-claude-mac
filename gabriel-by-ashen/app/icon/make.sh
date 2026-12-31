#!/bin/zsh
# The icon, from the sign in app/Sources/Brand.swift to app/Gabriel.icns
set -e
I=${0:A:h}; ROOT=${I:h:h}; S=$(mktemp -d)
trap "rm -rf $S" EXIT
print 'import SwiftUI\nextension Color { static let accent = Color.white, egg = Color.white, dim = Color.white }' > $S/colours.swift
xcrun swiftc -parse-as-library -suppress-warnings -target arm64-apple-macosx26.0 $I/draw.swift $I/../Sources/Brand.swift $S/colours.swift -o $S/draw
$S/draw $S/icon.png
mkdir $S/G.iconset
for n in 16 32 128 256 512; do
  sips -z $n $n $S/icon.png --out $S/G.iconset/icon_${n}x$n.png > /dev/null
  sips -z $((2*n)) $((2*n)) $S/icon.png --out $S/G.iconset/icon_${n}x$n@2x.png > /dev/null
done
iconutil -c icns $S/G.iconset -o $ROOT/app/Gabriel.icns
cp $S/icon.png /tmp/gabriel-icon.png
echo $ROOT/app/Gabriel.icns
