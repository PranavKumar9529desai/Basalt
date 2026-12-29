//! Tuned ForceAtlas2 physics engine (Jacomy et al. 2014) for ADR-0148 Phase 1
//! `[derived: ADR-0148 §Considered Options]`.
//!
//! Features:
//! - SoA coordinate/velocity/force storage (`px`, `py`, `vx`, `vy`, `fx`, `fy`)
//!   for clean AVX2/NEON auto-vectorization.
//! - Softened sub-linear degree mass `sqrt(deg + 1)` `[derived: ForceAtlas2 degree mass]`.
//! - Parallel Barnes-Hut repulsion via the shared `Sync` `QuadTree` `[derived: ADR-0148]`.
//! - Morton-order repulsion traversal with periodic CSR/position permutation for
//!   cache locality across both quadtree and adjacency reads.
//! - Parallel CSR LinLog attraction (`ln(1 + d / L)`) `[hypothesis]` keeps long
//!   cross-topic bridges from collapsing distinct communities.
//! - Degree-scaled center gravity (`gravity * mass`) `[derived: ForceAtlas2]`.
//! - Fused swing/traction accumulation inside the force pass and allocation-free
//!   Rayon reductions.
//! - Per-node adaptive `swing`/`traction` damping with bounded global speed and
//!   per-step displacement clamp (strict finite safety) `[derived: ForceAtlas2]`.

mod forces;
mod integrate;
#[cfg(test)]
mod tests;

use super::layout_graph::LayoutGraph;
use super::multilevel::{compute_multilevel_positions_soa, split_soa};
use super::params::GraphParams;
use super::quadtree::QuadTree;

