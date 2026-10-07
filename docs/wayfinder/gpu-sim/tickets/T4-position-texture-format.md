# T4: Position/Velocity Texture Format & Probe

- **Type**: research
- **Status**: closed
- **Blocked by**: —

## Question

What texture format/layout should hold ALL node state — positions, velocities, cooling alpha, pin/drag state, mass (static per rebuild, separate texture)? Likely RGBA32F pairs at `ceil(sqrt(n))²`, NEAREST, with FBO completeness probe + `EXT_color_buffer_float`/`EXT_float_blend` checks.

## Resolution

Format: state `RGBA32F` (x,y,vx,vy) ping-pong `stateA/stateB` at `ceil(sqrt(n))^2`, `NEAREST`; `metaTex RGBA32F` (mass = 1+degree, static per build); `forceTex RGBA32F` (spring accumulation, node-indexed); `fieldTex RGBA32F` 512x512 world-space repulsion field. All filters NEAREST (avoids the `OES_texture_float_linear` probe, and float linear filtering is unsupported on some WebKitGL builds). Probe in `GraphSim.isSupported`: `EXT_color_buffer_float` + `EXT_float_blend` + 4x4 RGBA32F FBO completeness.
