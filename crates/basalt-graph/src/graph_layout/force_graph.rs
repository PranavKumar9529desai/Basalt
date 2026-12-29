use super::classic::{ClassicState, ADAPTIVE_THETA_MIN, ADAPTIVE_THETA_THRESHOLD};
use super::force_atlas2::Fa2State;
use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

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

/// Mode-tagged simulation buffers. Classic-only buffers (spring CSR, collision
/// grid, edge bias) are never allocated by a Clustered session and vice versa.
enum ModeState {
    Classic(ClassicState),
    Clustered(Fa2State),
}

/// Force-directed simulator over a `LayoutGraph`.
///
/// Physics state is stored in SoA form (`px`, `py`, `vx`, `vy`, `fx`, `fy`)
/// while `positions()` exposes the flat interleaved `[x0, y0, ...]` renderer
/// buffer in stable external node order.
pub struct ForceGraph {
    n: usize,
    edges: Vec<(u32, u32)>,
    /// Interleaved render/wire position mirror in external node order.
    pos_flat: Vec<f32>,
    state: ModeState,
    /// Shared quadtree (also reused by the multilevel initializer).
    tree: QuadTree,
    params: GraphParams,
    /// Cooling factor: 1.0 at full force, decays toward `alpha_target` / `ALPHA_MIN`.
    alpha: f32,
    /// Target cooling factor (0.0 at rest, ~0.3 while dragging a node).
    alpha_target: f32,
    /// Extra cooling below the Classic alpha floor for ForceAtlas2 settlement.
    fa2_cooling: f32,
    /// Active node drag pin: external node index + locked `(x, y)`.
    drag_pin: Option<(usize, f32, f32)>,
    /// Phase-split step state (ADR-0140 decision 30): a step may span ticks.
    phase: StepPhase,
    /// Next body/edge index inside the current splittable phase.
    phase_cursor: usize,
    /// True when constructed from incremental seed positions.
    incremental_seed: bool,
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

impl ForceGraph {
    /// Create a simulator and seed it the way Obsidian's graph view does.
    pub fn new(layout: &LayoutGraph, params: GraphParams) -> Self {
        Self::new_with_mode_and_seed(layout, params, LayoutMode::Classic, None)
    }

    /// Create a simulator with an explicit [`LayoutMode`]. `Classic` keeps the
    /// Obsidian force laws; `Clustered` uses deterministic multilevel ForceAtlas2.
    pub fn new_with_mode(layout: &LayoutGraph, params: GraphParams, mode: LayoutMode) -> Self {
        Self::new_with_mode_and_seed(layout, params, mode, None)
    }

    /// Seed-aware constructor. When `seed_positions` (flat `[x0, y0, ...]` in
    /// external node order) is supplied with `2 * node_count` entries, the
    /// expensive multilevel initialization is skipped and the seeds are used
    /// directly; incremental graph refreshes therefore avoid computing and
    /// immediately overwriting a fresh 25k multilevel layout.
    pub fn new_with_mode_and_seed(
        layout: &LayoutGraph,
        params: GraphParams,
        mode: LayoutMode,
        seed_positions: Option<Vec<f32>>,
    ) -> Self {
        let n = layout.node_count;
        let mut tree = QuadTree::with_capacity(n);
        let seed_ref = seed_positions.as_deref().filter(|seed| seed.len() == n * 2);
        let state = match mode {
            LayoutMode::Classic => ModeState::Classic(ClassicState::new(layout, &params, seed_ref)),
            LayoutMode::Clustered => {
                ModeState::Clustered(Fa2State::new(layout, &params, &mut tree, seed_ref))
            }
        };
        let mut pos_flat = vec![0.0f32; n * 2];
        match &state {
            ModeState::Classic(classic) => classic.write_positions_flat(&mut pos_flat),
            ModeState::Clustered(clustered) => clustered.write_positions_flat(&mut pos_flat),
        }
        Self {
            n,
            edges: layout.edges.clone(),
            pos_flat,
            state,
            tree,
            params,
            alpha: 1.0,
            alpha_target: 0.0,
            fa2_cooling: 1.0,
            drag_pin: None,
            phase: StepPhase::BuildTree,
            phase_cursor: 0,
            incremental_seed: seed_ref.is_some(),
        }
    }

    /// Whether this simulator was constructed from incremental seed positions
    /// (and therefore skipped multilevel layout initialization).
    #[inline]
    pub fn used_incremental_seed(&self) -> bool {
        self.incremental_seed
    }

    /// Active layout physics mode.
    #[inline]
    pub fn mode(&self) -> LayoutMode {
        match &self.state {
            ModeState::Classic(_) => LayoutMode::Classic,
            ModeState::Clustered(_) => LayoutMode::Clustered,
        }
    }

    /// Approximate heap bytes held by Classic-only simulation buffers (0 in
    /// Clustered sessions).
    pub fn classic_buffer_bytes(&self) -> usize {
        match &self.state {
            ModeState::Classic(classic) => classic.buffer_bytes(),
            ModeState::Clustered(_) => 0,
        }
    }

