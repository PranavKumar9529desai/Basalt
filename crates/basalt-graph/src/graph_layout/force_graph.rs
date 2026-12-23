use std::cmp::Reverse;

use super::collision::CollisionGrid;
use super::community::detect_communities;
use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

/// Layout physics mode for [`ForceGraph`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum LayoutMode {
    /// Original Obsidian-parity force simulation.
    #[default]
    Classic,
    /// Community-aware galaxy seeding with softened inter-community springs.
    Clustered,
}

const GOLDEN_ANGLE: f32 = 2.399_963_2;
const INTRA_SPRING_BIAS_SCALE: f32 = 1.15;
const INTER_SPRING_BIAS_SCALE: f32 = 0.18;
const INTER_SPRING_LEN_SCALE: f32 = 2.4;
const CLUSTERED_GRAVITY_SCALE: f32 = 0.45;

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
    len_scale: f32,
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
    /// Per-edge rest-length multiplier (empty in `Classic` mode for zero overhead).
    edge_len_scale: Vec<f32>,
    /// Layout physics mode.
    mode: LayoutMode,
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
    /// Consecutive calm steps in `Clustered` mode for early settle.
    calm_steps: u8,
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

/// Community galaxy seeding for `LayoutMode::Clustered`.
///
/// Connected communities with size >= 2 are arranged on a golden-angle
/// phyllotaxis galaxy; nodes within each community sit on a local phyllotaxis
/// disc; isolated degree-0 nodes distribute naturally around an outer band.
fn seed_clustered_positions(
    layout: &LayoutGraph,
    communities: &[u32],
    center: [f32; 2],
) -> Vec<f32> {
    let n = layout.node_count;
    let mut pos = vec![0.0f32; n * 2];
    if n == 0 {
        return pos;
    }
    let max_comm = communities.iter().copied().max().unwrap_or(0) as usize;
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); max_comm + 1];
    let mut isolated = Vec::new();
    for i in 0..n {
        let deg = layout.degree.get(i).copied().unwrap_or(0);
        if deg == 0 {
            isolated.push(i);
        } else {
            let cid = communities.get(i).copied().unwrap_or(0) as usize;
            members[cid].push(i);
        }
    }
    let mut ordered_comms: Vec<(usize, usize)> = members
        .iter()
        .enumerate()
        .filter(|(_, nodes)| !nodes.is_empty())
        .map(|(cid, nodes)| (cid, nodes.len()))
        .collect();
    ordered_comms.sort_unstable_by_key(|&(cid, sz)| (Reverse(sz), cid));

    let scale = (n as f32 / 1_000.0).sqrt().clamp(1.0, 3.2);
    let mut num_macro = 0usize;
    for (k, &(cid, sz)) in ordered_comms.iter().enumerate() {
        if sz >= 2 {
            num_macro += 1;
        }
        let r_k = 420.0 * ((k as f32) + 1.0).sqrt() * scale;
        let angle_k = (k as f32) * GOLDEN_ANGLE;
        let cx = center[0] + r_k * angle_k.cos();
        let cy = center[1] + r_k * angle_k.sin();
        for (local_idx, &node) in members[cid].iter().enumerate() {
            let lr = 35.0 * (local_idx as f32).sqrt();
            let la = (local_idx as f32) * GOLDEN_ANGLE;
            pos[node * 2] = cx + lr * la.cos();
            pos[node * 2 + 1] = cy + lr * la.sin();
        }
    }
    seed_isolated_band(&mut pos, &isolated, num_macro, scale, center);
    pos
}

fn seed_isolated_band(
    pos: &mut [f32],
    isolated: &[usize],
    num_macro: usize,
    scale: f32,
    center: [f32; 2],
) {
    if isolated.is_empty() {
        return;
    }
    let base_r = 420.0 * (num_macro.max(1) as f32).sqrt() * scale + 220.0;
    let band_span = 180.0 * (isolated.len() as f32 / 20.0).sqrt().max(1.0);
    let denom = isolated.len() as f32;
    for (idx, &node) in isolated.iter().enumerate() {
        let t = (idx as f32 + 0.5) / denom;
        let r = base_r + t.sqrt() * band_span;
        let angle = (idx as f32) * GOLDEN_ANGLE;
        pos[node * 2] = center[0] + r * angle.cos();
        pos[node * 2 + 1] = center[1] + r * angle.sin();
    }
}

