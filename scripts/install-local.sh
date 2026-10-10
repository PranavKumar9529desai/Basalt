#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems (replaces the old install:local
# one-liner). Builds the release binary and installs it plus a proper XDG
# icon theme and desktop entry.
#
# The app is Chromium(CEF)-based: the binary links libcef.so through RUNPATH
# $ORIGIN and tauri-runtime-cef resolves the rest of the runtime (paks,
# icudtl.dat, locales/) via LibraryLoader against current_exe(). Everything
# must therefore sit beside the executable, so the install puts the app in
# ~/.local/lib/basalt and leaves a one-line wrapper on PATH.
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

echo "==> Building release binary"
bun run --cwd apps/tauri tauri build --no-bundle

echo "==> Installing app to $APP_DIR"
# Runtime files cef-dll-sys stages next to the profile binary; the dynamic
# loader ($ORIGIN RUNPATH) and CEF's own resource lookup both read them from
# the executable's directory, so they must ship with the app.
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
# cef-builds ships libcef.so unstripped: 1.4 GB, of which ~1.15 GB is debug
# info and symbol tables nothing here symbolicates. --strip-unneeded keeps the
# dynamic symbol table (the C API the Rust bindings call, $ORIGIN RUNPATH
# resolution, dlopen), so it is load-safe; the staged copy in target/release
# stays unstripped for crash triage.
echo "==> Stripping CEF runtime (1.4 GB shipped unstripped)"
for f in libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so libvulkan.so.1 chrome-sandbox; do
  strip --strip-unneeded "$APP_DIR/$f" 2>/dev/null \
    || echo "  warning: strip failed for $f; shipping it unstripped" >&2
done
# Only `locale` from CefSettings picks a pak, and nothing here sets it, so CEF
# stays on its en-US default; the other 219 paks were ~50 MB of dead weight
# (the bundler upstream ships en-US only).
install -m 644 "$BIN_DIR"/locales/en-US.pak "$APP_DIR/locales/"
install -m 755 "$BIN_SRC" "$APP_DIR/$APP_NAME"

# PATH wrapper: previous installs dropped a real binary here, so rewrite the
# file (a symlink would send glibc $ORIGIN lookup to the wrong directory).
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
# Legacy single-file icon this install previously wrote; no longer referenced.
rm -f "$HOME/.local/share/icons/$APP_NAME.png"

echo "==> Writing desktop entry (Icon=$APP_NAME -> theme lookup)"
cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=Markdown Workspace & Knowledge Graph
Exec=$APP_DIR/$APP_NAME
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF

echo "==> Refreshing caches"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -f -t "$ICONS" 2>/dev/null || true

echo "==> Done. Log out/in or restart the shell so the icon cache picks up the new sizes."