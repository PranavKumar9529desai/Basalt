//! Tuned ForceAtlas2 physics engine (Jacomy et al. 2014) for ADR-0148 Phase 1
//! `[derived: ADR-0148 §Considered Options]`.
//!
//! Features:
//! - Softened sub-linear degree mass `sqrt(deg + 1)` `[derived: ForceAtlas2 degree mass]`.
//! - Parallel Barnes-Hut repulsion via the shared `Sync` `QuadTree` `[derived: ADR-0148]`.
//! - Parallel CSR LinLog attraction (`ln(1 + d / L)`) `[hypothesis]` keeps long
//!   cross-topic bridges from collapsing distinct communities.
//! - Degree-scaled center gravity (`gravity * mass`) `[derived: ForceAtlas2]`.
//! - Per-node adaptive `swing`/`traction` damping with bounded global speed and
//!   per-step displacement clamp (strict finite safety) `[derived: ForceAtlas2]`.
//! - Elastic 1-2 hop local drag boost when a node is pinned `[hypothesis]`.
//! - Alpha-cooled integration and a max-displacement calm streak settle and
//!   freeze the layout; interactions wake it again.

mod forces;
mod integrate;
#[cfg(test)]
mod tests;

use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

pub(super) use forces::{
    accumulate_swing_traction, compute_forces_into, next_global_speed, rebuild_tree,
    softened_mass, softened_weight, CsrGraph, Fa2Coeffs,
};
pub(super) use integrate::integrate_fa2;

/// Canonical ForceAtlas2 Barnes-Hut opening criterion (higher than Obsidian's 0.9
/// to cut tree traversal work roughly in half with negligible visual difference)
/// `[hypothesis]`.
pub(super) const FA2_THETA: f32 = 1.2;

#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_THRESHOLD: usize = 256;
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_CHUNK_NODES: usize = 512;
const MIN_GLOBAL_SPEED: f32 = 0.01;
const MAX_GLOBAL_SPEED: f32 = 5.0;
const JITTER_TOLERANCE: f32 = 1.0;
const MAX_SPEED_RISE: f32 = 0.5;
const SETTLED_DISP_THRESHOLD: f32 = 0.05;
const SETTLE_CALM_STEPS: u32 = 6;

/// Persistent ForceAtlas2 simulation state attached to [`super::ForceGraph`].
pub(super) struct Fa2State {
    csr: CsrGraph,
    prev_force: Vec<f32>,
    force: Vec<f32>,
    speed_boost: Vec<f32>,
    last_pin: Option<usize>,
    global_speed: f32,
    calm_steps: u32,
    settled: bool,
    #[cfg(not(target_arch = "wasm32"))]
    last_tree_ms: f32,
    #[cfg(not(target_arch = "wasm32"))]
    last_force_ms: f32,
    #[cfg(not(target_arch = "wasm32"))]
    last_integ_ms: f32,
}

impl Fa2State {
    pub(super) fn new(layout: &LayoutGraph) -> Self {
        let n = layout.node_count;
        Self {
            csr: CsrGraph::from_edges(n, &layout.edges),
            prev_force: vec![0.0f32; n * 2],
            force: vec![0.0f32; n * 2],
            speed_boost: vec![1.0f32; n],
            last_pin: None,
            global_speed: 1.0,
            calm_steps: 0,
            settled: false,
            #[cfg(not(target_arch = "wasm32"))]
            last_tree_ms: 0.0,
            #[cfg(not(target_arch = "wasm32"))]
            last_force_ms: 0.0,
            #[cfg(not(target_arch = "wasm32"))]
            last_integ_ms: 0.0,
        }
    }

    pub(super) fn reset_dynamics(&mut self) {
        self.prev_force.fill(0.0);
        self.force.fill(0.0);
        self.global_speed = 1.0;
        self.calm_steps = 0;
        self.settled = false;
    }

    pub(super) fn wake(&mut self) {
        self.calm_steps = 0;
        self.settled = false;
    }

    pub(super) fn is_settled(&self, has_pin: bool) -> bool {
        !has_pin && self.settled
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn last_timings(&self) -> (f32, f32, f32) {
        (self.last_tree_ms, self.last_force_ms, self.last_integ_ms)
    }

    /// Run one full ForceAtlas2 step: tree rebuild, parallel fused force pass,
    /// deterministic swing/traction damping, and clamped position integration.
    pub(super) fn step(
        &mut self,
        pos: &mut [f32],
        vel: &mut [f32],
        mass: &[f32],
        tree: &mut QuadTree,
        params: &GraphParams,
        drag_pin: Option<(usize, f32, f32)>,
        cooling: f32,
    ) {
        if self.settled {
            return;
        }
        let n = mass.len();
        if n == 0 {
            self.settled = true;
            return;
        }
        let coeffs = Fa2Coeffs::from_params(params);
        forces::sanitize_positions(pos, coeffs.center);
        self.update_drag_boost(drag_pin.map(|(i, _, _)| i));

        #[cfg(not(target_arch = "wasm32"))]
        let t0 = std::time::Instant::now();
        rebuild_tree(tree, pos, mass, FA2_THETA);
        #[cfg(not(target_arch = "wasm32"))]
        let tree_ms = t0.elapsed().as_secs_f64() as f32 * 1000.0;

        #[cfg(not(target_arch = "wasm32"))]
        let t1 = std::time::Instant::now();
        compute_forces_into(tree, &self.csr, pos, mass, coeffs, &mut self.force);
        let (total_swing, total_tract) =
            accumulate_swing_traction(n, mass, &self.force, &self.prev_force);
        self.global_speed =
            next_global_speed(self.global_speed, total_swing, total_tract);
        #[cfg(not(target_arch = "wasm32"))]
        let force_ms = t1.elapsed().as_secs_f64() as f32 * 1000.0;

        #[cfg(not(target_arch = "wasm32"))]
        let t2 = std::time::Instant::now();
        let max = integrate_fa2(
            pos,
            vel,
            &self.force,
            &self.prev_force,
            &self.speed_boost,
            self.global_speed,
            coeffs,
            drag_pin,
            cooling,
        );
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.last_tree_ms = tree_ms;
            self.last_force_ms = force_ms;
            self.last_integ_ms = t2.elapsed().as_secs_f64() as f32 * 1000.0;
        }
        if drag_pin.is_none() && max <= SETTLED_DISP_THRESHOLD {
            self.calm_steps = self.calm_steps.saturating_add(1);
            if self.calm_steps >= SETTLE_CALM_STEPS {
                self.settled = true;
                self.force.fill(0.0);
                self.prev_force.fill(0.0);
                vel.fill(0.0);
                return;
            }
        } else {
            self.calm_steps = 0;
        }
        std::mem::swap(&mut self.prev_force, &mut self.force);
    }

    fn update_drag_boost(&mut self, pin: Option<usize>) {
        if self.last_pin == pin {
            return;
        }
        self.last_pin = pin;
        let Some(p) = pin else {
            self.speed_boost.fill(1.0);
            return;
        };
        if p >= self.speed_boost.len() {
            self.speed_boost.fill(1.0);
            return;
        }
        self.speed_boost.fill(0.85);
        self.speed_boost[p] = 0.0;
        for &u in self.csr.adj(p) {
            let ui = u as usize;
            if ui != p {
                self.speed_boost[ui] = self.speed_boost[ui].max(2.5);
                for &v in self.csr.adj(ui) {
                    let vi = v as usize;
                    if vi != p {
                        self.speed_boost[vi] = self.speed_boost[vi].max(1.6);
                    }
                }
            }
        }
    }
}
