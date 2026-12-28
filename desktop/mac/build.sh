#!/bin/bash
# Builds kuron.app: ./desktop/mac/build.sh [output folder]   (default: dist/)
# Local build: the app runs the kuron in this repository with the Node.js on the machine; it is signed ad hoc.
# Release build (KURON_RELEASE=1): kuron's code at a commit (KURON_COMMIT, default HEAD) and its production node_modules go
# inside the app (Contents/Resources/kuron), so it runs anywhere with Node.js 20+; it is signed with KURON_SIGN_IDENTITY
# (a Developer ID Application identity) and the hardened runtime, notarized with the notarytool keychain profile
# KURON_NOTARY_PROFILE and stapled, then zipped as kuron-mac-<version>.zip with its SHA-256 beside it.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="${1:-$ROOT/dist}"
APP="$OUT/kuron.app"
VERSION="$(node -p "require('$ROOT/package.json').version")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -target "$(uname -m)-apple-macos13" -o "$APP/Contents/MacOS/Kuron" "$HERE/main.swift" -framework Cocoa -framework WebKit -framework UserNotifications

# The icon, drawn here rather than kept as a binary in the repository.
swift "$HERE/icon.swift" "$WORK/icon.png"
mkdir -p "$WORK/AppIcon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$WORK/icon.png" --out "$WORK/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$WORK/icon.png" --out "$WORK/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$WORK/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

if [ "${KURON_RELEASE:-}" != 1 ]; then
  sed -e "s#__KURON_ROOT__#$ROOT#" -e "s#<key>CFBundleShortVersionString</key><string>[^<]*</string>#<key>CFBundleShortVersionString</key><string>$VERSION</string>#" "$HERE/Info.plist.in" > "$APP/Contents/Info.plist"
  codesign --force --deep -s - "$APP"
  echo "$APP"
  exit 0
fi

: "${KURON_SIGN_IDENTITY:?set KURON_SIGN_IDENTITY to a Developer ID Application identity}"
COMMIT="${KURON_COMMIT:-HEAD}"
CODE="$APP/Contents/Resources/kuron"
mkdir -p "$CODE"
# only what the app runs: the committed files of these folders, never this checkout's own data or uncommitted work
git -C "$ROOT" archive "$COMMIT" bin lib app web ui tools/d1 examples package.json package-lock.json LICENSE | tar -x -C "$CODE"
(cd "$CODE" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)
# the app finds kuron inside itself (no KuronRoot), and says its version
sed -e "s#<key>KuronRoot</key><string>__KURON_ROOT__</string>##" -e "s#<key>CFBundleShortVersionString</key><string>[^<]*</string>#<key>CFBundleShortVersionString</key><string>$VERSION</string>#" "$HERE/Info.plist.in" > "$APP/Contents/Info.plist"
# any native code inside is signed first (none today), then the app, with the hardened runtime and a timestamp
while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q "Mach-O"; then codesign --force --options runtime --timestamp -s "$KURON_SIGN_IDENTITY" "$f"; fi
done < <(find "$CODE" -type f \( -perm -u+x -o -name "*.node" -o -name "*.dylib" \) -print0)
codesign --force --options runtime --timestamp -s "$KURON_SIGN_IDENTITY" "$APP"
codesign --verify --strict --verbose=2 "$APP"
if [ -n "${KURON_NOTARY_PROFILE:-}" ]; then
  ditto -c -k --keepParent "$APP" "$WORK/kuron-notarize.zip"
  xcrun notarytool submit "$WORK/kuron-notarize.zip" --keychain-profile "$KURON_NOTARY_PROFILE" --wait
  xcrun stapler staple "$APP"
  spctl -a -vv "$APP"
fi
ZIP="$OUT/kuron-mac-$VERSION.zip"
rm -f "$ZIP" "$ZIP.sha256"
ditto -c -k --keepParent "$APP" "$ZIP"
(cd "$OUT" && shasum -a 256 "$(basename "$ZIP")" > "$(basename "$ZIP").sha256")
echo "$ZIP"
