#!/usr/bin/env bash
# The one local install path: rebuild and repackage from current source, then
# install the freshly packaged unpacked tree.
#
# `bun run install:local`:
#   1. runs `bun run release` — the gates, release addon, renderer, minified
#      host and electron-builder packaging, in one chain;
#   2. installs only the unpacked tree that step just produced.
#
# The unpacked tree stays the default (and only) local target: measured
# cold-to-renderer 264 ms versus 12.6 s of AppImage self-extraction. The
# AppImage is still built by `release` as the distribution artifact; it is not
# a second install path.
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
UNPACKED=apps/desktop/dist-packages/linux-unpacked

usage() {
  cat <<EOF
Usage: $0 [--help]

Rebuilds and repackages the current source with \`bun run release\`, then
installs the freshly packaged unpacked tree. There is no alternative path.

Options:
  --help, -h    Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

# Discard any previous tree first: a gate failure below must never leave a
# stale renderer behind for the install step to copy.
echo "==> Discarding any previously packaged tree"
rm -rf "$UNPACKED"

echo "==> Releasing current source (bun run release)"
bun run release

if [[ ! -d "$UNPACKED" ]]; then
  echo "Error: release did not produce $UNPACKED" >&2
  exit 1
fi

# electron-builder names the executable after the product ("Basalt") or the
# package ("desktop"), depending on config.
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
cp -a "$UNPACKED" "$APP_DIR/app"
chmod +x "$APP_DIR/app/$EXEC_NAME"

cat > "$LAUNCHER" <<EOF
#!/bin/sh
set -e
exec "\$HOME/.local/lib/basalt/app/$EXEC_NAME" "\$@"
EOF
chmod 755 "$LAUNCHER"
INSTALLED="$APP_DIR/app/$EXEC_NAME"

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
