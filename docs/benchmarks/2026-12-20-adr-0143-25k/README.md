# ADR-0143 Verification Archive (25k-note vault, release)

- **ADR:** [0143-unified-note-mutation-and-batch-write-lane.md](../../adr/vault-runtime/0143-unified-note-mutation-and-batch-write-lane.md)
- **Spec:** GitHub issue #542 (sub-issues #543–#553)
- **Base commit:** `bd33e20a1` (`feat/533-inline-fields`)
- **Measured branch tip:** `feat/542-unified-mutation-lane` (`33f0a8cce`)
- **Date:** 2026-12-20
- **Runs per side:** 2 (`run-1.txt`, `run-2.txt`)
- **result:** improvement
- **gate verdict:** unchanged (no gate, threshold, phase, sampling rule or assertion edited)

## Reproduction Command

```bash
cargo test --release -p basalt-napi --lib write_lane_probes -- --ignored --test-threads=1 --nocapture
```

## Summary

Every value is a **min–max range across the 2 archived runs** (`run-1.txt`,
`run-2.txt`), for both sides. The baseline side is the pre-#542 cost; the probe
side is the unified lane.

| Probe | Workload | Baseline p50 (ms) | Probe p50 (ms) | Baseline p95 (ms) | Probe p95 (ms) | Speedup p50 (per run) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 100 edits to 1 note (`NoteMutationBatch` vs sequential reparse) | 4.246–12.461 | 0.134–0.373 | 5.112–29.150 | 0.208–0.879 | **31.79–33.40x** |
| 2 | 200-note bulk commit (`WriteState::commit_batch` vs per-note tail) | 33.134–180.124 | 9.322–39.516 | 39.501–253.942 | 10.338–58.945 | **3.55–4.56x** |
| 3 | 1-note Tasks Base delta on 25,000-note vault (`apply_file_delta` vs full-vault scan) | 691.500–3381.560 | 1.725–1.949 | 726.436–5269.968 | 2.260–3.072 | **400.95–1735.07x** |
| 4 | Structural invariants | — | 64-byte `FileMetadata` (≤ 80-byte cap), 0 new external crates vs `bd33e20a1`, 0 bypassed content-write tails | — | pass in both runs | **Pass** |

Directions, per the [scorecard rules](../../../docs/conventions/performance-work.md#scorecard-rules):

- probe 1 p50/p95: **improved** (probe range wholly below baseline).
- probe 2 p50/p95: **mixed** as an unpaired absolute range (`run-1.txt` suite
  duration 33.61 s vs `run-2.txt` 7.91 s [measured]; cause of the run-to-run
  shift is unattributed without a reverted-side A/B comparison [hypothesis]).
  Within each run, the **paired** p50 ratio is `improved` (3.55x in `run-1.txt`,
  4.56x in `run-2.txt` [measured]).
- probe 3 p50/p95: **improved**.
- No metric is `worsened`; probe 2's unpaired absolute range overlaps across
  runs while both individual runs show paired improvement [measured].

## Archived Reports

| Report | SHA-256 |
| --- | --- |
| [`run-1.txt`](./run-1.txt) | `5ccf984ddeeac87330f75de26c78d6c19abe4b6093866671a26ff76c068f1c42` |
| [`run-2.txt`](./run-2.txt) | `181683bf8ab0b1a357639afeee76313ac7774797c553bc78570834cf86533267` |

The same hashes are committed in [`sha256sum.txt`](./sha256sum.txt); re-hash
with `sha256sum -c sha256sum.txt` in this folder.
