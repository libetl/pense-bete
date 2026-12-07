#!/usr/bin/env bash
# Build PenseBete.app with the Swift command line tools (no Xcode project needed).
# Usage: macos/build.sh            -> macos/build/PenseBete.app
#        macos/build.sh --install  -> also copies it to ~/Applications
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ICON_SRC="$HERE/../assets/icon.png"
BUILD="$HERE/build"
APP="$BUILD/PenseBete.app"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "==> Compiling"
swiftc -O -parse-as-library \
  -target "$(uname -m)-apple-macos13.0" \
  -o "$APP/Contents/MacOS/PenseBete" \
  "$HERE"/Sources/*.swift

cp "$HERE/Info.plist" "$APP/Contents/Info.plist"

if [[ -f "$ICON_SRC" ]]; then
  echo "==> Generating icon"
  ICONSET="$BUILD/AppIcon.iconset"
  rm -rf "$ICONSET" && mkdir -p "$ICONSET"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2))
    sips -z "$double" "$double" "$ICON_SRC" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
  rm -rf "$ICONSET"
fi

echo "==> Ad-hoc signing"
codesign --force --sign - "$APP"

if [[ "${1:-}" == "--install" ]]; then
  mkdir -p "$HOME/Applications"
  rm -rf "$HOME/Applications/PenseBete.app"
  cp -R "$APP" "$HOME/Applications/"
  echo "==> Installed to ~/Applications/PenseBete.app"
fi

echo "Done: $APP"
