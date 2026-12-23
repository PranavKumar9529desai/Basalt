use super::collision::CollisionGrid;
use super::force_atlas2::{softened_mass, Fa2State};
use super::layout_graph::LayoutGraph;
use super::multilevel::compute_multilevel_positions;
use super::params::GraphParams;
use super::quadtree::QuadTree;
use super::seed::Lcg;

/// Layout physics mode for [`ForceGraph`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum LayoutMode {
    /// Original Obsidian-parity force simulation.
    #[default]
    Classic,
    /// ForceAtlas2 with deterministic multilevel initialization.
    Clustered,
}

/// Cooling: layout force is scaled by `alpha`, which decays each step so the
/// graph settles and the render worker can stop ticking (Obsidian-style).
/// Exact reference decay: `1 - 0.001^(1/300)`.
const ALPHA_DECAY: f32 = 0.9772372;
const ALPHA_MIN: f32 = 0.001;
/// Generous per-node velocity ceiling that never triggers on normal layouts
/// and guarantees zero `Inf`/`NaN` blowups under extreme sliders.
const MAX_VELOCITY: f32 = 2_500.0;
/// Minimum body count before dispatching per-body passes on Rayon.
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_THRESHOLD: usize = 256;
/// Body count above which native Barnes-Hut adapts `theta` to `max(theta, 1.2)`.
#[cfg(not(target_arch = "wasm32"))]
const ADAPTIVE_THETA_THRESHOLD: usize = 5_000;
#[cfg(not(target_arch = "wasm32"))]
const ADAPTIVE_THETA_MIN: f32 = 1.2;
/// Body count above which native link springs use vertex-parallel CSR pull.
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_LINKS_THRESHOLD: usize = 5_000;

/// Compact directed half-edge for vertex-parallel CSR pull springs (12 bytes).
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
struct SpringHalfEdge {
    nbr: u32,
    bias: f32,
}

/// Sub-phase wall-clock durations (ms) for one `step_timed()` call.
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy, Debug, Default)]
pub struct StepTimings {
    pub tree_ms: f32,
    pub repel_ms: f32,
    pub collide_ms: f32,
    pub links_ms: f32,
    pub integ_ms: f32,
}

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
    /// Layout physics mode.
    mode: LayoutMode,
    /// Persistent ForceAtlas2 state (present only in `Clustered` mode).
    fa2: Option<Fa2State>,
    /// Extra cooling below the Classic alpha floor for ForceAtlas2 settlement.
    fa2_cooling: f32,
    /// Scratch acceleration buffer (reused each step to avoid realloc).
    acc: Vec<f32>,
    /// Reusable Morton-ordered repulsion buffer (native parallel builds).
    #[cfg(not(target_arch = "wasm32"))]
    morton_acc: Vec<[f32; 2]>,
    /// Whether `morton_acc` holds pending forces waiting to be applied to `vel`.
    #[cfg(not(target_arch = "wasm32"))]
    morton_acc_pending: bool,
    /// CSR adjacency offsets for vertex-parallel pull springs (`n >= 5_000`).
    #[cfg(not(target_arch = "wasm32"))]
    spring_offsets: Vec<u32>,
    /// CSR directed half-edges for vertex-parallel pull springs (`n >= 5_000`).
    #[cfg(not(target_arch = "wasm32"))]
    spring_half_edges: Vec<SpringHalfEdge>,
    /// Reusable predicted positions buffer (`pos + vel`) for parallel CSR springs.
    #[cfg(not(target_arch = "wasm32"))]
    pred_pos: Vec<f32>,
    /// Barnes-Hut quadtree, rebuilt + BFS-reordered each step.
    tree: QuadTree,
    /// Short-range separation pass (position-only, ignores alpha).
    collision: CollisionGrid,
    params: GraphParams,
    /// Cooling factor: 1.0 at full force, decays toward `alpha_target` / `ALPHA_MIN`.
    alpha: f32,
    /// Target cooling factor (0.0 at rest, ~0.3 while dragging a node).
    alpha_target: f32,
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
    let mut rng = Lcg::new(0x9E37_79B9);
    let mut rand = move || rng.next_unit();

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

