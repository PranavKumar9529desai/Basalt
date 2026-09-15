#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems (replaces the old install:local
# one-liner). Builds the release binary and installs it plus a proper XDG
# icon theme and desktop entry.
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME=basalt
MARK=assets/branding/basalt-mark.svg
MARK_SMALL=assets/branding/basalt-mark-small.svg
BIN_SRC=target/release/tauri
ICONS="$HOME/.local/share/icons/hicolor"
APPS="$HOME/.local/share/applications"

echo "==> Building release binary"
bun run --cwd apps/tauri tauri build --no-bundle

echo "==> Installing binary"
install -m 755 "$BIN_SRC" "$HOME/.local/bin/$APP_NAME"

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
# Legacy single-file icon this install previously wrote; no longer referenced.
rm -f "$HOME/.local/share/icons/$APP_NAME.png"

echo "==> Writing desktop entry (Icon=$APP_NAME -> theme lookup)"
cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=Markdown Workspace & Knowledge Graph
Exec=$HOME/.local/bin/basalt
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF

echo "==> Refreshing caches"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICONS" 2>/dev/null || true

echo "==> Done. Log out/in or restart the shell so the icon cache picks up the new sizes."