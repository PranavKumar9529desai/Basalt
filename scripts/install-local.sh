#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems.
# Builds the release binary and installs it plus a proper XDG
# icon theme and desktop entry.
#
# Supports two editions:
#   1. cef    - Chromium Embedded Framework: rock-solid WebGL, ~800MB idle RAM.
#               Requires bundling CEF runtime shared libraries into ~/.local/lib/basalt.
#   2. native - WebKitGTK: lightweight system webview, ~100MB idle RAM.
#               Uses system GTK/WebKit libraries; single standalone binary.
#
# Usage:
#   ./scripts/install-local.sh [--cef | --native]
#   BASALT_EDITION=native ./scripts/install-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME=basalt
MARK=assets/branding/basalt-mark.svg
MARK_SMALL=assets/branding/basalt-mark-small.svg
BIN_SRC=target/release/tauri
BIN_DIR=$(dirname "$BIN_SRC")
APP_DIR="$HOME/.local/lib/$APP_NAME"
ICONS="$HOME/.local/share/icons/hicolor"
APPS="$HOME/.local/share/applications"

# Parse CLI arguments or environment variable
EDITION="${BASALT_EDITION:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --cef|-c|cef)
      EDITION="cef"
      shift
      ;;
    --native|-n|native)
      EDITION="native"
      shift
      ;;
    --help|-h)
      echo "Usage: $0 [--cef | --native]"
      echo ""
      echo "Options:"
      echo "  --cef, -c       Install CEF (Chromium) edition (default)"
      echo "  --native, -n    Install Native (WebKitGTK) edition"
      echo "  --help, -h      Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Usage: $0 [--cef | --native]" >&2
      exit 1
      ;;
  esac
done

# If edition not provided, prompt interactively or fall back to default (cef)
if [[ -z "$EDITION" ]]; then
  if [[ -t 0 ]]; then
    echo "=========================================================="
    echo " Choose Basalt edition to install:"
    echo "   1) CEF    (Chromium: 60 FPS WebGL, ~800MB RAM) [Default]"
    echo "   2) Native (WebKitGTK: lightweight system webview, ~100MB RAM)"
    echo "=========================================================="
    read -r -p "Select edition [1-2, default: 1]: " choice
    case "${choice:-1}" in
      1|cef|CEF)
        EDITION="cef"
        ;;
      2|native|Native|NATIVE)
        EDITION="native"
        ;;
      *)
        echo "Invalid selection; defaulting to CEF."
        EDITION="cef"
        ;;
    esac
  else
    EDITION="cef"
  fi
fi

echo "==> Selected edition: $EDITION"

if [[ "$EDITION" == "cef" ]]; then
  echo "==> Building release binary (CEF edition)"
  bun run build:app:cef

  echo "==> Installing app to $APP_DIR"
  CEF_FILES=(
    libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so
    libvulkan.so.1 chrome-sandbox vk_swiftshader_icd.json
    chrome_100_percent.pak chrome_200_percent.pak icudtl.dat
    resources.pak v8_context_snapshot.bin
  )
  mkdir -p "$APP_DIR/locales"
  for f in "${CEF_FILES[@]}"; do
    [[ -e "$BIN_DIR/$f" ]] || { echo "missing CEF runtime file: $BIN_DIR/$f" >&2; exit 1; }
    install -m 755 "$BIN_DIR/$f" "$APP_DIR/$f"
  done

  echo "==> Stripping CEF runtime (1.4 GB shipped unstripped)"
  for f in libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so libvulkan.so.1 chrome-sandbox; do
    strip --strip-unneeded "$APP_DIR/$f" 2>/dev/null \
      || echo "  warning: strip failed for $f; shipping it unstripped" >&2
  done

  install -m 644 "$BIN_DIR"/locales/en-US.pak "$APP_DIR/locales/"
  install -m 755 "$BIN_SRC" "$APP_DIR/$APP_NAME"
  strip --strip-unneeded "$APP_DIR/$APP_NAME" 2>/dev/null || true
else
  echo "==> Building release binary (Native WebKitGTK edition)"
  bun run build:app:native

  echo "==> Installing app to $APP_DIR"
  mkdir -p "$APP_DIR"
  # Clean up any leftover CEF runtime files from previous installations to reclaim ~1.4 GB
  rm -rf "$APP_DIR/locales" "$APP_DIR"/libcef.so "$APP_DIR"/libEGL.so "$APP_DIR"/libGLESv2.so \
         "$APP_DIR"/libvk_swiftshader.so "$APP_DIR"/libvulkan.so.1 "$APP_DIR"/chrome-sandbox \
         "$APP_DIR"/vk_swiftshader_icd.json "$APP_DIR"/*.pak "$APP_DIR"/v8_context_snapshot.bin \
         "$APP_DIR"/icudtl.dat

  install -m 755 "$BIN_SRC" "$APP_DIR/$APP_NAME"
  strip --strip-unneeded "$APP_DIR/$APP_NAME" 2>/dev/null || true
fi

# PATH wrapper: previous installs dropped a real binary here, so rewrite the
# file (a symlink would send glibc $ORIGIN lookup to the wrong directory).
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/$APP_NAME" <<EOF
#!/bin/sh
exec "$APP_DIR/$APP_NAME" "\$@"
EOF
chmod 755 "$HOME/.local/bin/$APP_NAME"

echo "==> Installing icons (flat variant <= 48px, full mark above)"
SMALL=(16 22 24 32 48)
LARGE=(64 128 256 512)
for s in "${SMALL[@]}"; do
  mkdir -p "$ICONS/${s}x${s}/apps" "$ICONS/${s}x${s}@2x/apps"
  rsvg-convert -w "$s" -h "$s" -o "$ICONS/${s}x${s}/apps/$APP_NAME.png" "$MARK_SMALL"
  rsvg-convert -w $((s * 2)) -h $((s * 2)) -o "$ICONS/${s}x${s}@2x/apps/$APP_NAME.png" "$MARK_SMALL"
done
for s in "${LARGE[@]}"; do
  mkdir -p "$ICONS/${s}x${s}/apps"
  rsvg-convert -w "$s" -h "$s" -o "$ICONS/${s}x${s}/apps/$APP_NAME.png" "$MARK"
done
rm -f "$HOME/.local/share/icons/$APP_NAME.png"

echo "==> Writing desktop entry (Icon=$APP_NAME -> theme lookup)"
mkdir -p "$APPS"
COMMENT="Markdown Workspace & Knowledge Graph"
if [[ "$EDITION" == "native" ]]; then
  COMMENT="Markdown Workspace & Knowledge Graph (Native)"
fi

cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=$COMMENT
Exec=$APP_DIR/$APP_NAME
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF

echo "==> Refreshing caches"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICONS" 2>/dev/null || true

echo "==> Successfully installed Basalt ($EDITION) to $APP_DIR/$APP_NAME and $HOME/.local/bin/$APP_NAME"
