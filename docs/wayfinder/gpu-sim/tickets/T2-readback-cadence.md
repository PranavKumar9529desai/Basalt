# T2: CPU Readback Cadence Contract

- **Type**: grilling
- **Status**: closed
- **Blocked by**: T4

## Question

How often should GPU positions be read back to the CPU, and who consumes them?

Consumers: hover, drag, labels.ts, layout persistence. Note hover picking is ALREADY GPU-side (`render.ts` pickNode); `spatialGrid.ts` is a JS fallback, rebuilt every frame — decide whether it survives.

Options:
- Sync `readPixels` every frame (~200KB but a pipeline stall — suspect).
- Async PBO + `fenceSync` with N-frame staleness.
- Event-driven / reduced cadence for labels.
Readback must include **velocity** (and pin state) if WASM failover mid-session is required (T10).

## Resolution

Per-frame sync `readPixels(RGBA,FLOAT)` into a single reused `Float32Array` (RGBA32F front FBO): ~400KB at 25k, one sync point. Async PBO + fenceSync deferred to a follow-up if profiling shows a stall. The CPU copy doubles as the failover snapshot. `spatialGrid` survives for hover/rebuild but is only an optimization path — hover itself is already GPU picking. Readback includes velocity (full RGBA), so T10 failover can reseed positions.
