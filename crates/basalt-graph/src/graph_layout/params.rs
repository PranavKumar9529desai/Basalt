/// Tunable physics constants. Defaults chosen for a stable, quickly-settling
/// layout at 25k nodes; tune these for visual quality on smaller graphs.
#[derive(Debug, Clone)]
pub struct GraphParams {
    /// Repulsion strength (Coulomb-style, scaled by node mass).
    pub repulsion: f32,
    /// Rest length of an edge spring.
    pub spring_length: f32,
    /// Global edge-spring strength; degree bias is applied separately.
    pub spring_strength: f32,
    /// Per-node attraction toward `center` (Obsidian forceX/forceY; `.1` at
    /// the default centre slider). This is not a forceCenter position shift.
    pub gravity: f32,
    /// Share of velocity removed per step. Obsidian's `complete(.6)` retains
    /// 60%, so the default is `.4` (retain `.6`), not d3's `.6` decay.
    pub velocity_decay: f32,
    /// Barnes-Hut opening criterion. The primary Obsidian kernel uses `.9`.
    pub theta: f32,
    /// Fixed integration timestep.
    pub dt: f32,
    /// World-space point the graph is pulled toward.
    pub center: [f32; 2],
}

impl Default for GraphParams {
    fn default() -> Self {
        Self {
            repulsion: 1000.0,
            spring_length: 250.0,
            spring_strength: 1.0,
            gravity: 0.1,
            velocity_decay: 0.4,
            theta: 0.9,
            dt: 1.0,
            center: [0.0, 0.0],
        }
    }
}

impl GraphParams {
    /// Update interactive physics constants in real time without tearing down the simulation.
    pub fn update(
        &mut self,
        repulsion: f32,
        spring_length: f32,
        spring_strength: f32,
        gravity: f32,
    ) {
        // Finite guard (ADR-0140 §33): a non-finite component keeps its
        // current value instead of poisoning the sim; finite components
        // still floor-clamp as before.
        if repulsion.is_finite() {
            self.repulsion = repulsion.max(0.0);
        }
        if spring_length.is_finite() {
            self.spring_length = spring_length.max(10.0);
        }
        if spring_strength.is_finite() {
            self.spring_strength = spring_strength.max(0.0);
        }
        if gravity.is_finite() {
            self.gravity = gravity.max(0.0);
        }
    }
}
