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
    /// Scratch acceleration buffer (reused each step to avoid realloc).
    acc: Vec<f32>,
    /// Barnes-Hut quadtree, rebuilt + BFS-reordered each step.
    tree: QuadTree,
    /// Short-range separation pass (position-only, alpha-scaled).
    collision: CollisionGrid,
    params: GraphParams,
    /// Cooling factor: 1.0 at full force, decays toward ALPHA_MIN as it settles.
    alpha: f32,
    /// Active node drag pin: locked coordinate (x, y) that ignores simulation forces.
    drag_pin: Option<(usize, f32, f32)>,
    /// Phase-split step state (ADR-0140 decision 30): a step may span ticks.
    phase: StepPhase,
    /// Next body/edge index inside the current splittable phase.
    phase_cursor: usize,
}

/// One phase of a (possibly tick-split) step, in execution order.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum StepPhase {
    /// Sanitize non-finite state, decay alpha once, begin tree bounds.
    BuildTree,
    /// Insert bodies into the quadtree (splittable by body).
    InsertBodies,
    /// BFS-reorder the quadtree into hot layout (single chunk).
    FinishTree,
    /// Barnes-Hut repulsion per body (splittable by body).
    Repulsion,
    /// Fold repulsion accelerations into velocities (single chunk).
    ApplyRepulsion,
    /// Short-range collision separation (single chunk).
    Collision,
    /// Link springs (splittable by edge).
    Links,
    /// Centre attraction + integration (single chunk).
    Integrate,
}

/// Obsidian's graph-view seed, matching `entry.js` `setData`.
///
/// For a cold open every node is new and the existing hull is empty, so the
/// first node with no positioned neighbour lands on the ring at
/// `sqrt(60 * n * 60 / pi)`. Later nodes take the mean of their already-placed
/// neighbours plus a square jitter of `sqrt(60 * n * 60)`. The LCG is explicit
/// so the CPU and GPU start from the same layout.
fn seed_positions(layout: &LayoutGraph, center: [f32; 2]) -> Vec<f32> {
    let n = layout.node_count;
    let mut pos = vec![0.0f32; n * 2];
    if n == 0 {
        return pos;
    }

    let mut neighbours: Vec<Vec<u32>> = vec![Vec::new(); n];
    for &(u, v) in &layout.edges {
        neighbours[u as usize].push(v);
        neighbours[v as usize].push(u);
    }

    let mut placed = vec![false; n];
    let mut state: u32 = 0x9E37_79B9;
    let mut rand = move || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 8) as f32 / 16_777_216.0
    };

    let square = 60.0 * n as f32 * 60.0;
    let jitter = square.sqrt();
    let ring = (square / std::f32::consts::PI).sqrt();

    for i in 0..n {
        let mut sum_x = 0.0f32;
        let mut sum_y = 0.0f32;
        let mut count = 0usize;
        for &j in &neighbours[i] {
            let j = j as usize;
            if placed[j] {
                sum_x += pos[j * 2];
                sum_y += pos[j * 2 + 1];
                count += 1;
            }
        }
        let (x, y) = if count > 0 {
            let inv = 1.0 / count as f32;
            (
                sum_x * inv + (rand() - 0.5) * jitter,
                sum_y * inv + (rand() - 0.5) * jitter,
            )
        } else {
            let angle = 2.0 * std::f32::consts::PI * rand();
            let radius = rand().sqrt() * ring;
            (radius * angle.cos(), radius * angle.sin())
        };
        pos[i * 2] = center[0] + x;
        pos[i * 2 + 1] = center[1] + y;
        placed[i] = true;
    }

    pos
}