fn build_edge_springs(layout: &LayoutGraph) -> Vec<(f32, f32)> {
    let mut edge_bias = Vec::with_capacity(layout.edges.len());
    for &(u, v) in &layout.edges {
        let du = (layout.degree.get(u as usize).copied().unwrap_or(1)).max(1) as f32;
        let dv = (layout.degree.get(v as usize).copied().unwrap_or(1)).max(1) as f32;
        let inv_min_deg = 1.0 / du.min(dv);
        let bias_v = (du / (du + dv)) * inv_min_deg;
        let bias_u = (dv / (du + dv)) * inv_min_deg;
        edge_bias.push((bias_u, bias_v));
    }
    edge_bias
}

impl ForceGraph {
    /// Create a simulator and seed it the way Obsidian's graph view does.
    pub fn new(layout: &LayoutGraph, params: GraphParams) -> Self {
        Self::new_with_mode(layout, params, LayoutMode::Classic)
    }

    /// Create a simulator with an explicit [`LayoutMode`]. `Classic` keeps the
    /// Obsidian force laws; `Clustered` uses deterministic multilevel ForceAtlas2.
    pub fn new_with_mode(layout: &LayoutGraph, params: GraphParams, mode: LayoutMode) -> Self {
        let n = layout.node_count;
        let clustered = mode == LayoutMode::Clustered;
        let pos = if clustered {
            compute_multilevel_positions(layout, &params)
        } else {
            seed_positions(layout, params.center)
        };
        let (mass, fa2) = if clustered {
            (
                softened_mass(&layout.degree, n),
                Some(Fa2State::new(layout)),
            )
        } else {
            (vec![1.0f32; n], None)
        };
        let edge_bias = build_edge_springs(layout);
        #[cfg(not(target_arch = "wasm32"))]
        let (spring_offsets, spring_half_edges) = if n >= PARALLEL_LINKS_THRESHOLD {
            build_spring_csr(n, &layout.edges, &edge_bias)
        } else {
            (Vec::new(), Vec::new())
        };

        Self {
            n,
            pos,
            vel: vec![0.0f32; n * 2],
            mass,
            edges: layout.edges.clone(),
            edge_bias,
            mode,
            fa2,
            fa2_cooling: 1.0,
            acc: vec![0.0f32; n * 2],
            #[cfg(not(target_arch = "wasm32"))]
            morton_acc: if n >= PARALLEL_THRESHOLD {
                Vec::with_capacity(n)
            } else {
                Vec::new()
            },
            #[cfg(not(target_arch = "wasm32"))]
            morton_acc_pending: false,
            #[cfg(not(target_arch = "wasm32"))]
            spring_offsets,
            #[cfg(not(target_arch = "wasm32"))]
            spring_half_edges,
            #[cfg(not(target_arch = "wasm32"))]
            pred_pos: if n >= PARALLEL_LINKS_THRESHOLD {
                Vec::with_capacity(n * 2)
            } else {
                Vec::new()
            },
            tree: QuadTree::with_capacity(n),
            collision: CollisionGrid::with_capacity(n),
            params,
            alpha: 1.0,
            alpha_target: 0.0,
            drag_pin: None,
            phase: StepPhase::BuildTree,
            phase_cursor: 0,
        }
    }

    /// Active layout physics mode.
    #[inline]
    pub fn mode(&self) -> LayoutMode {
        self.mode
    }

    #[cfg(test)]
    pub(super) fn fa2_latched_for_test(&self) -> bool {
        self.fa2.as_ref().is_some_and(|fa2| fa2.is_latched())
    }

    fn reset_fa2_dynamics(&mut self) {
        if let Some(fa2) = &mut self.fa2 {
            fa2.reset_dynamics();
        }
    }

    fn wake_fa2(&mut self) {
        if let Some(fa2) = &mut self.fa2 {
            fa2.wake();
        }
    }

