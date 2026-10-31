#!/usr/bin/env bash
# Local install for Arch/Freedesktop systems.
# Builds the release binary and installs it plus proper XDG
# icon themes and desktop entries.
#
# Supports two editions side-by-side or individually:
#   1. cef    - Chromium Embedded Framework: rock-solid WebGL, ~800MB idle RAM.
#               Bundles CEF runtime shared libraries into ~/.local/lib/basalt-cef.
#               Executable: ~/.local/bin/basalt-cef
#   2. native - WebKitGTK: lightweight system webview, ~100MB idle RAM.
#               Uses system GTK/WebKit libraries; standalone binary in ~/.local/lib/basalt-native.
#               Executable: ~/.local/bin/basalt-native
#   3. all    - Builds and installs both editions side-by-side.
#
# Usage:
#   ./scripts/install-local.sh [--cef | --native | --all]
#   BASALT_EDITION=all ./scripts/install-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

APP_NAME=basalt
MARK=assets/branding/basalt-mark.svg
MARK_SMALL=assets/branding/basalt-mark-small.svg
BIN_SRC=target/release/tauri
BIN_DIR=$(dirname "$BIN_SRC")

CEF_APP_DIR="$HOME/.local/lib/basalt-cef"
NATIVE_APP_DIR="$HOME/.local/lib/basalt-native"
LEGACY_APP_DIR="$HOME/.local/lib/basalt"

BIN_PATH="$HOME/.local/bin"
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
    --all|-a|all|both)
      EDITION="all"
      shift
      ;;
    --help|-h)
      echo "Usage: $0 [--cef | --native | --all]"
      echo ""
      echo "Options:"
      echo "  --cef, -c       Install CEF (Chromium) edition"
      echo "  --native, -n    Install Native (WebKitGTK) edition"
      echo "  --all, -a       Install both editions side-by-side"
      echo "  --help, -h      Show this help message"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Usage: $0 [--cef | --native | --all]" >&2
      exit 1
      ;;
  esac
done

# If edition not provided, prompt interactively or abort in non-interactive shell
if [[ -z "$EDITION" ]]; then
  if [[ -t 0 ]]; then
    echo "=========================================================="
    echo " Choose Basalt edition to install:"
    echo "   1) CEF    (Chromium: 60 FPS WebGL, ~800MB RAM)"
    echo "   2) Native (WebKitGTK: lightweight system webview, ~100MB RAM)"
    echo "   3) Both   (Install basalt-cef & basalt-native side-by-side)"
    echo "=========================================================="
    read -r -p "Select edition [1-3]: " choice
    case "${choice}" in
      1|cef|CEF)
        EDITION="cef"
        ;;
      2|native|Native|NATIVE)
        EDITION="native"
        ;;
      3|all|ALL|both|BOTH)
        EDITION="all"
        ;;
      *)
        echo "Error: Invalid selection '${choice}'. Aborting." >&2
        exit 1
        ;;
    esac
  else
    echo "Error: Must specify edition via --cef, --native, --all, or BASALT_EDITION in non-interactive environment." >&2
    exit 1
  fi
fi

echo "==> Selected install target: $EDITION"

# Clean up legacy unversioned directory if present to reclaim disk space
if [[ -d "$LEGACY_APP_DIR" ]]; then
  echo "==> Removing legacy installation directory: $LEGACY_APP_DIR"
  rm -rf "$LEGACY_APP_DIR"
fi

mkdir -p "$BIN_PATH" "$APPS"

