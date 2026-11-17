use super::collision::CollisionGrid;
use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

/// Cooling: layout force is scaled by `alpha`, which decays each step so the
/// graph settles and the render worker can stop ticking (Obsidian-style).
/// Exact reference decay: `1 - 0.001^(1/300)`.
const ALPHA_DECAY: f32 = 0.9772372;
const ALPHA_MIN: f32 = 0.001;

/// Force-directed simulator over a `LayoutGraph`.
///
/// Positions and velocities are stored as flat `[x0, y0, x1, y1, ...]` `f32`
/// arrays. `step()` advances one fixed timestep; `positions()` returns the
/// buffer for rendering. The same dense index space is shared with `edges()`,
/// so the renderer can draw a line from `edges[i].0` to `edges[i].1` directly.
pub struct ForceGraph {
    n: usize,
    pos: Vec<f32>,
    vel: Vec<f32>,
    mass: Vec<f32>,
    edges: Vec<(u32, u32)>,
    edge_bias: Vec<(f32, f32)>,
    edge_strength: Vec<f32>,
    /// Scratch acceleration buffer (reused each step to avoid realloc).
    acc: Vec<f32>,
    /// Barnes-Hut quadtree, rebuilt + BFS-reordered each step.
    tree: QuadTree,
    /// Short-range separation pass (position-only, not alpha-scaled).
    collision: CollisionGrid,
    params: GraphParams,
    /// Cooling factor: 1.0 at full force, decays toward ALPHA_MIN as it settles.
    alpha: f32,
    /// Active node drag pin: locked coordinate (x, y) that ignores simulation forces.
    drag_pin: Option<(usize, f32, f32)>,
}

impl ForceGraph {
    /// Create a simulator and seed positions on a phyllotaxis (sunflower)
    /// spiral so nodes start evenly spread (no collapsed, deep-tree transient).
    pub fn new(layout: &LayoutGraph, params: GraphParams) -> Self {
        let n = layout.node_count;
        let mut pos = vec![0.0f32; n * 2];
        let vel = vec![0.0f32; n * 2];
        let acc = vec![0.0f32; n * 2];

        let golden_angle = std::f32::consts::PI * (3.0 - (5.0f32).sqrt());
        for i in 0..n {
            let r = 20.0 * ((i + 1) as f32).sqrt();
            let a = i as f32 * golden_angle;
            pos[i * 2] = params.center[0] + r * a.cos();
            pos[i * 2 + 1] = params.center[1] + r * a.sin();
        }

        let mass = vec![1.0f32; n];

        let mut edge_bias = Vec::with_capacity(layout.edges.len());
        let mut edge_strength = Vec::with_capacity(layout.edges.len());
        for &(u, v) in &layout.edges {
            let du = (layout.degree.get(u as usize).copied().unwrap_or(1)).max(1) as f32;
            let dv = (layout.degree.get(v as usize).copied().unwrap_or(1)).max(1) as f32;
            let bias_v = du / (du + dv);
            let bias_u = dv / (du + dv);
            let strength = 1.0 / du.min(dv);
            edge_bias.push((bias_u, bias_v));
            edge_strength.push(strength);
        }

        Self {
            n,
            pos,
            vel,
            mass,
            edges: layout.edges.clone(),
            edge_bias,
            edge_strength,
            acc,
            tree: QuadTree::with_capacity(n),
            collision: CollisionGrid::with_capacity(n),
            params,
            alpha: 1.0,
            drag_pin: None,
        }
    }
    /// Current cooling factor (1.0 = full force, decays toward ALPHA_MIN).
    pub fn alpha(&self) -> f32 {
        self.alpha
    }

    /// Restart the simulation (drag a node, reopen the view, etc.).
    pub fn reheat(&mut self) {
        self.alpha = 1.0;
    }

    #[inline]
    pub fn node_count(&self) -> usize {
        self.n
    }

    #[inline]
    pub fn edges(&self) -> &[(u32, u32)] {
        &self.edges
    }

    /// Flat position buffer `[x0, y0, x1, y1, ...]`; ready to ship to WebGL.
    #[inline]
    pub fn positions(&self) -> &[f32] {
        &self.pos
    }

    /// Pin a node (e.g. while dragging) to lock its position and cancel velocity.
    pub fn set_position(&mut self, i: usize, x: f32, y: f32) {
        if i < self.n {
            self.pos[i * 2] = x;
            self.pos[i * 2 + 1] = y;
            self.vel[i * 2] = 0.0;
            self.vel[i * 2 + 1] = 0.0;
            self.drag_pin = Some((i, x, y));
        }
    }

    /// Release any active node pin and let the graph settle naturally.
    pub fn unpin(&mut self) {
        self.drag_pin = None;
    }

    /// Update physical force constants in real time and reheat the simulation.
    pub fn update_params(
        &mut self,
        repulsion: f32,
        spring_length: f32,
        spring_strength: f32,
        gravity: f32,
    ) {
        self.params
            .update(repulsion, spring_length, spring_strength, gravity);
        self.alpha = (self.alpha + 0.35).min(1.0);
    }

