# ADR-0143 Verification Archive (25k-note vault, release)

- **ADR:** [0143-unified-note-mutation-and-batch-write-lane.md](../../adr/vault-runtime/0143-unified-note-mutation-and-batch-write-lane.md)
- **Spec:** GitHub issue #542 (sub-issues #543–#553)
- **Base commit:** `bd33e20a1` (`feat/533-inline-fields`)
- **Measured branch tip:** `feat/542-unified-mutation-lane` (`9530ff9dc` + T11 cleanup)
- **Date:** 2026-12-20

## Reproduction Command

```bash
cargo test --release -p basalt-napi --lib write_lane_probes -- --ignored --test-threads=1 --nocapture
```

## Summary

| Probe | Workload | Baseline (p50 / p95) | Probe (p50 / p95) | Speedup (p50) |
| --- | --- | --- | --- | --- |
| 1 | 100 edits to 1 note (`NoteMutationBatch` vs sequential reparse) | 4.128 ms / 4.663 ms | 0.108 ms / 0.129 ms | **38.25x** |
| 2 | 200-note bulk commit (`WriteState::commit_batch` vs per-note tail) | 22.947 ms / 25.007 ms | 6.577 ms / 8.026 ms | **3.49x** |
| 3 | 1-note Tasks Base delta on 25,000-note vault (`apply_task_file_delta` vs full-vault scan) | 493.901 ms / 507.029 ms | 1.444 ms / 1.596 ms | **342.09x** |
| 4 | Structural invariants | — | 64-byte `FileMetadata` (≤ 80-byte cap), 0 new external crates vs `bd33e20a1`, 0 bypassed content-write tails | **Pass** |

## Verbatim Probe Output (`--release`)

```text
probe-1 | 100 edits / note | baseline | p50     4.128 ms | p95     4.663 ms | min     4.104 ms | max     4.688 ms
probe-1 | 100 edits / note | probe    | p50     0.108 ms | p95     0.129 ms | min     0.105 ms | max     0.165 ms
probe-1 | 100 edits / note | ratio    | p50 38.25x (baseline/probe)

probe-2 | 200-note bulk    | baseline | p50    22.947 ms | p95    25.007 ms | min    22.466 ms | max    25.034 ms
probe-2 | 200-note bulk    | probe    | p50     6.577 ms | p95     8.026 ms | min     6.173 ms | max     8.247 ms
probe-2 | 200-note bulk    | ratio    | p50 3.49x (baseline/probe)

probe-3 | tasks rows       | baseline | p50   493.901 ms | p95   507.029 ms | min   477.856 ms | max   507.029 ms
probe-3 | tasks rows       | probe    | p50     1.444 ms | p95     1.596 ms | min     1.378 ms | max     1.823 ms
probe-3 | tasks rows       | ratio    | p50 342.09x (baseline/probe)

probe-4 | structural invariants | ok: 64-byte FileMetadata (<= 80-byte cap), 0 new external crates, 0 bypassed write tails
```
