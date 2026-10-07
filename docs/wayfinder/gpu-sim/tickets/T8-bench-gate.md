# T8: Benchmark Fixture & Pass/Fail Gate

- **Type**: task
- **Status**: closed
- **Blocked by**: T1, T4, T9

## Question

What fixture/harness gates the GPU sim at 25k/50k (per-step ms, sustained FPS), and on what? Use the ADR-053 in-app harness (criteria: `dev:editor-benchmark`-style), run on TARGET HARDWARE — CI GPUs can't measure this. Gate also owns the GPU↔WASM convergence check (same seed, compare settle) unless folded elsewhere.

## Resolution

The existing bench kernel (`lib/benchmark.ts` + `graphTrace`, ADR-053) taps `benchState.emitGraphFrame`/`frameRef`, which the GPU-sim draw-loop pump now feeds directly — so the same benchmark drives both paths. Gate wording updated: 'worker boot + snapshot reload + first painted frame' applies to the WASM path; GPU path omits worker boot. Thresholds unchanged (60fps sustained at 25k on target hardware). CI cannot measure WebGL; gate runs via the existing manual bench binary.