impl ForceGraph {
    /// Create a simulator and seed it the way Obsidian's graph view does: each
    /// node starts at the mean of its already-positioned neighbours plus a
    /// square jitter, and nodes with no positioned neighbour start on a ring
    /// outside the existing hull. A cold open has no existing nodes, so the
    /// ring radius is the full `sqrt(3600 * n / pi)`.
    pub fn new(layout: &LayoutGraph, params: GraphParams) -> Self {
        let n = layout.node_count;
        let pos = seed_positions(layout, params.center);
        let vel = vec![0.0f32; n * 2];
        let acc = vec![0.0f32; n * 2];

        let mass = vec![1.0f32; n];

        let mut edge_bias = Vec::with_capacity(layout.edges.len());
        for &(u, v) in &layout.edges {
            let du = (layout.degree.get(u as usize).copied().unwrap_or(1)).max(1) as f32;
            let dv = (layout.degree.get(v as usize).copied().unwrap_or(1)).max(1) as f32;
            let bias_v = du / (du + dv);
            let bias_u = dv / (du + dv);
            edge_bias.push((bias_u, bias_v));
        }

        Self {
            n,
            pos,
            vel,
            mass,
            edges: layout.edges.clone(),
            edge_bias,
            acc,
            tree: QuadTree::with_capacity(n),
            collision: CollisionGrid::with_capacity(n),
            params,
            alpha: 1.0,
            drag_pin: None,
            phase: StepPhase::BuildTree,
            phase_cursor: 0,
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
    /// Obsidian's order: cool, repulsion impulse, constant collision impulse,
    /// sequential link springs, per-node centre attraction, then velocity
    /// damping + position.
    pub fn step(&mut self) {
        while !self.step_budgeted(usize::MAX) {}
    }

    /// Advance the simulation by one timestep, spending at most `budget`
    /// work items (tree insertions + repulsion bodies + link edges) this
    /// call. Un-splittable chunks (tree reorder, collision, integrate) run
    /// to completion once entered, so a tick can overshoot by one chunk.
    ///
    /// Returns `true` when the full step completed; `false` when more ticks
    /// are needed. Splitting never changes the result: alpha decays exactly
    /// once per completed step (time compensation — tick count is invisible
    /// to the physics), so a ticked step is bit-identical to `step()`.
    /// A call with `budget == 0` still makes progress through chunk phases
    /// but never spends a work item.
    pub fn step_budgeted(&mut self, mut budget: usize) -> bool {
        loop {
            match self.phase {
                StepPhase::BuildTree => {
                    self.sanitize_finite();
                    self.alpha = (self.alpha * ALPHA_DECAY).max(ALPHA_MIN);
                    self.tree.begin_build(&self.pos);
                    self.phase_cursor = 0;
                    self.phase = StepPhase::InsertBodies;
                }
                StepPhase::InsertBodies => {
                    let end = self.phase_cursor.saturating_add(budget).min(self.n);
                    self.tree
                        .insert_range(&self.pos, &self.mass, self.phase_cursor, end);
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.n {
                        return false;
                    }
                    self.phase = StepPhase::FinishTree;
                }
                StepPhase::FinishTree => {
                    let theta2 = self.params.theta * self.params.theta;
                    self.tree.finish_build(theta2);
                    self.phase_cursor = 0;
                    self.phase = StepPhase::Repulsion;
                }
                StepPhase::Repulsion => {
                    let end = self.phase_cursor.saturating_add(budget).min(self.n);
                    self.compute_repulsion_range(self.phase_cursor, end);
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.n {
                        return false;
                    }
                    self.phase_cursor = 0;
                    self.phase = StepPhase::ApplyRepulsion;
                }
                StepPhase::ApplyRepulsion => {
                    self.apply_repulsion();
                    self.phase = StepPhase::Collision;
                }
                StepPhase::Collision => {
                    self.collision.apply(&self.pos, &mut self.vel);
                    self.phase_cursor = 0;
                    self.phase = StepPhase::Links;
                }
                StepPhase::Links => {
                    let end = self
                        .phase_cursor
                        .saturating_add(budget)
                        .min(self.edges.len());
                    self.apply_links_range(self.phase_cursor, end);
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.edges.len() {
                        return false;
                    }
                    self.phase = StepPhase::Integrate;
                }
                StepPhase::Integrate => {
                    self.apply_center();
                    self.integrate();
                    self.phase_cursor = 0;
                    self.phase = StepPhase::BuildTree;
                    return true;
                }
            }
        }
    }

    /// Whether a tick-split step is currently between phases.
    pub fn in_step(&self) -> bool {
        self.phase != StepPhase::BuildTree || self.phase_cursor != 0
    }

    /// Cumulative Barnes-Hut subtrees dropped at the stack bound (ADR-0140 §33).
    pub fn bh_drops(&self) -> u64 {
        self.tree.drops()
    }

    pub fn reset_bh_drops(&self) {
        self.tree.reset_drops();
    }

    /// Finite guard: non-finite velocities zero out and non-finite positions
    /// reset to the centre, so a poisoned state (e.g. a NaN drag pin fed
    /// directly to the native API) recovers on the next step instead of
    /// propagating NaN through the whole layout. The WASM ABI rejects
    /// non-finite inputs earlier; this is the native-API safety net.
    fn sanitize_finite(&mut self) {
        let (cx, cy) = (self.params.center[0], self.params.center[1]);
        for i in 0..self.n {
            if !self.pos[i * 2].is_finite() {
                self.pos[i * 2] = cx;
            }
            if !self.pos[i * 2 + 1].is_finite() {
                self.pos[i * 2 + 1] = cy;
            }
            if !self.vel[i * 2].is_finite() {
                self.vel[i * 2] = 0.0;
            }
            if !self.vel[i * 2 + 1].is_finite() {
                self.vel[i * 2 + 1] = 0.0;
            }
        }
        if let Some((_, x, y)) = self.drag_pin {
            if !x.is_finite() || !y.is_finite() {
                self.drag_pin = None;
            }
        }
    }

    /// Repulsion for bodies `start..end`, written into `acc` (Barnes-Hut).
    fn compute_repulsion_range(&mut self, start: usize, end: usize) {
        let repulsion = self.params.repulsion;
        for i in start..end {
            let ix = i * 2;
            let iy = i * 2 + 1;
            let (fx, fy) = self
                .tree
                .repulsion_at(i as u32, self.pos[ix], self.pos[iy], repulsion);
            self.acc[ix] = fx;
            self.acc[iy] = fy;
        }
    }

    /// Apply the alpha-scaled repulsion acceleration to velocities.
    fn apply_repulsion(&mut self) {
        let dt_alpha = self.params.dt * self.alpha;
        let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
        let (acc_chunks, _) = self.acc.as_chunks::<2>();
        for (v, a) in vel_chunks.iter_mut().zip(acc_chunks) {
            v[0] += a[0] * dt_alpha;
            v[1] += a[1] * dt_alpha;
        }
    }

    /// Sequential edge springs with d3's degree bias: predicted endpoints
    /// (`position + velocity`), global `spring_strength * alpha`, split by the
    /// other endpoint's degree share. No per-edge `1 / min(degree)`.
    fn apply_links_range(&mut self, start: usize, end: usize) {
        let spring_length = self.params.spring_length;
        let spring_strength = self.params.spring_strength;
        let alpha = self.alpha;
        for idx in start..end {
            let (u, v) = self.edges[idx];
            let ui = u as usize * 2;
            let vi = v as usize * 2;
            let dx = (self.pos[vi] + self.vel[vi]) - (self.pos[ui] + self.vel[ui]);
            let dy = (self.pos[vi + 1] + self.vel[vi + 1]) - (self.pos[ui + 1] + self.vel[ui + 1]);
            let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
            let stretch = (dist - spring_length) / dist * spring_strength * alpha;
            let fx = dx * stretch;
            let fy = dy * stretch;
            let (bias_u, bias_v) = self.edge_bias[idx];
            self.vel[ui] += fx * bias_u;
            self.vel[ui + 1] += fy * bias_u;
            self.vel[vi] -= fx * bias_v;
            self.vel[vi + 1] -= fy * bias_v;
        }
    }

    /// Obsidian forceX/forceY: every node is pulled toward `center` by
    /// `gravity * alpha`. Unlike d3's `forceCenter`, this changes the layout's
    /// compactness, not just its mean position.
    fn apply_center(&mut self) {
        if self.params.gravity <= 0.0 {
            return;
        }
        let g = self.params.gravity * self.alpha;
        let cx = self.params.center[0];
        let cy = self.params.center[1];
        for i in 0..self.n {
            self.vel[i * 2] += (cx - self.pos[i * 2]) * g;
            self.vel[i * 2 + 1] += (cy - self.pos[i * 2 + 1]) * g;
        }
    }

    fn integrate(&mut self) {
        let dt = self.params.dt;
        let retain = 1.0 - self.params.velocity_decay;
        let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
        let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
        for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
            // Obsidian's complete(.6) retains 60% of velocity.
            v[0] *= retain;
            v[1] *= retain;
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
