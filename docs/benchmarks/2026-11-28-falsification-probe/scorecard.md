# Paired scorecard — live-preview

- surface: editor-isolation
- baseline tier: +live-preview:1MB
- probe tier: base:1MB
- runs per side: 2 (paired suite runs)
- result: improvement
- gate verdict: unchanged (harness reports 16, 16 scenario(s) over frame budget across runs; no gate edited)

| metric | baseline min–max | probe min–max | direction |
| --- | --- | --- | --- |
| dispatch p95 (ms) | 77.90–107.20 | 26.80–32.10 | improved |
| frame p95 (ms) | 205.30–362.40 | 49.70–132.50 | improved |
| builds/key | 0.16–1.04 | 0.00–0.00 | improved |
| ranges/key | 43.8–12416.3 | 0.0–0.0 | improved |
| docBytes/key | 2543–1255142 | 0–0 | improved |

Report paths and sha256 bytes for every observation are in `scorecard.json`.
