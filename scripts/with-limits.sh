#!/usr/bin/env bash
# Run a command under cgroup CPU/memory caps so heavy builds and tests can't
# freeze the laptop when several agents run them at once.
#
#   with-limits.sh <light|heavy> <command...>
#
#   light — tests, clippy:        4 cores,  5G high,  7G max,  1G swap
#   heavy — tauri/vite builds:    6 cores,  8G high, 11G max,  2G swap
#
# MemoryHigh throttles + reclaims at the high watermark; MemoryMax is the
# backstop that OOM-kills *inside this scope* instead of swap-thrashing the
# whole machine. Worst case a build dies and BASALT_LIMITS=0 reruns it
# uncapped — the laptop stays responsive either way.
#
# Escapes: BASALT_LIMITS=0 skips the caps entirely; plain `cargo -j<N>`
# overrides the repo jobs cap for one run. CI hosts without a systemd
# --user bus fall back to plain execution automatically.
set -euo pipefail

profile=$1
shift
case $profile in
  light) cpu=400%;  high=5G;  max=7G;  swap=1G ;;
  heavy) cpu=600%;  high=8G;  max=11G; swap=2G ;;
  *) echo "with-limits: unknown profile '$profile' (want light|heavy)" >&2; exit 2 ;;
esac

if [ "${BASALT_LIMITS:-1}" = 0 ] \
  || [ -n "${CI:-}" ] \
  || ! command -v systemd-run >/dev/null 2>&1 \
  || ! systemd-run --user --scope true >/dev/null 2>&1; then
  exec "$@"
fi

exec systemd-run --user --scope --quiet \
  -p CPUQuota="$cpu" \
  -p MemoryHigh="$high" \
  -p MemoryMax="$max" \
  -p MemorySwapMax="$swap" \
  -- "$@"
