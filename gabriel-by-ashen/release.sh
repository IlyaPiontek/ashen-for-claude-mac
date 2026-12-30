#!/bin/zsh
# Builds the disk image, has Apple check it, and puts it on GitHub as a release. It stops when Apple does not accept it.
#   PROFILE=name ./release.sh 1.0        the profile comes from: xcrun notarytool store-credentials name
set -euo pipefail
ROOT=${0:A:h}; cd $ROOT
VERSION=${1:?Which version? For example: ./release.sh 1.0}; REPO=${REPO:-IlyaPiontek/ashen-for-claude-mac}; TAG=gabriel-by-ashen-$VERSION; IMAGE=build/Gabriel-by-Ashen.dmg
xcrun notarytool history --keychain-profile "${PROFILE:-notary}" > /dev/null || { echo "Set the profile up first: xcrun notarytool store-credentials ${PROFILE:-notary}"; exit 1; }
PROFILE=${PROFILE:-notary} ./package.sh notarise
xcrun stapler validate $IMAGE
NOTES=$(mktemp); trap 'rm -f $NOTES' EXIT
NEWS=$(awk -v v="## $VERSION" '$0==v{on=1;next} /^## /{on=0} on' CHANGES.md)
[[ -n ${NEWS//[[:space:]]/} ]] || { echo "CHANGES.md says nothing about $VERSION"; exit 1; }
cat > $NOTES <<END
**Gabriel by Ashen $VERSION** for Macs with Apple silicon and macOS 26 or later. Open the disk image and drag the app into Applications. It is signed, and Apple has checked it.
$NEWS

SHA-256: \`$(shasum -a 256 $IMAGE | cut -d' ' -f1)\`
END
gh release create "$TAG" $IMAGE --repo "$REPO" --title "Gabriel by Ashen $VERSION" --notes-file $NOTES