    /// Advance the simulation by one fixed timestep.
    ///
    /// Order matches the reference worker: cool, then repulsion + centre,
    /// then separation, then the sequential link pass (which reads the
    /// velocities the earlier passes wrote), then damping + position.
    pub fn step(&mut self) {
        self.alpha = (self.alpha * ALPHA_DECAY).max(ALPHA_MIN);
        self.build_tree();
        self.compute_repulsion_and_center();
        self.apply_linear_forces();
        self.collision.apply(&self.pos, &mut self.vel);
        self.apply_links();
        self.integrate();
    }

    /// Rebuild the Barnes-Hut quadtree from current positions.
    fn build_tree(&mut self) {
        let theta2 = self.params.theta * self.params.theta;
        self.tree.build(&self.pos, &self.mass, theta2);
    }

    /// Repulsion and centre, written into `acc`. The reference applies both
    /// before the link pass, so a link's predicted endpoint positions include
    /// their velocity impulse.
    fn compute_repulsion_and_center(&mut self) {
        let repulsion = self.params.repulsion;

        // Repulsion first (Barnes-Hut), written into `acc`.
        for i in 0..self.n {
            let ix = i * 2;
            let iy = i * 2 + 1;
            let (fx, fy) = self
                .tree
                .repulsion_at(i as u32, self.pos[ix], self.pos[iy], repulsion);
            self.acc[ix] = fx;
            self.acc[iy] = fy;
        }

        // Center gravity: linear restoring pull toward (gx, gy) proportional to distance.
        // Uncapped linear pull balances Barnes-Hut outward repulsion at a constant radial equilibrium,
        // producing Obsidian's natural circular boundary.
        let (gx, gy) = (self.params.center[0], self.params.center[1]);
        let gravity = self.params.gravity;
        let (acc_chunks, _) = self.acc.as_chunks_mut::<2>();
        let (pos_chunks, _) = self.pos.as_chunks::<2>();
        for (a, p) in acc_chunks.iter_mut().zip(pos_chunks) {
            let dx = gx - p[0];
            let dy = gy - p[1];
            a[0] += dx * gravity;
            a[1] += dy * gravity;
        }
    }

    /// Apply the alpha-scaled repulsion + centre acceleration to velocities.
    fn apply_linear_forces(&mut self) {
        let dt_alpha = self.params.dt * self.alpha;
        let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
        let (acc_chunks, _) = self.acc.as_chunks::<2>();
        for (v, a) in vel_chunks.iter_mut().zip(acc_chunks) {
            v[0] += a[0] * dt_alpha;
            v[1] += a[1] * dt_alpha;
        }
    }

    /// Sequential edge springs, matching the reference link force: predicted
    /// endpoint positions (`position + velocity`), degree split by the other
    /// endpoint's share, and stiffness `1 / min(degree)`.
    fn apply_links(&mut self) {
        let spring_length = self.params.spring_length;
        let spring_strength = self.params.spring_strength;
        let alpha = self.alpha;
        for idx in 0..self.edges.len() {
            let (u, v) = self.edges[idx];
            let ui = u as usize * 2;
            let vi = v as usize * 2;
            let dx = (self.pos[vi] + self.vel[vi]) - (self.pos[ui] + self.vel[ui]);
            let dy = (self.pos[vi + 1] + self.vel[vi + 1]) - (self.pos[ui + 1] + self.vel[ui + 1]);
            let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
            let stretch = (dist - spring_length) / dist * spring_strength * alpha;
            let strength = stretch * self.edge_strength[idx];
            let fx = dx * strength;
            let fy = dy * strength;
            let (bias_u, bias_v) = self.edge_bias[idx];
            self.vel[ui] += fx * bias_u;
            self.vel[ui + 1] += fy * bias_u;
            self.vel[vi] -= fx * bias_v;
            self.vel[vi + 1] -= fy * bias_v;
        }
    }

    fn integrate(&mut self) {
        let dt = self.params.dt;
        let damping = self.params.damping;
        let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
        let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
        for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
            // The reference's `complete` decays velocity first, then moves.
            v[0] *= damping;
            v[1] *= damping;
            p[0] += v[0] * dt;
            p[1] += v[1] * dt;
        }

        // Enforce drag pin: keep pinned node exactly at cursor without cursor fighting
        if let Some((i, x, y)) = self.drag_pin {
            if i < self.n {
                self.pos[i * 2] = x;
                self.pos[i * 2 + 1] = y;
                self.vel[i * 2] = 0.0;
                self.vel[i * 2 + 1] = 0.0;
            }
        }
    }

    /// Velocity of one node — used by the reference-law fixtures.
    #[cfg(test)]
    pub(super) fn velocity(&self, i: usize) -> (f32, f32) {
        (self.vel[i * 2], self.vel[i * 2 + 1])
    }

    /// Mean speed across all nodes — a cheap settling metric for tests/tuning.
    pub fn avg_speed(&self) -> f32 {
        if self.n == 0 {
            return 0.0;
        }
        let mut sum = 0.0f32;
        for i in 0..self.n {
            let vx = self.vel[i * 2];
            let vy = self.vel[i * 2 + 1];
            sum += (vx * vx + vy * vy).sqrt();
        }
        sum / self.n as f32
    }
}