    /// Whether the simulation has settled and no node drag is active.
    pub fn is_settled(&self) -> bool {
        if let Some(fa2) = &self.fa2 {
            self.alpha_target <= ALPHA_MIN && fa2.is_settled(self.drag_pin.is_some())
        } else {
            self.drag_pin.is_none() && self.alpha_target <= ALPHA_MIN && self.alpha <= ALPHA_MIN + 1e-6
        }
    }

    /// Replace node positions from a flat `[x0, y0, ...]` buffer and zero velocities.
    pub fn set_positions(&mut self, positions: &[f32]) {
        let count = positions.len().min(self.pos.len());
        for (dst, &src) in self.pos[..count].iter_mut().zip(&positions[..count]) {
            if src.is_finite() {
                *dst = src;
            }
        }
        self.vel.fill(0.0);
        self.fa2_cooling = 1.0;
        self.reset_fa2_dynamics();
    }

    /// Current cooling factor (1.0 = full force, decays toward `alpha_target` / `ALPHA_MIN`).
    pub fn alpha(&self) -> f32 {
        self.alpha
    }

    /// Set the cooling target (`0.3` during node drag, `0.0` on release).
    /// Matches Obsidian's `alpha += (alpha_target - alpha) * (1 - ALPHA_DECAY)`.
    pub fn set_alpha_target(&mut self, target: f32) {
        if target.is_finite() {
            let clamped = target.clamp(0.0, 1.0);
            self.alpha_target = clamped;
            self.wake_fa2();
        }
    }

    /// Restart the simulation (drag a node, reopen the view, etc.).
    pub fn reheat(&mut self) {
        self.alpha = 1.0;
        self.fa2_cooling = 1.0;
        self.reset_fa2_dynamics();
    }

    /// Set the current simulation energy directly (clamped to `[0.0, 1.0]`).
    pub fn set_alpha(&mut self, alpha: f32) {
        if alpha.is_finite() {
            self.alpha = alpha.clamp(0.0, 1.0);
            self.fa2_cooling = 1.0;
            self.reset_fa2_dynamics();
        }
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
        if !x.is_finite() || !y.is_finite() {
            return;
        }
        if i < self.n {
            self.pos[i * 2] = x;
            self.pos[i * 2 + 1] = y;
            self.vel[i * 2] = 0.0;
            self.vel[i * 2 + 1] = 0.0;
            self.drag_pin = Some((i, x, y));
            self.wake_fa2();
        }
    }

    /// Release any active node pin and let the graph settle naturally.
    pub fn unpin(&mut self) {
        self.drag_pin = None;
        self.wake_fa2();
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
        self.fa2_cooling = 1.0;
        self.reset_fa2_dynamics();
    }

    /// Advance the simulation by one fixed timestep.
    ///
    /// Obsidian's order: cool, repulsion impulse, constant collision impulse,
    /// sequential link springs, per-node centre attraction, then velocity
    /// damping + position.
    pub fn step(&mut self) {
        if self.is_settled() {
            return;
        }
        if self.fa2.is_some() {
            self.fa2_step();
            return;
        }
        while !self.step_budgeted(usize::MAX) {}
    }

    fn fa2_cooling(&mut self) -> f32 {
        self.cool_alpha();
        if self.drag_pin.is_some() || self.alpha_target > ALPHA_MIN {
            self.fa2_cooling = 1.0;
            1.0
        } else {
            if self.alpha <= ALPHA_MIN + 1e-6 {
                self.fa2_cooling *= ALPHA_DECAY;
            } else {
                self.fa2_cooling = 1.0;
            }
            self.alpha * self.fa2_cooling
        }
    }

