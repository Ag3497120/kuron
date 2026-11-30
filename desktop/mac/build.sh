#!/bin/bash
# Builds kuron.app for this Mac: ./desktop/mac/build.sh [output folder]   (default: dist/)
# The app runs the kuron in this repository with the Node.js on the machine; it is signed ad hoc for local use.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="${1:-$ROOT/dist}"
APP="$OUT/kuron.app"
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

sed "s#__KURON_ROOT__#$ROOT#" "$HERE/Info.plist.in" > "$APP/Contents/Info.plist"
codesign --force --deep -s - "$APP"
echo "$APP"
