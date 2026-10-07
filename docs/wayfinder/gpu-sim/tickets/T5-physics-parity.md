# T5: Physics Parameter Parity Audit

- **Type**: research
- **Status**: closed
- **Blocked by**: —

## Question

What are the exact forces/params in `crates/basalt-graph/src/graph_layout/force_graph.rs` (strengths, spring length/stiffness, gravity, damping, timestep, cooling) and how do we express them as GLSL uniforms so the feel matches?

## Resolution

Audit complete — GLSL kernel mirrors `ForceGraph` exactly: repulsion magnitude `k*m/d^2`, direction `(p-c)/d` (identical 1/d^3 vector); spring force on u `= -k*(d-L)/d * (pu-pv)`; gravity `min(g*dist, 2.5)` toward center, divided by mass `1+degree`; damping 0.88; `v = v*damping + a*dt*alpha`; speed cap `maxVelocity=25`; `pos += v*dt`; alpha decay 0.99, floor 0.015, sim stops when alpha < 0.03; golden-spiral seed identical. Only intentional deviation: Barnes-Hut's clustered far-field is replaced by the exact pairwise kernel inside radius 400 (truncation error for |d|>400 is small: at d=400, k=160,m=5 the force is ~5e-3 vs spring scale ~1e-2).
