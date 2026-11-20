#!/usr/bin/env bash
# Install a Basalt WASM plugin into a vault's community-plugins directory.
#
# NOTE FOR AGENTS: this is the sanctioned way to get a plugin into a vault so
# it shows up in Settings -> Community Plugins. The host only discovers
# plugins at boot from `<vault>/.basalt/plugins/<id>/{manifest.json,plugin.wasm}`,
# and discovery REQUIRES the directory name to equal the manifest `id`
# (apps/plugins/host/src/discovery.rs). Do NOT hand-place plugins elsewhere
# or rename install dirs. Pairs with the authoring guide
# docs/wayfinder/INSTRUCTIONS_FOR_PLUGIN_DEVELOPMENT.md.
#
# Usage:
#   scripts/platform/install-plugin.sh <vault_path> <plugin_crate_dir> [--force] [--no-build]
#
# - Builds the plugin for wasm32-wasip2 (unless --no-build or already built),
#   then copies plugin.wasm + manifest.json into <vault>/.basalt/plugins/<id>/.
# - The install directory is taken from the manifest `id` (must match the
#   directory name for host discovery), never from the crate directory name.
# - Safe on reinstall: existing installs are overwritten only with --force or
#   an interactive confirm; an existing empty directory is reused.
set -euo pipefail

V="$1"; CRATE="${2:?usage: install-plugin.sh <vault_path> <plugin_crate_dir> [--force] [--no-build]}"
FORCE=0; NO_BUILD=0
for a in "${@:3}"; do
  case "$a" in
    --force) FORCE=1 ;;
    --no-build) NO_BUILD=1 ;;
    *) echo "unknown flag: $a" >&2; exit 2 ;;
  esac
done

if [[ ! -d "$V" ]]; then
  echo "error: vault path is not a directory: $V" >&2; exit 1
fi
if [[ ! -f "$CRATE/manifest.json" ]]; then
  echo "error: no manifest.json in $CRATE" >&2; exit 1
fi
if [[ ! -f "$CRATE/Cargo.toml" ]]; then
  echo "error: no Cargo.toml in $CRATE (plugin crates are cargo crates)" >&2; exit 1
fi

# Manifest id is the discovery handle — install dir MUST equal it.
ID=$(sed -n 's/^[[:space:]]*"id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CRATE/manifest.json" | head -1)
if [[ -z "$ID" ]]; then
  echo "error: manifest.json has no \"id\" field" >&2; exit 1
fi

# Wasm artifact name: package name with dashes -> underscores.
NAME=$(sed -n 's/^name[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$CRATE/Cargo.toml" | head -1)
if [[ -z "$NAME" ]]; then
  echo "error: Cargo.toml has no package name" >&2; exit 1
fi
WASM="$CRATE/target/wasm32-wasip2/release/${NAME//-/_}.wasm"

if [[ "$NO_BUILD" -eq 0 ]]; then
  echo "==> Building $NAME (wasm32-wasip2, release)"
  cargo build --manifest-path "$CRATE/Cargo.toml" --target wasm32-wasip2 --release
  if [[ -f "$CRATE/ui/package.json" && ( ! -d "$CRATE/ui/dist" || "$FORCE" -eq 1 ) ]]; then
    echo "==> Building bundled leaf/view UI ($CRATE/ui)"
    (cd "$CRATE/ui" && bun install && bun run build)
  fi
fi
DEST="$V/.basalt/plugins/$ID"
if [[ -d "$DEST" ]] && { [[ -f "$DEST/plugin.wasm" ]] || [[ -f "$DEST/manifest.json" ]]; }; then
  if [[ "$FORCE" -eq 0 ]]; then
    read -r -p "==> $DEST already contains an install. Overwrite? [y/N] " ans
    if [[ "${ans:-n}" != [yY] ]]; then
      echo "aborted."; exit 0
    fi
  fi
fi

mkdir -p "$DEST"
cp "$WASM" "$DEST/plugin.wasm"
cp "$CRATE/manifest.json" "$DEST/manifest.json"
if [[ -d "$CRATE/ui" ]]; then
  rm -rf "$DEST/ui"
  mkdir -p "$DEST/ui"
  if [[ -d "$CRATE/ui/dist" ]]; then
    cp -r "$CRATE/ui/dist/." "$DEST/ui/"
  else
    cp "$CRATE/ui/index.html" "$DEST/ui/index.html"
  fi
  echo "==> Installed bundled leaf/view UI into $DEST/ui"
fi
echo "==> Installed $ID into $DEST"
echo "    Restart Basalt to load it (plugins are discovered at boot)."