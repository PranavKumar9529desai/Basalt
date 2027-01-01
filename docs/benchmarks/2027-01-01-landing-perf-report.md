# Landing Performance Measurement — Basalt vs Obsidian (1k / 5k / 25k)

- **Date:** 2027-01-01
- **Basalt build:** `8bb8adba7f941f83f6890af2bc61c28583244cad` (packaged Linux production build, `viteBench: true`, `apps/desktop/dist-packages/linux-unpacked/desktop`)
- **Obsidian:** 1.16.2 (isolated profiles using the existing `obsidian-1.16.2.asar` bundle; 7-process Electron tree)
- **Machine:** Linux x86_64, 16 threads, NVIDIA GeForce RTX 2050, X11/XWayland, btrfs `/home`
- **Goal:** Paired, same-machine, same-vault measurements for the landing page speed section at ~1k, 5k, and 25k notes.
- **Raw artifacts:** [`2027-01-01-landing-perf/`](./2027-01-01-landing-perf/) (`basalt-tti-summary.json`, `basalt-cold-index-runs.json`, `obsidian-summary.json`, verbatim TTI reports, verbatim Obsidian result JSONs)

## Vaults

| Label | Vault | Visible files | Markdown notes | Visible bytes | Obsidian community plugins |
| --- | --- | ---: | ---: | ---: | --- |
| 1k | Copy of `~/Documents/obsidian` (`.git` excluded) | 684 | 621 | 16.58 MB | 11 (vault's existing set) |
| 5k | Generated deterministic fixture (`scripts/bench/fixture-vault.ts`, 5,000 notes) + copied `.obsidian` | 5,001 | 5,000 | 1.03 MiB | 1 (`obsidian-excalidraw-plugin`) |
| 25k | Copy of `~/Documents/temp_vault_1` (`vault-obsidian`) | 25,042 | 25,028 | 139.84 MB (138.2 MB raw Markdown per Rust archive) | 1 (`obsidian-excalidraw-plugin`) |

Visible counts exclude hidden directories (`.obsidian`, `.basalt`, etc.). Obsidian reported `684 / 621`, `5,001 / 5,000`, and `25,042 / 25,028` files/markdown notes respectively. The 5k fixture manifest SHA-256 is `5eda735f4e10a2cccb63d969831f5cad956fc7c39d775a9cf769dacf4321ecec`.

## Definitions

- **Basalt startup TTI (work):** renderer navigation start → layout done/flushed. **Obsidian layout:** renderer navigation start → `workspace.layoutReady`. Both are compositor-independent, so they compare the same "interactive shell is ready" milestone. Basalt webview painted TTI and process-anchored TTI are recorded in raw JSON but are not used for the cross-app comparison because off-workspace windows add variable compositor frame waits.
- **First full index:** process launch → indexing complete, with a fresh isolated app profile and cache for every cold run. Basalt marker is `[index] complete` on stdout (after search/graph/VaultDb commit and event emit); Obsidian marker is `metadataCache.initialized && inProgressTaskCount === 0 && isCacheClean() === true` with the expected file count visible. OS file cache stays warm between runs.
- **Post-index memory:** summed PSS of the full app process tree from `/proc/<pid>/smaps_rollup` after indexing completes and the app settles.
- **Ranges:** min–max over repeated runs; medians shown where repeated runs exist. Lower is better.

## App-level comparison

### 25,039-note vault (primary comparison, cold profile/cache)

| Metric | Basalt | Obsidian 1.16.2 |
| --- | ---: | ---: |
| Interactive layout (nav → layout) | **291.9–623.2 ms**; median 365.5 ms (n=8) | **2,646.1–2,905.3 ms**; median 2,683.6 ms (n=3) |
| Launch → first full index complete (wall) | **2,595–2,980 ms**; median 2,728 ms (n=17 clean runs) | **28,852.8–30,900.7 ms**; median 30,571.9 ms (n=3) |
| Index complete (nav clock) | n/a (marker is process wall) | 27,786.8–29,686.6 ms; median 29,586.3 ms (n=3) |
| Post-index PSS (7 processes) | **567.2–589.8 MB**; median 577.2 MB (n=8) | **1,511.1–1,518.8 MB**; median 1,515.1 MB (n=3) |
| Post-index RSS | 1,053.1–1,078.2 MB | 1,899.4–1,905.7 MB |

Additional 25k observations:
- Basalt `TTI (webview)` nav → painted: 355.3–1,465.8 ms (median 675.0 ms, n=8); `TTI (process anchored)` spawn → painted: 270.8–1,365.7 ms; off-workspace compositor wait `ws: layout done → frame1 start`: 11.4–1,027.9 ms. Recorded verbatim; not a failure of the app.
- Basalt TTI work split includes `boot_total` offline processes and one `workspace_db_open` run at 416.5 ms (r4, 623.2 ms TTI work); typical boot sync was 20.8–36.5 ms.
- Obsidian cold layout wall (spawn → layout-ready): 3,708.8–3,985.9 ms (n=3); warm relaunch (`obs-warm-r2`, same profile): layout wall 4,459.1 ms, index wall 10,507.1 ms, PSS 1,147.4 MB.
- Obsidian restricted mode (community plugins disabled) on the same 25k vault, clean run (`obs-restricted-r1`): layout nav 2,871.3 ms (wall 4,168.9 ms), index wall 33,010.9 ms (nav 31,709.1 ms), PSS 1,500.2 MB. Removing the Excalidraw plugin did not narrow the gap.

### Scaling across vault sizes (both apps, cold profile/cache)

| Vault | Basalt interactive | Obsidian interactive | Basalt first index (wall) | Obsidian first index (wall) | Post-index PSS Basalt / Obsidian |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1k — 621 notes (n=3) | **260.5–351.3 ms**; median 311.1 | **1,667.1–1,921.6 ms**; median 1,680.1 | **719–759 ms**; median 744 (n=3 clean) | **4,076.6–4,677.4 ms**; median 4,081.3 | 512.0–517.9 / 529.1–530.3 MB |
| 5k — 5,000 notes (n=3) | **286.5–396.1 ms**; median 312.5 | **1,570.1–1,874.9 ms**; median 1,584.5 | **669–805 ms**; median 746 (n=5) | **6,592.0–6,798.8 ms**; median 6,709.4 | 479.3–517.9 / 647.5–650.3 MB |
| 25k — 25,039 notes | **291.9–623.2 ms**; median 365.5 (n=8) | **2,646.1–2,905.3 ms**; median 2,683.6 (n=3) | **2,595–2,980 ms**; median 2,728 (n=17 clean) | **28,852.8–30,900.7 ms**; median 30,571.9 (n=3) | 567.2–589.8 / 1,511.1–1,518.8 MB |

Obsidian index nav clocks for the smaller vaults: 1k `3,002.2–3,247.3 ms`, 5k `5,481.2–5,699.7 ms`; layout wall clocks: 1k `2,741.6–3,352.4 ms`, 5k `2,678.4–2,974.8 ms`.

### Derived ratios shown on the landing page

Computed from the medians and min–max ranges above (`obsidian median ÷ basalt median`; floor is `obsidian min ÷ basalt max`, i.e. slowest Basalt run vs fastest Obsidian run). Lower is better for time and memory.

| Vault | Metric | Median ratio | Worst-case floor |
| --- | --- | ---: | ---: |
| 1k — 621 notes | Interactive layout | 5.4× faster | 4.7× |
| 1k — 621 notes | First full index | 5.5× faster | 5.4× |
| 1k — 621 notes | Post-index PSS | 1.02× less (displayed as parity) | 1.02× |
| 5k — 5,000 notes | Interactive layout | 5.1× faster | 4.0× |
| 5k — 5,000 notes | First full index | 9.0× faster | 8.2× |
| 5k — 5,000 notes | Post-index PSS | 1.3× less | 1.25× |
| 25k — 25,039 notes | Interactive layout | 7.3× faster | 4.2× |
| 25k — 25,039 notes | First full index | 11.2× faster | 9.7× |
| 25k — 25,039 notes | Post-index PSS | 2.6× less | 2.6× |

Memory growth from 621 to 25,039 notes (40× more notes): Basalt median `517 → 577 MB` (`+12%`), Obsidian median `530 → 1,515 MB` (`+186%`).

## Rust engine benchmarks (archived release runs, 25,039-note vault)

From [`2026-12-30-rust-sota-705-report.md`](./2026-12-30-rust-sota-705-report.md) and [`2026-12-30-rust-sota-694-report.md`](./2026-12-30-rust-sota-694-report.md), release build on the same vault:

- Cold parse `184–233.9 ms` (median 193.6 ms); Tantivy cold index `950–1,130 ms`; VaultDb persist `102.28–103.45 ms`; graph snapshot `32.08–32.57 ms`; Tier-1 cold boot sync `56.37–57.67 ms`; vault cache net RSS `19.26–19.70 MB`.
- Warm hydration `20.45–23.40 ms`; 1.59 MB binary note bundle mean `10.88–10.95 ms`; scoped search `2.002–2.007 ms`; DQL table query `4.43 ms`; task panel query `1.08 ms`; Bases filter+sort `40.76 ms`.
- Archived 25k TTI runs before this session: process-anchored `527.1–614.6 ms` / webview `602.8–688.9 ms` (Stage 4), and post-remediation webview `680.4–1,020.8 ms` with off-workspace frame waits; the fresh 8-run range above is from the current packaged build.

## Outliers and methodology notes

- **Basalt 25k cold full-index:** 24 runs recorded; 17 clean runs `2,595–2,980 ms` (median `2,728 ms`, range used on the landing page) and 7 host-contended runs `4,311–11,955 ms`. Contention coincided with unrelated local `git pack-objects` / agent snapshot jobs and other CPU-heavy host processes; all 24 are preserved in `basalt-cold-index-runs.json` with `hostContendedOutlier` flags.
- **Basalt 1k cold full-index:** 5 runs recorded; 3 clean runs `719–759 ms` and 2 contended outliers (`1,422 ms`, `5,938 ms`) excluded from the range but preserved in raw JSON.
- **Obsidian 25k cold:** `obs-cold-r1` was the first-ever run on that copy (cold OS disk/cache) and took `65,858.6 ms` wall (`64,094.7 ms` nav); it is excluded from the steady range and preserved raw. `obs-cold-r2..r4` are the range used. Obsidian warm runs (`obs-warm-r1`, `obs-warm-r2`) and restricted run `obs-restricted-r2` (`78,990.6 ms` wall) were also host-contended; raw files remain.
- **Memory sampling gap:** early `obs-cold-r1` and `obs-warm-r1` have PSS/RSS = 0 because the harness's cmdline matcher truncated before the profile path; fixed for later runs. Valid cold 25k memory samples are r2–r4.
- **Basalt webview TTI:** off-workspace windows get variable compositor frame waits; work TTI (nav → layout done) is stable and used for cross-app layout comparison. Raw webview and process-anchored numbers remain in the summary JSON and verbatim `tti-report.md` files.
- **Harness notes:** Basalt TTI runs used `bun run bench:prod -- --bench tti --vault <vault> [--small-vault] --label <label> --out <out>`; Basalt cold index used an isolated fresh `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME` launch against the same vault, waiting for `[index] complete`; Obsidian used isolated profiles and CDP via the scratch harness. The vault copies live under `~/.local/share/basalt/scratch/PranavKumar9529desai-Basalt/landing-perf-20270101/` and were not committed.