fn build_edge_springs(
    layout: &LayoutGraph,
    mode: LayoutMode,
    communities: &[u32],
) -> (Vec<(f32, f32)>, Vec<f32>) {
    let mut edge_bias = Vec::with_capacity(layout.edges.len());
    let mut edge_len_scale = if mode == LayoutMode::Clustered {
        Vec::with_capacity(layout.edges.len())
    } else {
        Vec::new()
    };
    for &(u, v) in &layout.edges {
        let du = (layout.degree.get(u as usize).copied().unwrap_or(1)).max(1) as f32;
        let dv = (layout.degree.get(v as usize).copied().unwrap_or(1)).max(1) as f32;
        let inv_min_deg = 1.0 / du.min(dv);
        let mut bias_v = (du / (du + dv)) * inv_min_deg;
        let mut bias_u = (dv / (du + dv)) * inv_min_deg;
        if mode == LayoutMode::Clustered {
            let same_comm = communities[u as usize] == communities[v as usize];
            let scale = if same_comm {
                INTRA_SPRING_BIAS_SCALE
            } else {
                INTER_SPRING_BIAS_SCALE
            };
            bias_u *= scale;
            bias_v *= scale;
            edge_len_scale.push(if same_comm {
                1.0
            } else {
                INTER_SPRING_LEN_SCALE
            });
        }
        edge_bias.push((bias_u, bias_v));
    }
    (edge_bias, edge_len_scale)
}

impl ForceGraph {
    /// Create a simulator and seed it the way Obsidian's graph view does: each
    /// node starts at the mean of its already-positioned neighbours plus a
    /// square jitter, and nodes with no positioned neighbour start on a ring
    /// outside the existing hull. A cold open has no existing nodes, so the
    /// ring radius is the full `sqrt(3600 * n / pi)`.
    pub fn new(layout: &LayoutGraph, params: GraphParams) -> Self {
        Self::new_with_mode(layout, params, LayoutMode::Classic, None)
    }

