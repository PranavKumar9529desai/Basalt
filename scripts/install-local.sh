#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems.
#
# Electron ships one renderer (Chromium), so there is a single edition: the
# packaged AppImage. This script installs that AppImage plus a PATH launcher,
# an XDG desktop entry and hicolor icons.
#
# Usage:
#   ./scripts/install-local.sh            # install the newest built AppImage
#   ./scripts/install-local.sh --build    # build first, then install
#   ./scripts/install-local.sh --appimage /path/to/Basalt.AppImage
#
# Build it with either of:
#   bun run build:app    (release addon + renderer + AppImage)
#   bun run package:linux (AppImage only)
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME=basalt
PRODUCT_NAME=Basalt
MARK=assets/branding/basalt-mark.svg
MARK_SMALL=assets/branding/basalt-mark-small.svg

APP_DIR="$HOME/.local/lib/basalt"
BIN_PATH="$HOME/.local/bin"
ICONS="$HOME/.local/share/icons/hicolor"
APPS="$HOME/.local/share/applications"
LAUNCHER="$BIN_PATH/$APP_NAME"

DO_BUILD=0
APPIMAGE=""

usage() {
  cat <<EOF
Usage: $0 [--build] [--appimage PATH]

Options:
  --build             Build the AppImage first (bun run build:app)
  --appimage PATH     Install a specific AppImage instead of auto-detecting
  --help, -h          Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build|-b) DO_BUILD=1; shift ;;
    --appimage|-a) APPIMAGE="${2:?--appimage needs a path}"; shift 2 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ "$DO_BUILD" == 1 ]]; then
  echo "==> Building AppImage (bun run build:app)"
  bun run build:app
fi

# Auto-detect the newest AppImage when none was given.
if [[ -z "$APPIMAGE" ]]; then
  APPIMAGE=$(ls -t apps/electron/dist-packages/*.AppImage 2>/dev/null | head -n 1 || true)
fi
if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" ]]; then
  cat >&2 <<EOF
Error: no AppImage found.

Build one first:
  bun run build:app        # or: bun run package:linux

Then re-run this script, or pass --appimage <path>.
EOF
  exit 1
fi

echo "==> Installing $APPIMAGE"
mkdir -p "$APP_DIR" "$BIN_PATH" "$APPS"
install -m 755 "$APPIMAGE" "$APP_DIR/$PRODUCT_NAME.AppImage"

# AppImage self-extraction is the only mode that works unconditionally: the
# presence of libfuse.so.2 does NOT imply the runtime can mount (unprivileged
# FUSE mounts fail silently on some kernels/containers, and the AppImage then
# exits with no output and no window). Default to extract-and-run; opt back
# into direct FUSE mounting with BASALT_APPIMAGE_FUSE=1.
cat > "$LAUNCHER" <<EOF
#!/bin/sh
set -e
APPIMAGE="\$HOME/.local/lib/basalt/$PRODUCT_NAME.AppImage"
if [ "\${BASALT_APPIMAGE_FUSE:-0}" = "1" ]; then
  exec "\$APPIMAGE" "\$@"
fi
exec "\$APPIMAGE" --appimage-extract-and-run "\$@"
EOF
chmod 755 "$LAUNCHER"

echo "==> Writing desktop entry"
cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=$PRODUCT_NAME
Comment=Markdown Workspace & Knowledge Graph
Exec=$LAUNCHER %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF

# The CEF and WebKitGTK editions no longer exist; drop their launchers so the
# menu cannot offer two dead entries beside the real one.
for legacy in basalt-cef basalt-native; do
  rm -f "$BIN_PATH/$legacy" "$APPS/$legacy.desktop"
done
rm -rf "$HOME/.local/lib/basalt-cef" "$HOME/.local/lib/basalt-native"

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

echo "==> Refreshing desktop and icon caches"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICONS" 2>/dev/null || true

echo "==> Installation complete!"
echo "    $LAUNCHER -> $APP_DIR/$PRODUCT_NAME.AppImage"
echo "    Desktop entry: $APPS/$APP_NAME.desktop"
