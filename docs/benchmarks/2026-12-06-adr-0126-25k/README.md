# 25k packaged ADR-0126 verification — 2026-12-06

- Run: `adr-0126-25k` (`note-open`, `graph`, `search`, `tti`) on the packaged bench binary
- Timestamp: 2026-12-06T10:52:36Z – 2026-12-06T10:54:50Z
- Commit: `71eb04c7e` (local `main`, ADR-0126 phases 1–5)
- Binary: `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, prod-minified)
- Vault: `target/bench-vault-25k` (25,000 deterministic fixture notes, `sha256: 538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`)
- Environment: Linux x86_64, Electron 45.5.0, Chrome 156, 16 threads, XWayland (`ELECTRON_OZONE_PLATFORM_HINT=x11`)

## Memory footprint (`note-open` post-run)

- Total: **7 processes, 671.7 MB PSS**, 1157.9 MB RSS, 533.5 MB USS (renderer JS heap: **53.8 / 55.6 MB**, 1357 DOM nodes)

## Headline comparison vs `2026-11-27-25k`

| Surface / phase | Tier | Baseline p50 / p95 (`2026-11-27-25k`) | ADR-0126 p50 / p95 |
| --- | --- | ---: | ---: |
| `note-open` / `open-cold` | 1KB | 61.60 / 253.20 ms | **33.70 / 44.70 ms** |
| `note-open` / `warm-switch` | 1KB | 77.80 / 94.40 ms | **41.20 / 53.20 ms** |
| `note-open` / `open-cold` | 10KB | 63.40 / 80.60 ms | **33.70 / 42.20 ms** |
| `note-open` / `open-cold` | 100KB | 60.70 / 89.40 ms | **38.40 / 53.00 ms** |
| `note-open` / `open-cold` | 100KB-math | 94.70 / 118.80 ms | **34.50 / 42.80 ms** |
| `note-open` / `open-cold` | 100KB-media | 78.90 / 325.80 ms | **34.70 / 41.50 ms** |
| `note-open` / `open-cold` | 500KB | 81.20 / 308.80 ms | **50.10 / 51.80 ms** |
| `note-open` / `open-cold` | 1MB | 129.00 / 379.40 ms | **50.20 / 61.50 ms** |
| `note-open` / `warm-switch` | 1MB | 133.90 / 180.60 ms | **43.10 / 49.10 ms** |
| `graph` / `pan` | vault (25k) | — | **16.50 / 18.00 ms** (`commitP50: 0.50 ms`) |
| `graph` / `zoom` | vault (25k) | — | **16.70 / 18.00 ms** (`commitP50: 0.20 ms`) |
| `search` / `keystroke` | 100KB | — | **10.80 / 12.00 ms** (`commitP50: 0.10 ms`) |
| `tti` / process `spawn → painted` | 25k vault | — | **539.7 ms** (target `<800 ms`) |

## Files

- `bench-note-open.md`, `note-open-trace.md` — note-open latency & trace across all 8 tiers
- `bench-graph.md`, `graph-trace.md` — 25k graph open/pan/zoom/drag & trace
- `bench-search.md` — search modal latency across 4KB / 40KB / 100KB tiers
- `bench-tti.md`, `tti-report.md` — packaged boot & TTI breakdown
- `memory-attribution.md`, `memory-attribution.json` — process-tree PSS/RSS/USS after `note-open`
- `vault-manifest.json` — deterministic 25,000-note fixture manifest