    /// Create a simulator with an explicit [`LayoutMode`] and optional
    /// precomputed community labels (used when `mode == LayoutMode::Clustered`).
    pub fn new_with_mode(
        layout: &LayoutGraph,
        params: GraphParams,
        mode: LayoutMode,
        communities: Option<&[u32]>,
    ) -> Self {
        let n = layout.node_count;
        let owned_comms;
        let comm_slice: &[u32] = if mode == LayoutMode::Clustered {
            match communities {
                Some(c) if c.len() == n => c,
                _ => {
                    owned_comms = detect_communities(n, &layout.edges).labels;
                    &owned_comms
                }
            }
        } else {
            &[]
        };

        let pos = if mode == LayoutMode::Clustered {
            seed_clustered_positions(layout, comm_slice, params.center)
        } else {
            seed_positions(layout, params.center)
        };
        let (edge_bias, edge_len_scale) = build_edge_springs(layout, mode, comm_slice);
        #[cfg(not(target_arch = "wasm32"))]
        let (spring_offsets, spring_half_edges) = if n >= PARALLEL_LINKS_THRESHOLD {
            build_spring_csr(n, &layout.edges, &edge_bias, &edge_len_scale)
        } else {
            (Vec::new(), Vec::new())
        };

        Self {
            n,
            pos,
            vel: vec![0.0f32; n * 2],
            mass: vec![1.0f32; n],
            edges: layout.edges.clone(),
            edge_bias,
            edge_len_scale,
            mode,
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
            calm_steps: 0,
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

    /// Whether the simulation has settled and no node drag is active.
    pub fn is_settled(&self) -> bool {
        self.drag_pin.is_none() && self.alpha_target <= ALPHA_MIN && self.alpha <= ALPHA_MIN + 1e-6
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
            if clamped > ALPHA_MIN {
                self.calm_steps = 0;
            }
        }
    }

    /// Restart the simulation (drag a node, reopen the view, etc.).
    pub fn reheat(&mut self) {
        self.alpha = 1.0;
        self.calm_steps = 0;
    }

    /// Set the current simulation energy directly (clamped to `[0.0, 1.0]`).
    pub fn set_alpha(&mut self, alpha: f32) {
        if alpha.is_finite() {
            self.alpha = alpha.clamp(0.0, 1.0);
            self.calm_steps = 0;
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
        if i < self.n {
            self.pos[i * 2] = x;
            self.pos[i * 2 + 1] = y;
            self.vel[i * 2] = 0.0;
            self.vel[i * 2 + 1] = 0.0;
            self.drag_pin = Some((i, x, y));
            self.calm_steps = 0;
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
        self.calm_steps = 0;
    }

    /// Advance the simulation by one fixed timestep.
    ///
    /// Obsidian's order: cool, repulsion impulse, constant collision impulse,
    /// sequential link springs, per-node centre attraction, then velocity
    /// damping + position.
    pub fn step(&mut self) {
        while !self.step_budgeted(usize::MAX) {}
    }

    /// Advance one full timestep and return per-phase wall-clock durations.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn step_timed(&mut self) -> StepTimings {
        use std::time::Instant;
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
    /// but never spends a work item.
    pub fn step_budgeted(&mut self, mut budget: usize) -> bool {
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
                        let target_len = spring_length * he.len_scale;
                        let stretch = (dist - target_len) / dist * k * he.bias;
                        dvx += dx * stretch;
                        dvy += dy * stretch;
                    }
                    slot[0] += dvx;
                    slot[1] += dvy;
                });
            return;
        }
        let clustered = self.mode == LayoutMode::Clustered;
        for idx in start..end {
            let (u, v) = self.edges[idx];
            let ui = u as usize * 2;
            let vi = v as usize * 2;
            let dx = (self.pos[vi] + self.vel[vi]) - (self.pos[ui] + self.vel[ui]);
            let dy = (self.pos[vi + 1] + self.vel[vi + 1]) - (self.pos[ui + 1] + self.vel[ui + 1]);
            let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
            let target_len = if clustered {
                spring_length * self.edge_len_scale[idx]
            } else {
                spring_length
            };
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
        let gravity = if self.mode == LayoutMode::Clustered {
            self.params.gravity * CLUSTERED_GRAVITY_SCALE
        } else {
            self.params.gravity
        };
        let g = gravity * self.alpha;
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
        let check_early_settle = self.mode == LayoutMode::Clustered
            && self.drag_pin.is_none()
            && self.alpha_target <= ALPHA_MIN
            && self.alpha < 0.08;
        #[cfg(not(target_arch = "wasm32"))]
        let max_disp_sq = if self.n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            if check_early_settle {
                self.vel
                    .par_chunks_exact_mut(2)
                    .zip(self.pos.par_chunks_exact_mut(2))
                    .map(|(v, p)| integrate_body_disp_sq(v, p, retain, dt, max_v2))
                    .reduce(|| 0.0f32, f32::max)
            } else {
                self.vel
                    .par_chunks_exact_mut(2)
                    .zip(self.pos.par_chunks_exact_mut(2))
                    .for_each(|(v, p)| {
                        let _ = integrate_body_disp_sq(v, p, retain, dt, max_v2);
                    });
                0.0
            }
        } else {
            let mut max_d2 = 0.0f32;
            let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
            let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
            for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
                let d2 = integrate_body_disp_sq(v, p, retain, dt, max_v2);
                if check_early_settle && d2 > max_d2 {
                    max_d2 = d2;
                }
            }
            max_d2
        };
        #[cfg(target_arch = "wasm32")]
        let max_disp_sq = {
            let mut max_d2 = 0.0f32;
            let (vel_chunks, _) = self.vel.as_chunks_mut::<2>();
            let (pos_chunks, _) = self.pos.as_chunks_mut::<2>();
            for (v, p) in vel_chunks.iter_mut().zip(pos_chunks.iter_mut()) {
                let d2 = integrate_body_disp_sq(v, p, retain, dt, max_v2);
                if check_early_settle && d2 > max_d2 {
                    max_d2 = d2;
                }
            }
            max_d2
        };

        // Enforce drag pin: keep pinned node exactly at cursor without cursor fighting
        if let Some((i, x, y)) = self.drag_pin {
            if i < self.n {
                self.pos[i * 2] = x;
                self.pos[i * 2 + 1] = y;
                self.vel[i * 2] = 0.0;
                self.vel[i * 2 + 1] = 0.0;
            }
        }

        if check_early_settle {
            if max_disp_sq < 0.0625 {
                self.calm_steps = self.calm_steps.saturating_add(1);
                if self.calm_steps >= 3 {
                    self.alpha = ALPHA_MIN;
                }
            } else {
                self.calm_steps = 0;
            }
        } else {
            self.calm_steps = 0;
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
    edge_len_scale: &[f32],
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
            len_scale: 1.0,
        };
        total
    ];
    let mut cursor = offsets[..n].to_vec();
    let has_len_scale = edge_len_scale.len() == edges.len();
    for (idx, &(u, v)) in edges.iter().enumerate() {
        let (bias_u, bias_v) = edge_bias[idx];
        let len_scale = if has_len_scale {
            edge_len_scale[idx]
        } else {
            1.0
        };
        let pu = cursor[u as usize] as usize;
        half_edges[pu] = SpringHalfEdge {
            nbr: v,
            bias: bias_u,
            len_scale,
        };
        cursor[u as usize] += 1;

        let pv = cursor[v as usize] as usize;
        half_edges[pv] = SpringHalfEdge {
            nbr: u,
            bias: bias_v,
            len_scale,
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
