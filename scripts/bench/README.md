# Basalt Benchmark Runner Guide

Canonical guide for building, diagnosing, and running packaged (`VITE_BENCH=1`) benchmarks.

## 1. Quick Start

```bash
bun run bench:doctor                          # 1. Pre-flight check (binary, freshness, display, reports dir)
bun run build:bench                           # 2. Full unpacked bench build (Rust addon + renderer + host + dir)
bun run build:bench:fast                      #    Fast TS/renderer-only refresh (skips Cargo when Rust unchanged)
bun run bench:prod -- --bench tti             # 3. Run one surface against the cached 25k vault
bun run bench:prod -- --bench document-preview --tier markdown  # Isolate one tier
```

## 2. Build Isolation

- `build:renderer:bench` outputs to `apps/desktop/dist-bench/renderer` (never overwriting `apps/desktop/dist/renderer`), so production bundle tests (`chunks.test.ts`) stay green.
- `package:linux:bench` packages an unpacked Linux tree (`--linux dir`) at `apps/desktop/dist-packages/linux-unpacked/desktop` without AppImage compression, and records `resources/bench-meta.json`.

## 3. `bench:prod` Defaults & Flags

- **25k vault by default:** Reuses `<TMPDIR>/basalt-bench-vault-25k` (auto-generated via [fixture-vault.ts](./fixture-vault.ts)). Passing a vault with `< 25,000` notes fails fast unless `--small-vault` is explicit.
- **Ephemeral DevTools port:** Allocates a free local port when `--port` is omitted (never collides with `agent:dev` on `9222`).
- **Live progress & phase watchdog:** Streams `[memory] progress surface=… tier=… phase=… event=…` from `bench-progress.json` and aborts if a phase stalls for `60s` (`--phase-timeout <ms>`, `0` disables).
- **XWayland on Linux:** Automatically sets `ELECTRON_OZONE_PLATFORM_HINT=x11` when `DISPLAY` is set to avoid Wayland `wl_surface.frame` rAF stalls on unfocused/off-workspace windows.
- **Archive output:** Writes verbatim reports, `vault-manifest.json`, and `run.json` (with SHA-256 hashes) into `--out` (default `target/prod-bench/<label>`).

## 4. Editor Isolation & Scorecards

- `bun run bench:editor-isolation -- --out docs/benchmarks/<date>-editor-isolation`
- `bun run bench:scorecard -- --run <r1> --run <r2> --baseline-tier <t1> --probe-tier <t2> --label <l> --out <dir>`
- `bun run bench:scorecard --check <archive>/scorecard.json`

## 5. Troubleshooting

- **Stalled phase:** Isolate with `--bench <surface> --tier <tier>`, or debug interactively with `bun run agent:dev` + `bun run agent:call`.
- **Report dir mismatch:** Unset `BASALT_REPORTS_DIR`; Rust always writes to `<TMPDIR>/basalt-reports`.