    fn fa2_step(&mut self) {
        let cooling = self.fa2_cooling();
        let allow_settle = self.drag_pin.is_none() && self.alpha_target <= ALPHA_MIN;
        if let Some(fa2) = &mut self.fa2 {
            fa2.step(
                &mut self.pos,
                &mut self.vel,
                &self.mass,
                &mut self.tree,
                &self.params,
                self.drag_pin,
                cooling,
                allow_settle,
            );
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn fa2_step_timed(&mut self) -> StepTimings {
        let cooling = self.fa2_cooling();
        let allow_settle = self.drag_pin.is_none() && self.alpha_target <= ALPHA_MIN;
        let (tree_ms, repel_ms, integ_ms) = if let Some(fa2) = &mut self.fa2 {
            fa2.step_timed(
                &mut self.pos,
                &mut self.vel,
                &self.mass,
                &mut self.tree,
                &self.params,
                self.drag_pin,
                cooling,
                allow_settle,
            )
        } else {
            (0.0, 0.0, 0.0)
        };
        // ForceAtlas2 fuses link attraction into its force pass; report it in repel_ms.
        StepTimings {
            tree_ms,
            repel_ms,
            collide_ms: 0.0,
            links_ms: 0.0,
            integ_ms,
        }
    }

    /// Advance one full timestep and return per-phase wall-clock durations.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn step_timed(&mut self) -> StepTimings {
        use std::time::Instant;
        if self.is_settled() {
            return StepTimings::default();
        }
        if self.fa2.is_some() {
            return self.fa2_step_timed();
        }
        let t0 = Instant::now();
        self.sanitize_finite();
        self.cool_alpha();
        self.tree.begin_build(&self.pos);
        self.tree.insert_range(&self.pos, &self.mass, 0, self.n);
        let theta = self.effective_theta();
        self.tree.finish_build(theta * theta, &self.pos, &self.mass);
        let tree_ms = t0.elapsed().as_secs_f64() as f32 * 1000.0;

        let t1 = Instant::now();
        self.compute_repulsion_range(0, self.n);
        self.apply_repulsion();
        let repel_ms = t1.elapsed().as_secs_f64() as f32 * 1000.0;

        let t2 = Instant::now();
        self.collision
            .apply_with_bounds(&self.pos, &mut self.vel, self.tree.bounds());
        let collide_ms = t2.elapsed().as_secs_f64() as f32 * 1000.0;

        let t3 = Instant::now();
        self.apply_links_range(0, self.edges.len());
        let links_ms = t3.elapsed().as_secs_f64() as f32 * 1000.0;

        let t4 = Instant::now();
        self.apply_center();
        self.integrate();
        let integ_ms = t4.elapsed().as_secs_f64() as f32 * 1000.0;

        self.phase_cursor = 0;
        self.phase = StepPhase::BuildTree;
        StepTimings {
            tree_ms,
            repel_ms,
            collide_ms,
            links_ms,
            integ_ms,
        }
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
    /// but never spends a work item. In `Clustered` mode the ForceAtlas2 step is
    /// atomic (not tick-split) and completes one full step regardless of budget.
    pub fn step_budgeted(&mut self, mut budget: usize) -> bool {
        if self.fa2.is_some() {
            if !self.is_settled() {
                self.fa2_step();
            }
            return true;
        }
        loop {
            match self.phase {
                StepPhase::BuildTree => {
                    self.sanitize_finite();
                    self.cool_alpha();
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
                    let theta = self.effective_theta();
                    self.tree.finish_build(theta * theta, &self.pos, &self.mass);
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
                    self.collision
                        .apply_with_bounds(&self.pos, &mut self.vel, self.tree.bounds());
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

    #[inline]
    fn cool_alpha(&mut self) {
        if self.alpha_target == 0.0 {
            self.alpha = (self.alpha * ALPHA_DECAY).max(ALPHA_MIN);
        } else {
            let next = self.alpha + (self.alpha_target - self.alpha) * (1.0 - ALPHA_DECAY);
            self.alpha = next.max(ALPHA_MIN);
        }
    }

    #[inline]
    fn effective_theta(&self) -> f32 {
        #[cfg(not(target_arch = "wasm32"))]
        if self.n >= ADAPTIVE_THETA_THRESHOLD {
            return self.params.theta.max(ADAPTIVE_THETA_MIN);
        }
        self.params.theta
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
    /// Parallelized with Rayon on native targets when the slice has >= 256 bodies.
    pub(super) fn compute_repulsion_range(&mut self, start: usize, end: usize) {
        let repulsion = self.params.repulsion;
        #[cfg(not(target_arch = "wasm32"))]
        if start == 0 && end == self.n && self.tree.morton_order().len() == self.n {
            use rayon::prelude::*;
            let tree = &self.tree;
            let pos = &self.pos;
            let order = tree.morton_order();
            self.morton_acc.resize(self.n, [0.0, 0.0]);
            self.morton_acc
                .par_iter_mut()
                .zip(order.par_iter())
                .for_each(|(slot, &bi)| {
                    let i = bi as usize;
                    let (fx, fy) =
                        tree.repulsion_at(bi, pos[i * 2], pos[i * 2 + 1], repulsion);
                    *slot = [fx, fy];
                });
            self.morton_acc_pending = true;
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.morton_acc_pending = false;
        }
        #[cfg(not(target_arch = "wasm32"))]
        if end.saturating_sub(start) >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let tree = &self.tree;
            let pos = &self.pos;
            self.acc[start * 2..end * 2]
                .par_chunks_exact_mut(2)
                .enumerate()
                .for_each(|(offset, slot)| {
                    let i = start + offset;
                    let (fx, fy) =
                        tree.repulsion_at(i as u32, pos[i * 2], pos[i * 2 + 1], repulsion);
                    slot[0] = fx;
                    slot[1] = fy;
                });
            return;
        }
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
        #[cfg(not(target_arch = "wasm32"))]
        if self.morton_acc_pending {
            self.morton_acc_pending = false;
            let order = self.tree.morton_order();
            for (&bi, &a) in order.iter().zip(self.morton_acc.iter()) {
                let ix = bi as usize * 2;
                self.vel[ix] += a[0] * dt_alpha;
                self.vel[ix + 1] += a[1] * dt_alpha;
            }
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        if self.n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            self.vel
                .par_chunks_exact_mut(2)
                .zip(self.acc.par_chunks_exact(2))
                .for_each(|(v, a)| {
                    v[0] += a[0] * dt_alpha;
                    v[1] += a[1] * dt_alpha;
                });
            return;
        }
        let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
        let (acc_chunks, _) = self.acc.as_chunks::<2>();
        for (v, a) in vel_chunks.iter_mut().zip(acc_chunks) {
            v[0] += a[0] * dt_alpha;
            v[1] += a[1] * dt_alpha;
        }
    }

    /// Sequential edge springs matching Obsidian `sim.wasm`: predicted endpoints
    /// (`position + velocity`), global `spring_strength * alpha`, split by the
    /// other endpoint's degree share and scaled by `1 / min(deg_u, deg_v)`
    /// (precomputed into `edge_bias` at build time).
    fn apply_links_range(&mut self, start: usize, end: usize) {
        let spring_length = self.params.spring_length;
        let spring_strength = self.params.spring_strength;
        let alpha = self.alpha;
        #[cfg(not(target_arch = "wasm32"))]
        if start == 0
            && end == self.edges.len()
            && self.n >= PARALLEL_LINKS_THRESHOLD
            && !self.spring_offsets.is_empty()
        {
            use rayon::prelude::*;
            self.pred_pos.resize(self.n * 2, 0.0);
            let pos = &self.pos;
            let vel = &self.vel;
            self.pred_pos
                .par_chunks_exact_mut(2)
                .zip(pos.par_chunks_exact(2))
                .zip(vel.par_chunks_exact(2))
                .for_each(|((pred, p), v)| {
                    pred[0] = p[0] + v[0];
                    pred[1] = p[1] + v[1];
                });

            let pred = &self.pred_pos;
            let offsets = &self.spring_offsets;
            let half_edges = &self.spring_half_edges;
            let k = spring_strength * alpha;
            self.vel
                .par_chunks_exact_mut(2)
                .enumerate()
                .for_each(|(u, slot)| {
                    let s = offsets[u] as usize;
                    let e = offsets[u + 1] as usize;
                    if s == e {
                        return;
                    }
                    let px = pred[u * 2];
                    let py = pred[u * 2 + 1];
                    let mut dvx = 0.0f32;
                    let mut dvy = 0.0f32;
                    for he in &half_edges[s..e] {
                        let ni = he.nbr as usize * 2;
                        let dx = pred[ni] - px;
                        let dy = pred[ni + 1] - py;
                        let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
                        let target_len = spring_length;
                        let stretch = (dist - target_len) / dist * k * he.bias;
                        dvx += dx * stretch;
                        dvy += dy * stretch;
                    }
                    slot[0] += dvx;
                    slot[1] += dvy;
                });
            return;
        }
        for idx in start..end {
            let (u, v) = self.edges[idx];
            let ui = u as usize * 2;
            let vi = v as usize * 2;
            let dx = (self.pos[vi] + self.vel[vi]) - (self.pos[ui] + self.vel[ui]);
            let dy = (self.pos[vi + 1] + self.vel[vi + 1]) - (self.pos[ui + 1] + self.vel[ui + 1]);
            let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
            let target_len = spring_length;
            let stretch = (dist - target_len) / dist * spring_strength * alpha;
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
        #[cfg(not(target_arch = "wasm32"))]
        if self.n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            self.vel
                .par_chunks_exact_mut(2)
                .zip(self.pos.par_chunks_exact(2))
                .for_each(|(v, p)| {
                    v[0] += (cx - p[0]) * g;
                    v[1] += (cy - p[1]) * g;
                });
            return;
        }
        for i in 0..self.n {
            self.vel[i * 2] += (cx - self.pos[i * 2]) * g;
            self.vel[i * 2 + 1] += (cy - self.pos[i * 2 + 1]) * g;
        }
    }

    fn integrate(&mut self) {
        let dt = self.params.dt;
        let retain = 1.0 - self.params.velocity_decay;
        let max_v2 = MAX_VELOCITY * MAX_VELOCITY;
        #[cfg(not(target_arch = "wasm32"))]
        if self.n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            self.vel
                .par_chunks_exact_mut(2)
                .zip(self.pos.par_chunks_exact_mut(2))
                .for_each(|(v, p)| {
                    let _ = integrate_body_disp_sq(v, p, retain, dt, max_v2);
                });
        } else {
            let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
            let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
            for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
                let _ = integrate_body_disp_sq(v, p, retain, dt, max_v2);
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
            let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
            for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
                let _ = integrate_body_disp_sq(v, p, retain, dt, max_v2);
            }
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

#[cfg(not(target_arch = "wasm32"))]
fn build_spring_csr(
    n: usize,
    edges: &[(u32, u32)],
    edge_bias: &[(f32, f32)],
) -> (Vec<u32>, Vec<SpringHalfEdge>) {
    let mut offsets = vec![0u32; n + 1];
    for &(u, v) in edges {
        offsets[u as usize + 1] += 1;
        offsets[v as usize + 1] += 1;
    }
    for i in 0..n {
        offsets[i + 1] += offsets[i];
    }
    let total = offsets[n] as usize;
    let mut half_edges = vec![
        SpringHalfEdge {
            nbr: 0,
            bias: 0.0,
        };
        total
    ];
    let mut cursor = offsets[..n].to_vec();
    for (idx, &(u, v)) in edges.iter().enumerate() {
        let (bias_u, bias_v) = edge_bias[idx];
        let pu = cursor[u as usize] as usize;
        half_edges[pu] = SpringHalfEdge {
            nbr: v,
            bias: bias_u,
        };
        cursor[u as usize] += 1;

        let pv = cursor[v as usize] as usize;
        half_edges[pv] = SpringHalfEdge {
            nbr: u,
            bias: bias_v,
        };
        cursor[v as usize] += 1;
    }
    (offsets, half_edges)
}

#[inline]
fn integrate_body_disp_sq(v: &mut [f32], p: &mut [f32], retain: f32, dt: f32, max_v2: f32) -> f32 {
    // Obsidian's complete(.6) retains 60% of velocity.
    v[0] *= retain;
    v[1] *= retain;
    let speed2 = v[0] * v[0] + v[1] * v[1];
    if speed2 > max_v2 {
        let scale = MAX_VELOCITY / speed2.sqrt();
        v[0] *= scale;
        v[1] *= scale;
    }
    let dx = v[0] * dt;
    let dy = v[1] * dt;
    p[0] += dx;
    p[1] += dy;
    dx * dx + dy * dy
}
