#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems.
#
# Installs the UNPACKED release tree by default, because that is the fastest
# way to launch it locally: measured cold-to-renderer 264 ms unpacked, versus
# 12.6 s of AppImage self-extraction plus a slow FUSE/squashfs start. The
# AppImage remains the distribution artifact; pass --appimage to install that
# instead (it runs with --appimage-extract-and-run, which re-extracts ~250 MB
# on every launch).
#
# Usage:
#   ./scripts/build/install-local.sh            # install apps/desktop/dist-packages/linux-unpacked
#   ./scripts/build/install-local.sh --build    # build first, then install
#   ./scripts/build/install-local.sh --appimage /path/to/Basalt.AppImage
#
# Build it with either of:
#   bun run build:app    (release addon + renderer + AppImage)
#   bun run package:linux (AppImage only)
set -euo pipefail
cd "$(dirname "$0")/../.."

APP_NAME=basalt
PRODUCT_NAME=Basalt
ICON_SET=apps/desktop/build/icons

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

UNPACKED=apps/desktop/dist-packages/linux-unpacked

if [[ -n "$APPIMAGE" ]]; then
  if [[ ! -f "$APPIMAGE" ]]; then
    echo "Error: AppImage not found: $APPIMAGE" >&2
    exit 1
  fi
  echo "==> Installing $APPIMAGE (extract-and-run launcher)"
  mkdir -p "$APP_DIR" "$BIN_PATH" "$APPS"
  install -m 755 "$APPIMAGE" "$APP_DIR/$PRODUCT_NAME.AppImage"
  cat > "$LAUNCHER" <<EOF
#!/bin/sh
set -e
exec "\$HOME/.local/lib/basalt/$PRODUCT_NAME.AppImage" --appimage-extract-and-run "\$@"
EOF
  chmod 755 "$LAUNCHER"
  INSTALLED="$APP_DIR/$PRODUCT_NAME.AppImage"
else
  if [[ ! -d "$UNPACKED" ]]; then
    cat >&2 <<EOF
Error: unpacked build not found at $UNPACKED

Build it first:
  bun run build:app        # or: bun run package:linux

Then re-run this script, or pass --appimage <path>.
EOF
    exit 1
  fi

  # Locate the app executable: electron-builder names it after the package
  # ("desktop") or the product, depending on config.
  EXEC_NAME=""
  for cand in "$PRODUCT_NAME" "desktop" "$APP_NAME"; do
    if [[ -x "$UNPACKED/$cand" && -f "$UNPACKED/$cand" ]]; then EXEC_NAME="$cand"; break; fi
  done
  if [[ -z "$EXEC_NAME" ]]; then
    EXEC_NAME=$(find "$UNPACKED" -maxdepth 1 -type f -executable -printf '%f\n' \
      | grep -vE '\.(so|pak|dat|bin|json|txt|html)$' | head -n 1)
  fi
  if [[ -z "$EXEC_NAME" ]]; then
    echo "Error: no executable found in $UNPACKED" >&2
    exit 1
  fi

  echo "==> Installing $UNPACKED (executable: $EXEC_NAME)"
  mkdir -p "$APP_DIR" "$BIN_PATH" "$APPS"
  rm -rf "$APP_DIR/app"
  # The AppImage is no longer used once the unpacked tree is installed.
  rm -f "$APP_DIR/$PRODUCT_NAME.AppImage"
  cp -a "$UNPACKED" "$APP_DIR/app"
  chmod +x "$APP_DIR/app/$EXEC_NAME"

  cat > "$LAUNCHER" <<EOF
#!/bin/sh
set -e
exec "\$HOME/.local/lib/basalt/app/$EXEC_NAME" "\$@"
EOF
  chmod 755 "$LAUNCHER"
  INSTALLED="$APP_DIR/app/$EXEC_NAME"
fi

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

echo "==> Installing icons from $ICON_SET"
if [[ ! -d "$ICON_SET" ]]; then
  cat >&2 <<EOF
Error: icon set not found at $ICON_SET

Generate it first:
  python3 scripts/platform/generate-brand-assets.py --icons
EOF
  exit 1
fi
# Drop icons from previous installs first (including the retired hexagon at
# small sizes), then install exactly the set the packager ships.
rm -f "$ICONS"/*/apps/"$APP_NAME".png
for file in "$ICON_SET"/*x*.png; do
  size=$(basename "$file" | cut -dx -f1)
  install -Dm644 "$file" "$ICONS/${size}x${size}/apps/$APP_NAME.png"
done
# HiDPI 1x/2x pairs: reuse the generated double-size PNG.
for size in 16 22 24 32 48; do
  double=$((size * 2))
  file="$ICON_SET/${double}x${double}.png"
  if [[ -f "$file" ]]; then
    mkdir -p "$ICONS/${size}x${size}@2x/apps"
    install -m644 "$file" "$ICONS/${size}x${size}@2x/apps/$APP_NAME.png"
  fi
done
rm -f "$HOME/.local/share/icons/$APP_NAME.png"

echo "==> Refreshing desktop and icon caches"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICONS" 2>/dev/null || true

echo "==> Installation complete!"
echo "    $LAUNCHER -> $INSTALLED"
echo "    Desktop entry: $APPS/$APP_NAME.desktop"