pub(super) use forces::{
    compute_forces_and_swing, next_global_speed, rebuild_tree, softened_mass, softened_weight,
    CsrGraph, Fa2Coeffs,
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
/// Permute internal physics arrays into the latest Morton order every N steps.
const MORTON_REORDER_INTERVAL: u16 = 32;

/// Persistent ForceAtlas2 simulation state attached to [`super::ForceGraph`].
///
/// Physics arrays use slot order. Slots start in external node order and are
/// periodically permuted into `tree.morton_order()`; `node_of_slot` /
/// `slot_of_node` translate back to the stable external node indices used by
/// the renderer and wire format.
pub(super) struct Fa2State {
    pub(super) px: Vec<f32>,
    pub(super) py: Vec<f32>,
    pub(super) vx: Vec<f32>,
    pub(super) vy: Vec<f32>,
    pub(super) fx: Vec<f32>,
    pub(super) fy: Vec<f32>,
    prev_fx: Vec<f32>,
    prev_fy: Vec<f32>,
    mass: Vec<f32>,
    csr: CsrGraph,
    speed_boost: Vec<f32>,
    node_of_slot: Vec<u32>,
    slot_of_node: Vec<u32>,
    last_pin: Option<usize>,
    global_speed: f32,
    calm_steps: u32,
    settled: bool,
    steps_since_reorder: u16,
}

impl Fa2State {
    pub(super) fn new(
        layout: &LayoutGraph,
        params: &GraphParams,
        tree: &mut QuadTree,
        seed_positions: Option<&[f32]>,
    ) -> Self {
        let n = layout.node_count;
        let (px, py) = match seed_positions.filter(|s| s.len() == n * 2) {
            Some(flat) => split_soa(flat, n),
            None => compute_multilevel_positions_soa(layout, params, tree),
        };
        let mut px = px;
        let mut py = py;
        forces::sanitize_positions(&mut px, &mut py, params.center);
        let mass = softened_mass(&layout.degree, n);
        let csr = CsrGraph::from_edges(n, &layout.edges);
        Self {
            px,
            py,
            vx: vec![0.0f32; n],
            vy: vec![0.0f32; n],
            fx: vec![0.0f32; n],
            fy: vec![0.0f32; n],
            prev_fx: vec![0.0f32; n],
            prev_fy: vec![0.0f32; n],
            mass,
            csr,
            speed_boost: vec![1.0f32; n],
            node_of_slot: (0..n as u32).collect(),
            slot_of_node: (0..n as u32).collect(),
            last_pin: None,
            global_speed: 1.0,
            calm_steps: 0,
            settled: false,
            steps_since_reorder: 0,
        }
    }

    pub(super) fn reset_dynamics(&mut self) {
        self.prev_fx.fill(0.0);
        self.prev_fy.fill(0.0);
        self.fx.fill(0.0);
        self.fy.fill(0.0);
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

    #[cfg(test)]
    pub(super) fn is_latched(&self) -> bool {
        self.settled
    }

    pub(super) fn set_positions_from_flat(&mut self, positions: &[f32]) {
        let count = (positions.len() / 2).min(self.mass.len());
        for i in 0..count {
            let slot = self.slot_of_node[i] as usize;
            let x = positions[i * 2];
            let y = positions[i * 2 + 1];
            if x.is_finite() {
                self.px[slot] = x;
            }
            if y.is_finite() {
                self.py[slot] = y;
            }
        }
        self.vx.fill(0.0);
        self.vy.fill(0.0);
        self.steps_since_reorder = 0;
    }

    pub(super) fn write_positions_flat(&self, out: &mut [f32]) {
        let n = self.mass.len();
        for i in 0..n {
            let slot = self.slot_of_node[i] as usize;
            out[i * 2] = self.px[slot];
            out[i * 2 + 1] = self.py[slot];
        }
    }

    pub(super) fn set_position(&mut self, node: usize, x: f32, y: f32) {
        if node >= self.mass.len() {
            return;
        }
        let slot = self.slot_of_node[node] as usize;
        self.px[slot] = x;
        self.py[slot] = y;
        self.vx[slot] = 0.0;
        self.vy[slot] = 0.0;
    }

    #[cfg(test)]
    pub(super) fn velocity(&self, node: usize) -> (f32, f32) {
        let slot = self.slot_of_node[node] as usize;
        (self.vx[slot], self.vy[slot])
    }

    pub(super) fn avg_speed(&self) -> f32 {
        let n = self.mass.len();
        if n == 0 {
            return 0.0;
        }
        let mut sum = 0.0f32;
        for i in 0..n {
            sum += (self.vx[i] * self.vx[i] + self.vy[i] * self.vy[i]).sqrt();
        }
        sum / n as f32
    }

    pub(super) fn buffer_bytes(&self) -> usize {
        let floats = self.px.capacity()
            + self.py.capacity()
            + self.vx.capacity()
            + self.vy.capacity()
            + self.fx.capacity()
            + self.fy.capacity()
            + self.prev_fx.capacity()
            + self.prev_fy.capacity()
            + self.mass.capacity()
            + self.speed_boost.capacity();
        let maps = (self.node_of_slot.capacity() + self.slot_of_node.capacity())
            * std::mem::size_of::<u32>();
        floats * std::mem::size_of::<f32>() + maps + self.csr.buffer_bytes()
    }

    /// Run one full ForceAtlas2 step: tree rebuild, parallel fused force pass,
    /// deterministic swing/traction damping, and clamped position integration.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn step(
        &mut self,
        tree: &mut QuadTree,
        params: &GraphParams,
        drag_pin: Option<(usize, f32, f32)>,
        cooling: f32,
        allow_settle: bool,
    ) {
        self.run_step(tree, params, drag_pin, cooling, allow_settle, None);
    }

    /// Timed variant used only by `ForceGraph::step_timed`; keeps `Instant`
    /// sampling off the production `step()` hot path.
    #[cfg(not(target_arch = "wasm32"))]
    #[allow(clippy::too_many_arguments)]
    pub(super) fn step_timed(
        &mut self,
        tree: &mut QuadTree,
        params: &GraphParams,
        drag_pin: Option<(usize, f32, f32)>,
        cooling: f32,
        allow_settle: bool,
    ) -> (f32, f32, f32) {
        let mut timings = (0.0f32, 0.0f32, 0.0f32);
        self.run_step(
            tree,
            params,
            drag_pin,
            cooling,
            allow_settle,
            Some(&mut timings),
        );
        timings
    }

    #[allow(clippy::too_many_arguments)]
    fn run_step(
        &mut self,
        tree: &mut QuadTree,
        params: &GraphParams,
        drag_pin: Option<(usize, f32, f32)>,
        cooling: f32,
        allow_settle: bool,
        mut timings: Option<&mut (f32, f32, f32)>,
    ) {
        if self.settled {
            return;
        }
        let n = self.mass.len();
        if n == 0 {
            self.settled = true;
            return;
        }
        let coeffs = Fa2Coeffs::from_params(params);
        forces::sanitize_positions(&mut self.px, &mut self.py, coeffs.center);
        self.update_drag_boost(drag_pin.map(|(i, _, _)| i));
        let pin_slot = drag_pin.and_then(|(i, x, y)| {
            if i < n {
                Some((self.slot_of_node[i] as usize, x, y))
            } else {
                None
            }
        });

        #[cfg(not(target_arch = "wasm32"))]
        let t0 = timings.as_ref().map(|_| std::time::Instant::now());
        rebuild_tree(tree, &self.px, &self.py, &self.mass, FA2_THETA);
        #[cfg(not(target_arch = "wasm32"))]
        if let (Some(t), Some(start)) = (timings.as_mut(), t0) {
            t.0 = start.elapsed().as_secs_f64() as f32 * 1000.0;
        }

        #[cfg(not(target_arch = "wasm32"))]
        let t1 = timings.as_ref().map(|_| std::time::Instant::now());
        let (total_swing, total_tract) = compute_forces_and_swing(
            tree,
            &self.csr,
            &self.px,
            &self.py,
            &self.mass,
            &self.prev_fx,
            &self.prev_fy,
            coeffs,
            &mut self.fx,
            &mut self.fy,
        );
        self.global_speed = next_global_speed(self.global_speed, total_swing, total_tract);
        #[cfg(not(target_arch = "wasm32"))]
        if let (Some(t), Some(start)) = (timings.as_mut(), t1) {
            t.1 = start.elapsed().as_secs_f64() as f32 * 1000.0;
        }

        #[cfg(not(target_arch = "wasm32"))]
        let t2 = timings.as_ref().map(|_| std::time::Instant::now());
        let max = integrate_fa2(
            &mut self.px,
            &mut self.py,
            &mut self.vx,
            &mut self.vy,
            &self.fx,
            &self.fy,
            &self.prev_fx,
            &self.prev_fy,
            &self.speed_boost,
            self.global_speed,
            coeffs,
            pin_slot,
            cooling,
        );
        #[cfg(not(target_arch = "wasm32"))]
        if let (Some(t), Some(start)) = (timings.as_mut(), t2) {
            t.2 = start.elapsed().as_secs_f64() as f32 * 1000.0;
        }
        if allow_settle && drag_pin.is_none() && max <= SETTLED_DISP_THRESHOLD {
            self.calm_steps = self.calm_steps.saturating_add(1);
            if self.calm_steps >= SETTLE_CALM_STEPS {
                self.settled = true;
                self.fx.fill(0.0);
                self.fy.fill(0.0);
                self.prev_fx.fill(0.0);
                self.prev_fy.fill(0.0);
                self.vx.fill(0.0);
                self.vy.fill(0.0);
                return;
            }
        } else {
            self.calm_steps = 0;
        }
        std::mem::swap(&mut self.prev_fx, &mut self.fx);
        std::mem::swap(&mut self.prev_fy, &mut self.fy);

        self.steps_since_reorder = self.steps_since_reorder.saturating_add(1);
        if self.steps_since_reorder >= MORTON_REORDER_INTERVAL {
            let order = tree.morton_order();
            if order.len() == n && n > 1 {
                self.permute_morton(order);
                self.steps_since_reorder = 0;
            }
        }
    }

    fn update_drag_boost(&mut self, pin: Option<usize>) {
        if self.last_pin == pin {
            return;
        }
        self.last_pin = pin;
        let n = self.mass.len();
        let Some(p) = pin else {
            self.speed_boost.fill(1.0);
            return;
        };
        if p >= n {
            self.speed_boost.fill(1.0);
            return;
        }
        let ps = self.slot_of_node[p] as usize;
        self.speed_boost.fill(0.85);
        self.speed_boost[ps] = 0.0;
        for &u in self.csr.adj(ps) {
            let ui = u as usize;
            if ui != ps {
                self.speed_boost[ui] = self.speed_boost[ui].max(2.5);
                for &v in self.csr.adj(ui) {
                    let vi = v as usize;
                    if vi != ps {
                        self.speed_boost[vi] = self.speed_boost[vi].max(1.6);
                    }
                }
            }
        }
    }

    /// Permute every slot-indexed physics buffer (positions, velocities,
    /// forces, mass, drag boost, CSR, and the external mapping) into the
    /// latest Morton order. `order[new_slot] = old_slot`.
    fn permute_morton(&mut self, order: &[u32]) {
        let n = self.mass.len();
        let mut inverse = vec![0u32; n];
        for (new_slot, &old_slot) in order.iter().enumerate() {
            inverse[old_slot as usize] = new_slot as u32;
        }
        let mut visited = vec![false; n];
        permute_copy_in_place(&mut self.px, &inverse, &mut visited);
        permute_copy_in_place(&mut self.py, &inverse, &mut visited);
        permute_copy_in_place(&mut self.vx, &inverse, &mut visited);
        permute_copy_in_place(&mut self.vy, &inverse, &mut visited);
        permute_copy_in_place(&mut self.fx, &inverse, &mut visited);
        permute_copy_in_place(&mut self.fy, &inverse, &mut visited);
        permute_copy_in_place(&mut self.prev_fx, &inverse, &mut visited);
        permute_copy_in_place(&mut self.prev_fy, &inverse, &mut visited);
        permute_copy_in_place(&mut self.mass, &inverse, &mut visited);
        permute_copy_in_place(&mut self.speed_boost, &inverse, &mut visited);

        let old_nodes = std::mem::take(&mut self.node_of_slot);
        let mut new_nodes = vec![0u32; n];
        for (new_slot, &old_slot) in order.iter().enumerate() {
            new_nodes[new_slot] = old_nodes[old_slot as usize];
        }
        for (new_slot, &node) in new_nodes.iter().enumerate() {
            self.slot_of_node[node as usize] = new_slot as u32;
        }
        self.node_of_slot = new_nodes;
        self.csr.permute_morton(order, &inverse);
    }
}

/// In-place apply `new[inverse[old]] = old[old]` for any `Copy` element.
fn permute_copy_in_place<T: Copy>(values: &mut [T], inverse: &[u32], visited: &mut [bool]) {
    let n = values.len();
    visited.fill(false);
    for start in 0..n {
        if visited[start] {
            continue;
        }
        let mut idx = start;
        let mut carry = values[idx];
        loop {
            visited[idx] = true;
            let dest = inverse[idx] as usize;
            if dest == start {
                values[start] = carry;
                break;
            }
            std::mem::swap(&mut values[dest], &mut carry);
            idx = dest;
        }
    }
}