    /// Approximate heap bytes held by Clustered-only simulation buffers (0 in
    /// Classic sessions).
    pub fn clustered_buffer_bytes(&self) -> usize {
        match &self.state {
            ModeState::Classic(_) => 0,
            ModeState::Clustered(clustered) => clustered.buffer_bytes(),
        }
    }

    #[cfg(test)]
    pub(super) fn fa2_latched_for_test(&self) -> bool {
        matches!(&self.state, ModeState::Clustered(fa2) if fa2.is_latched())
    }

    fn reset_fa2_dynamics(&mut self) {
        if let ModeState::Clustered(fa2) = &mut self.state {
            fa2.reset_dynamics();
        }
    }

    fn wake_fa2(&mut self) {
        if let ModeState::Clustered(fa2) = &mut self.state {
            fa2.wake();
        }
    }

    /// Whether the simulation has settled and no node drag is active.
    pub fn is_settled(&self) -> bool {
        match &self.state {
            ModeState::Classic(_) => {
                self.drag_pin.is_none()
                    && self.alpha_target <= ALPHA_MIN
                    && self.alpha <= ALPHA_MIN + 1e-6
            }
            ModeState::Clustered(fa2) => {
                self.alpha_target <= ALPHA_MIN && fa2.is_settled(self.drag_pin.is_some())
            }
        }
    }

