# T3: Software-GPU / Capability Fallback Detection

- **Type**: research
- **Status**: closed
- **Blocked by**: T4

## Question

How do we reliably detect "no usable GPU" (SwiftShader, llvmpipe, missing float render targets) across Windows/Linux/macOS, and flip to the WASM worker path? Should include a runtime kill-switch (force WASM). Detection = `EXT_color_buffer_float` presence + FBO completeness probe (per T4) + `WEBGL_debug_renderer_info` string check + `EXT_float_blend` probe (grid aggregation needs to blend into RGBA32F). Keep separate from T4 only if the probe code stays shared.

## Resolution

Supported-detection in `GraphSim.isSupported`: `EXT_color_buffer_float` + `EXT_float_blend` (float blending is what the spring/force accumulation needs — its absence is the real gate) + RGBA32F FBO completeness probe. `GraphRenderer.createSim()` returns null on failure → engine keeps the WASM worker; no user-facing branch. A dev kill-switch (force WASM) is not yet exposed — noted as future work. Unmasked-renderer string checks intentionally skipped: capability probes are portable across ANGLE/D3D, Mesa, and WebKitGL; string heuristics are not.