install_cef() {
  echo "==> Building release binary (CEF edition)"
  bun run build:app:cef

  echo "==> Installing app to $CEF_APP_DIR"
  CEF_FILES=(
    libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so
    libvulkan.so.1 chrome-sandbox vk_swiftshader_icd.json
    chrome_100_percent.pak chrome_200_percent.pak icudtl.dat
    resources.pak v8_context_snapshot.bin
  )
  mkdir -p "$CEF_APP_DIR/locales"
  for f in "${CEF_FILES[@]}"; do
    [[ -e "$BIN_DIR/$f" ]] || { echo "missing CEF runtime file: $BIN_DIR/$f" >&2; exit 1; }
    install -m 755 "$BIN_DIR/$f" "$CEF_APP_DIR/$f"
  done

  echo "==> Stripping CEF runtime (1.4 GB shipped unstripped)"
  for f in libcef.so libEGL.so libGLESv2.so libvk_swiftshader.so libvulkan.so.1 chrome-sandbox; do
    strip --strip-unneeded "$CEF_APP_DIR/$f" 2>/dev/null \
      || echo "  warning: strip failed for $f; shipping it unstripped" >&2
  done

  install -m 644 "$BIN_DIR"/locales/en-US.pak "$CEF_APP_DIR/locales/"
  install -m 755 "$BIN_SRC" "$CEF_APP_DIR/$APP_NAME"
  strip --strip-unneeded "$CEF_APP_DIR/$APP_NAME" 2>/dev/null || true

  # PATH wrapper for basalt-cef
  cat > "$BIN_PATH/basalt-cef" <<EOF
#!/bin/sh
exec "$CEF_APP_DIR/$APP_NAME" "\$@"
EOF
  chmod 755 "$BIN_PATH/basalt-cef"

  # Desktop entry for basalt-cef
  cat > "$APPS/basalt-cef.desktop" <<EOF
[Desktop Entry]
Name=Basalt (CEF)
Comment=Markdown Workspace & Knowledge Graph (Chromium/CEF)
Exec=$BIN_PATH/basalt-cef %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF
}

install_native() {
  echo "==> Building release binary (Native WebKitGTK edition)"
  bun run build:app:native

  echo "==> Installing app to $NATIVE_APP_DIR"
  mkdir -p "$NATIVE_APP_DIR"
  install -m 755 "$BIN_SRC" "$NATIVE_APP_DIR/$APP_NAME"
  strip --strip-unneeded "$NATIVE_APP_DIR/$APP_NAME" 2>/dev/null || true

  # PATH wrapper for basalt-native
  cat > "$BIN_PATH/basalt-native" <<EOF
#!/bin/sh
exec "$NATIVE_APP_DIR/$APP_NAME" "\$@"
EOF
  chmod 755 "$BIN_PATH/basalt-native"

  # Desktop entry for basalt-native
  cat > "$APPS/basalt-native.desktop" <<EOF
[Desktop Entry]
Name=Basalt (Native)
Comment=Markdown Workspace & Knowledge Graph (Native WebKitGTK)
Exec=$BIN_PATH/basalt-native %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF
}

case "$EDITION" in
  cef)
    install_cef
    # Default 'basalt' launcher points to CEF
    cat > "$BIN_PATH/$APP_NAME" <<EOF
#!/bin/sh
exec "$BIN_PATH/basalt-cef" "\$@"
EOF
    chmod 755 "$BIN_PATH/$APP_NAME"
    cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=Markdown Workspace & Knowledge Graph
Exec=$BIN_PATH/$APP_NAME %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF
    ;;
  native)
    install_native
    # If CEF not present, make default 'basalt' point to native
    if [[ ! -x "$BIN_PATH/basalt-cef" ]]; then
      cat > "$BIN_PATH/$APP_NAME" <<EOF
#!/bin/sh
exec "$BIN_PATH/basalt-native" "\$@"
EOF
      chmod 755 "$BIN_PATH/$APP_NAME"
      cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=Markdown Workspace & Knowledge Graph (Native)
Exec=$BIN_PATH/$APP_NAME %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF
    fi
    ;;
  all)
    install_cef
    install_native
    # Default 'basalt' launcher points to CEF
    cat > "$BIN_PATH/$APP_NAME" <<EOF
#!/bin/sh
exec "$BIN_PATH/basalt-cef" "\$@"
EOF
    chmod 755 "$BIN_PATH/$APP_NAME"
    cat > "$APPS/$APP_NAME.desktop" <<EOF
[Desktop Entry]
Name=Basalt
Comment=Markdown Workspace & Knowledge Graph
Exec=$BIN_PATH/$APP_NAME %U
Icon=$APP_NAME
Terminal=false
Type=Application
Categories=Office;Utility;Development;
EOF
    ;;
esac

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
echo "    Binaries available in $BIN_PATH:"
[[ -f "$BIN_PATH/basalt-cef" ]] && echo "      - basalt-cef    (CEF edition)"
[[ -f "$BIN_PATH/basalt-native" ]] && echo "      - basalt-native (Native WebKitGTK edition)"
[[ -f "$BIN_PATH/$APP_NAME" ]] && echo "      - basalt        (Default launcher -> $(readlink -f "$BIN_PATH/$APP_NAME" 2>/dev/null || echo "wrapper"))"