    /// Replace node positions from a flat `[x0, y0, ...]` buffer and zero velocities.
    pub fn set_positions(&mut self, positions: &[f32]) {
        match &mut self.state {
            ModeState::Classic(classic) => {
                classic.set_positions_from_flat(positions);
                classic.write_positions_flat(&mut self.pos_flat);
            }
            ModeState::Clustered(clustered) => {
                clustered.set_positions_from_flat(positions);
                clustered.write_positions_flat(&mut self.pos_flat);
            }
        }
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
            self.alpha_target = target.clamp(0.0, 1.0);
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

    /// Flat position buffer `[x0, y0, x1, y1, ...]` in stable external node
    /// order; ready to ship to WebGL/wire.
    #[inline]
    pub fn positions(&self) -> &[f32] {
        &self.pos_flat
    }

    /// Pin a node (e.g. while dragging) to lock its position and cancel velocity.
    pub fn set_position(&mut self, i: usize, x: f32, y: f32) {
        if !x.is_finite() || !y.is_finite() || i >= self.n {
            return;
        }
        match &mut self.state {
            ModeState::Classic(classic) => classic.set_position(i, x, y),
            ModeState::Clustered(clustered) => clustered.set_position(i, x, y),
        }
        self.pos_flat[i * 2] = x;
        self.pos_flat[i * 2 + 1] = y;
        self.drag_pin = Some((i, x, y));
        self.wake_fa2();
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
        let drag_pin = self.drag_pin;
        if self.mode() == LayoutMode::Clustered {
            let cooling = self.fa2_cooling();
            let allow_settle = drag_pin.is_none() && self.alpha_target <= ALPHA_MIN;
            if let ModeState::Clustered(fa2) = &mut self.state {
                fa2.step(
                    &mut self.tree,
                    &self.params,
                    drag_pin,
                    cooling,
                    allow_settle,
                );
                fa2.write_positions_flat(&mut self.pos_flat);
            }
            return;
        }
        self.cool_alpha();
        let theta = self.effective_theta();
        let alpha = self.alpha;
        if let ModeState::Classic(classic) = &mut self.state {
            classic.step_full(
                &mut self.tree,
                theta,
                &self.edges,
                &self.params,
                alpha,
                drag_pin,
            );
            classic.write_positions_flat(&mut self.pos_flat);
        }
        self.phase_cursor = 0;
        self.phase = StepPhase::BuildTree;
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

    /// Advance one full timestep and return per-phase wall-clock durations.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn step_timed(&mut self) -> StepTimings {
        if self.is_settled() {
            return StepTimings::default();
        }
        let drag_pin = self.drag_pin;
        if self.mode() == LayoutMode::Clustered {
            let cooling = self.fa2_cooling();
            let allow_settle = drag_pin.is_none() && self.alpha_target <= ALPHA_MIN;
            let (tree_ms, repel_ms, integ_ms) = if let ModeState::Clustered(fa2) = &mut self.state {
                let t = fa2.step_timed(
                    &mut self.tree,
                    &self.params,
                    drag_pin,
                    cooling,
                    allow_settle,
                );
                fa2.write_positions_flat(&mut self.pos_flat);
                t
            } else {
                (0.0, 0.0, 0.0)
            };
            return StepTimings {
                tree_ms,
                repel_ms,
                collide_ms: 0.0,
                links_ms: 0.0,
                integ_ms,
            };
        }
        self.cool_alpha();
        let theta = self.effective_theta();
        let alpha = self.alpha;
        let timings = if let ModeState::Classic(classic) = &mut self.state {
            let t = classic.step_timed(
                &mut self.tree,
                theta,
                &self.edges,
                &self.params,
                alpha,
                drag_pin,
            );
            classic.write_positions_flat(&mut self.pos_flat);
            t
        } else {
            (0.0, 0.0, 0.0, 0.0, 0.0)
        };
        self.phase_cursor = 0;
        self.phase = StepPhase::BuildTree;
        StepTimings {
            tree_ms: timings.0,
            repel_ms: timings.1,
            collide_ms: timings.2,
            links_ms: timings.3,
            integ_ms: timings.4,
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
        if self.mode() == LayoutMode::Clustered {
            if !self.is_settled() {
                self.step();
            }
            return true;
        }
        loop {
            match self.phase {
                StepPhase::BuildTree => {
                    if self.alpha_target == 0.0 {
                        self.alpha = (self.alpha * ALPHA_DECAY).max(ALPHA_MIN);
                    } else {
                        let next =
                            self.alpha + (self.alpha_target - self.alpha) * (1.0 - ALPHA_DECAY);
                        self.alpha = next.max(ALPHA_MIN);
                    }
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.sanitize_finite(self.params.center);
                        self.tree.begin_build(&classic.px, &classic.py);
                    }
                    self.phase_cursor = 0;
                    self.phase = StepPhase::InsertBodies;
                }
                StepPhase::InsertBodies => {
                    let end = self.phase_cursor.saturating_add(budget).min(self.n);
                    if let ModeState::Classic(classic) = &mut self.state {
                        self.tree.insert_range(
                            &classic.px,
                            &classic.py,
                            &classic.mass,
                            self.phase_cursor,
                            end,
                        );
                    }
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.n {
                        return false;
                    }
                    self.phase = StepPhase::FinishTree;
                }
                StepPhase::FinishTree => {
                    let theta = self.effective_theta();
                    if let ModeState::Classic(classic) = &mut self.state {
                        self.tree.finish_build(
                            theta * theta,
                            &classic.px,
                            &classic.py,
                            &classic.mass,
                        );
                    }
                    self.phase_cursor = 0;
                    self.phase = StepPhase::Repulsion;
                }
                StepPhase::Repulsion => {
                    let end = self.phase_cursor.saturating_add(budget).min(self.n);
                    let repulsion = self.params.repulsion;
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.compute_repulsion_range(
                            self.phase_cursor,
                            end,
                            &self.tree,
                            repulsion,
                        );
                    }
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.n {
                        return false;
                    }
                    self.phase_cursor = 0;
                    self.phase = StepPhase::ApplyRepulsion;
                }
                StepPhase::ApplyRepulsion => {
                    let dt_alpha = self.params.dt * self.alpha;
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.apply_repulsion(dt_alpha);
                    }
                    self.phase = StepPhase::Collision;
                }
                StepPhase::Collision => {
                    let bounds = self.tree.bounds();
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.apply_collision(bounds);
                    }
                    self.phase_cursor = 0;
                    self.phase = StepPhase::Links;
                }
                StepPhase::Links => {
                    let end = self
                        .phase_cursor
                        .saturating_add(budget)
                        .min(self.edges.len());
                    let alpha = self.alpha;
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.apply_links_range(
                            self.phase_cursor,
                            end,
                            &self.edges,
                            &self.params,
                            alpha,
                        );
                    }
                    budget -= end - self.phase_cursor;
                    self.phase_cursor = end;
                    if end < self.edges.len() {
                        return false;
                    }
                    self.phase = StepPhase::Integrate;
                }
                StepPhase::Integrate => {
                    let drag_pin = self.drag_pin;
                    if let ModeState::Classic(classic) = &mut self.state {
                        classic.center_and_integrate(&self.params, self.alpha);
                        classic.enforce_drag_pin(drag_pin);
                        classic.write_positions_flat(&mut self.pos_flat);
                    }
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

    /// Velocity of one node — used by the reference-law fixtures.
    #[cfg(test)]
    pub(super) fn velocity(&self, i: usize) -> (f32, f32) {
        match &self.state {
            ModeState::Classic(classic) => classic.velocity(i),
            ModeState::Clustered(clustered) => clustered.velocity(i),
        }
    }

    /// Mean speed across all nodes — a cheap settling metric for tests/tuning.
    pub fn avg_speed(&self) -> f32 {
        match &self.state {
            ModeState::Classic(classic) => {
                let n = classic.vx.len();
                if n == 0 {
                    return 0.0;
                }
                let mut sum = 0.0f32;
                for i in 0..n {
                    let vx = classic.vx[i];
                    let vy = classic.vy[i];
                    sum += (vx * vx + vy * vy).sqrt();
                }
                sum / n as f32
            }
            ModeState::Clustered(clustered) => clustered.avg_speed(),
        }
    }
}
