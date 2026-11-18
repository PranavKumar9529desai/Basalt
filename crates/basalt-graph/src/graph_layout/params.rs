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
    /// `forceCenter` position-shift strength (0.1 at the default slider).
    pub gravity: f32,
    /// d3-force `velocityDecay`: the share of velocity removed each step.
    /// 0.6 is the d3 default; the retained factor is `1 - velocity_decay`.
    pub velocity_decay: f32,
    /// Barnes-Hut opening criterion: larger = faster but less accurate locally.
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
            velocity_decay: 0.6,
            theta: 2.0,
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
        self.repulsion = repulsion.max(0.0);
        self.spring_length = spring_length.max(10.0);
        self.spring_strength = spring_strength.max(0.0);
        self.gravity = gravity.max(0.0);
    }
}
