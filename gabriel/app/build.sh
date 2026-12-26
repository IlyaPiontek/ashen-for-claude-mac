#!/bin/zsh
# GABRIEL · the Mac app: ./gabriel app [--build] [--install]
#   --build     only build it, into build/Gabriel.app
#   --install   put it into ~/Applications as well, and open that one
# It is made on this Mac from this folder, and this folder is the engine it watches.
set -e
APP=${0:A:h}; ROOT=${APP:h}; OUT=$ROOT/build/Gabriel.app; NEW=$ROOT/build/app-new/Gabriel.app; mkdir -p $ROOT/build
stale=0; [[ -x $OUT/Contents/MacOS/Gabriel ]] || stale=1
for f in $APP/*(.) $APP/icon/icon.png; do [[ $f -nt $OUT/Contents/MacOS/Gabriel ]] && stale=1; done
[[ $stale == 0 && "$(plutil -extract GabrielHome raw $OUT/Contents/Info.plist 2>/dev/null)" != $ROOT ]] && stale=1   # the folder was moved
if (( stale )); then
  rm -rf $ROOT/build/app-new; mkdir -p $NEW/Contents/MacOS $NEW/Contents/Resources
  swiftc -swift-version 5 -parse-as-library -O -target arm64-apple-macosx26.0 $APP/*.swift -o $NEW/Contents/MacOS/Gabriel
  I=$ROOT/build/app-new/Gabriel.iconset; mkdir -p $I
  for n in 16 32 128 256 512; do sips -z $n $n $APP/icon/icon.png --out $I/icon_${n}x$n.png >/dev/null; sips -z $((2*n)) $((2*n)) $APP/icon/icon.png --out $I/icon_${n}x$n@2x.png >/dev/null; done
  ICON=Gabriel-$(md5 -q $APP/icon/icon.png | cut -c1-8)   # another picture, another name: the Dock remembers icons by name and keeps showing old ones
  iconutil -c icns $I -o $NEW/Contents/Resources/$ICON.icns
  P=$NEW/Contents/Info.plist; plutil -create xml1 $P
  for k v in CFBundleIdentifier com.siyaya-digital.gabriel CFBundleName Gabriel CFBundleExecutable Gabriel CFBundleIconFile $ICON CFBundlePackageType APPL \
    CFBundleShortVersionString 1.0 CFBundleVersion 1 LSMinimumSystemVersion 26.0 GabrielHome $ROOT; do plutil -insert $k -string $v $P; done
  plutil -insert NSHighResolutionCapable -bool YES $P
  codesign --force --sign - $NEW 2>/dev/null
  rm -rf $OUT; mv $NEW $OUT; rm -rf $ROOT/build/app-new
fi
echo "built $OUT"
for a in "$@"; do [[ $a == --build ]] && exit 0; done
for a in "$@"; do [[ $a == --install ]] && { mkdir -p ~/Applications; rm -rf ~/Applications/.Gabriel.new; ditto $OUT ~/Applications/.Gabriel.new; rm -rf ~/Applications/Gabriel.app; mv ~/Applications/.Gabriel.new ~/Applications/Gabriel.app; OUT=~/Applications/Gabriel.app; echo "installed $OUT"; }; done
open $OUT
