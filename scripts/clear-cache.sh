#!/usr/bin/env bash
# Clears all Basalt caches and app config.
# Tier 1 — app config (last_vault, settings):  <app-data>/config.json
# Tier 2 — regeneratable caches:
#   - Vault database cache  (<app-cache>/*_<hash>.redb)
#   - Vault metadata cache  (<app-cache>/*.bincode, <app-cache>/*.json)
#   - Tantivy search index  (<app-cache>/search_<hash>/)
#   - CEF / webview runtime (<app-cache>/cef/, shader caches, WebKit caches)
#
# After running: app will show the vault picker on next launch.
# Does NOT touch vault/.basalt/ (Tier 3 — per-vault workspace state).

set -euo pipefail

# Resolve the real bundle identifier from tauri.conf.json so this never drifts
# out of sync with the on-disk folder Tauri uses. It previously hardcoded
# "com.basalt.app" after the identifier became "com.basalt.desktop", which
# silently deleted the wrong directory and left last_vault set (vault picker
# never appeared). Derived at runtime to prevent recurrence.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONF_FILE="$SCRIPT_DIR/../apps/tauri/src-tauri/tauri.conf.json"
APP_ID="$(grep -m1 '"identifier"' "$CONF_FILE" 2>/dev/null | sed -E 's/.*"identifier"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/' || true)"
if [[ -z "$APP_ID" ]]; then
  echo "warning: could not read identifier from $CONF_FILE; falling back to com.basalt.desktop" >&2
  APP_ID="com.basalt.desktop"
fi

# Resolve platform-specific Tauri app directories.
case "$(uname -s)" in
  Darwin)
    CACHE_DIR="$HOME/Library/Caches/$APP_ID"
    DATA_DIR="$HOME/Library/Application Support/$APP_ID"
    ;;
  Linux)
    CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/$APP_ID"
    DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/$APP_ID"
    ;;
  MINGW*|MSYS*|CYGWIN*)
    CACHE_DIR="${LOCALAPPDATA:-$USERPROFILE/AppData/Local}/$APP_ID"
    DATA_DIR="${APPDATA:-$USERPROFILE/AppData/Roaming}/$APP_ID"
    [[ -d "$CACHE_DIR/cache" ]] && CACHE_DIR="$CACHE_DIR/cache"
    [[ -d "$DATA_DIR/data" ]] && DATA_DIR="$DATA_DIR/data"
    ;;
  *)
    echo "Unsupported platform: $(uname -s)" >&2
    exit 1
    ;;
esac

REMOVED=0

# ── Legacy cleanup ────────────────────────────────────────────────────────────
# Remove data/cache left under old identifiers so stale files from prior runs
# don't linger after bundle ID changes.
for LEGACY in "com.basalt.app" "basalt"; do
  for D in "$DATA_DIR/../$LEGACY" "$CACHE_DIR/../$LEGACY"; do
    if [[ -d "$D" && "$D" != "$DATA_DIR" && "$D" != "$CACHE_DIR" ]]; then
      echo "  Removing legacy app dir: $(basename "$D")"
      rm -rf "$D"
      REMOVED=$((REMOVED+1))
    fi
  done
done

# ── Tier 1: app config & state ───────────────────────────────────────────────
CONFIG_FILE="$DATA_DIR/config.json"
if [[ -f "$CONFIG_FILE" ]]; then
  echo "  Removing app config: config.json (last_vault, settings)"
  rm -f "$CONFIG_FILE"
  REMOVED=$((REMOVED+1))
fi

for INSTANCE_FILE in "$DATA_DIR"/instance*.json; do
  if [[ -f "$INSTANCE_FILE" ]]; then
    echo "  Removing instance socket: $(basename "$INSTANCE_FILE")"
    rm -f "$INSTANCE_FILE"
    REMOVED=$((REMOVED+1))
  fi
done

for D in "$DATA_DIR/CacheStorage" "$DATA_DIR/WebKitCache"; do
  if [[ -d "$D" ]]; then
    echo "  Removing webview cache: $(basename "$D")"
    rm -rf "$D"
    REMOVED=$((REMOVED+1))
  fi
done

# ── Tier 2: regeneratable caches ─────────────────────────────────────────────
if [[ -d "$CACHE_DIR" ]]; then
  # Vault database cache (redb)
  while IFS= read -r -d '' f; do
    echo "  Removing vault database: $(basename "$f")"
    rm -f "$f"
    REMOVED=$((REMOVED+1))
  done < <(find "$CACHE_DIR" -maxdepth 1 -name '*.redb' -print0)

  # Vault metadata cache (legacy bincode / json)
  while IFS= read -r -d '' f; do
    echo "  Removing vault cache: $(basename "$f")"
    rm -f "$f"
    REMOVED=$((REMOVED+1))
  done < <(find "$CACHE_DIR" -maxdepth 1 \( -name '*.bincode' -o -name '*.json' \) -print0)

  # Tantivy search index directories
  while IFS= read -r -d '' d; do
    echo "  Removing search index: $(basename "$d")"
    rm -rf "$d"
    REMOVED=$((REMOVED+1))
  done < <(find "$CACHE_DIR" -maxdepth 1 -type d -name 'search_*' -print0)

  # CEF webview runtime cache
  if [[ -d "$CACHE_DIR/cef" ]]; then
    echo "  Removing CEF cache: cef"
    rm -rf "$CACHE_DIR/cef"
    REMOVED=$((REMOVED+1))
  fi

  # Any remaining runtime/shader caches in CACHE_DIR
  while IFS= read -r -d '' item; do
    echo "  Removing runtime cache: $(basename "$item")"
    rm -rf "$item"
    REMOVED=$((REMOVED+1))
  done < <(find "$CACHE_DIR" -mindepth 1 -maxdepth 1 -print0)
fi

if [[ $REMOVED -eq 0 ]]; then
  echo "Nothing to clear — already clean."
else
  echo "Done. Removed $REMOVED item(s). App will show vault picker on next launch."
fi
