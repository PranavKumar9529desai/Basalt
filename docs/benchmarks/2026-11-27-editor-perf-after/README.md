# `editor-perf-after` — 25k editor & note-open verification

Run of the `feat/editor-note-open-perf` branch at `1132aa14` against the same
25,000-note vault and `VITE_BENCH=1` packaged Linux binary used by
[`2026-11-27-lens-verify-25k/`](../2026-11-27-lens-verify-25k/). Reports in this
folder are copied verbatim from the harness output directory; no archived
number was edited.

## Command

```bash
env -u ELECTRON_RUN_AS_NODE WAYLAND_DISPLAY=wayland-1 \
  XDG_SESSION_TYPE=wayland ELECTRON_OZONE_PLATFORM_HINT=wayland \
  TMPDIR="$PWD/target/bench-reports" \
  bun scripts/bench/memory-attribution.ts \
    --vault /tmp/opencode/basalt-bench-vault-t134 --label editor-perf-after \
    --bench all \
    --binary apps/desktop/dist-packages/linux-unpacked/desktop \
    --port 9344 --arg --no-sandbox --arg --remote-debugging-port=9344
```

## p95: baseline → after

| Surface / Tier / Phase | Baseline | After | Change | Gate |
| --- | ---: | ---: | ---: | --- |
| `editor-isolation` `base:1MB` frame | 72.20 ms | 31.10 ms | −56.9% | miss (≤ 16.67) |
| `editor-isolation` `base:1MB` dispatch | 34.10 ms | 23.10 ms | −32.3% | miss (< 2.00) |
| `editor-isolation` `+live-preview:1MB` frame | 113.50 ms | 65.10 ms | −42.6% | miss |
| `editor-isolation` `full:1MB` frame | 104.60 ms | 51.50 ms | −50.8% | miss |
| `editor-typing` `heavy-mixed:1MB` prose frame | 1,417.20 ms | 1,044.30 ms | −26.3% | miss |
| `editor-typing` `heavy-mixed:1MB` prose dispatch | 386.00 ms | 72.10 ms | −81.3% | miss |
| `editor-typing` `100KB` delete-burst frame | 31,806.40 ms | 22.40 ms | −99.9% | near (≤ 16.67) |
| `editor-typing` `1MB` delete-burst frame | 13,185.20 ms | 1,023.90 ms | −92.2% | miss |
| `editor-layout` `100KB` blocks frame | 49,298.70 ms | 20.00 ms | −100.0% | near |
| `editor-layout` `100KB` blocks dispatch | 17,764.20 ms | 4.40 ms | −100.0% | near (< 4.00) |
| `note-open` `1KB` warm-switch | 192.60 ms | 59.10 ms | −69.3% | miss (< 33.34) |
| `note-open` `10KB` warm-switch | 271.30 ms | 56.70 ms | −79.1% | miss |
| `note-open` `1MB` warm-switch | 197.70 ms | 67.00 ms | −66.1% | miss |
| `note-open` `1MB` open-cold | 76.70 ms | 63.10 ms | −17.7% | **pass (< 80.00)** |
| `note-open` `10KB` open-cold | 352.60 ms | 46.20 ms | −86.9% | **pass** |

Memory after the run: 841.9 MB PSS / 1,290.9 MB RSS (baseline 711.5 MB PSS /
1,103.2 MB RSS) — **above** the baseline footprint, so the memory gate is not
met. Renderer PSS moved only slightly (313.3 → 319.0 MB).

## Verdict

The catastrophic bottlenecks are gone: the 31.8 s `delete-burst` frame dropped
to 22.4 ms and the 49.3 s `layout:blocks` frame to 20 ms. The 2 ms dispatch and
33.34 ms warm-switch targets are **not yet met**; the remaining cost is still
in live-preview rebuilds (1.04 builds/key at 1 MB), parse and mount rather than
unbounded DOM or fold scans.
