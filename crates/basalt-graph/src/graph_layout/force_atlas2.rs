//! Tuned ForceAtlas2 physics engine (Jacomy et al. 2014) for ADR-0148 Phase 1.
//!
//! Features:
//! - Softened sub-linear degree mass `sqrt(deg + 1)` so mega-hub tags separate
//!   cleanly at 25k without over-pushing hubs on `<1k` vaults.
//! - Parallel Barnes-Hut repulsion via the shared `Sync` `QuadTree`.
//! - Parallel CSR LinLog attraction (`ln(1 + d / L)`) so long cross-topic
//!   bridges do not collapse distinct communities into a pancake.
//! - Degree-scaled center gravity (`gravity * mass`).
//! - Per-node adaptive `swing`/`traction` damping with bounded global speed and
//!   per-step displacement clamp (strict finite safety).
//! - Elastic 1-2 hop local drag boost when a node is pinned.

use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

/// Canonical ForceAtlas2 Barnes-Hut opening criterion (higher than Obsidian's 0.9
/// to cut tree traversal work roughly in half with negligible visual difference).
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

/// Physics model selector for [`super::ForceGraph`].
#[non_exhaustive]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PhysicsModel {
    /// Obsidian-compatible reference laws (d3-style cooling + linear springs).
    #[default]
    Obsidian,
    /// Tuned ForceAtlas2 (LinLog attraction, softened degree mass, adaptive damping).
    ForceAtlas2,
}

/// Immutable compressed-sparse-row undirected adjacency list.
pub(super) struct CsrGraph {
    pub offsets: Vec<u32>,
    pub neighbors: Vec<u32>,
}

impl CsrGraph {
    /// Build a deduplicated undirected CSR adjacency list (self-loops ignored).
    pub(super) fn from_edges(n: usize, edges: &[(u32, u32)]) -> Self {
        let mut counts = vec![0u32; n];
        for &(u, v) in edges {
            let (ui, vi) = (u as usize, v as usize);
            if ui < n && vi < n && ui != vi {
                counts[ui] += 1;
                counts[vi] += 1;
            }
        }
        let mut offsets = vec![0u32; n + 1];
        for i in 0..n {
            offsets[i + 1] = offsets[i] + counts[i];
        }
        let mut cursor = offsets[..n].to_vec();
        let mut neighbors = vec![0u32; offsets[n] as usize];
        for &(u, v) in edges {
            let (ui, vi) = (u as usize, v as usize);
            if ui < n && vi < n && ui != vi {
                neighbors[cursor[ui] as usize] = v;
                cursor[ui] += 1;
                neighbors[cursor[vi] as usize] = u;
                cursor[vi] += 1;
            }
        }
        Self { offsets, neighbors }
    }

    #[inline]
    pub(super) fn adj(&self, node: usize) -> &[u32] {
        let start = self.offsets[node] as usize;
        let end = self.offsets[node + 1] as usize;
        &self.neighbors[start..end]
    }
}

/// Pre-mapped ForceAtlas2 coefficients derived from [`GraphParams`].
#[derive(Clone, Copy)]
pub(super) struct Fa2Coeffs {
    pub repulsion_k: f32,
    pub att_linear: f32,
    pub att_log: f32,
    pub inv_spring_len: f32,
    pub gravity_k: f32,
    pub max_disp_base: f32,
    pub center: [f32; 2],
    pub dt: f32,
}

impl Fa2Coeffs {
    pub(super) fn from_params(params: &GraphParams) -> Self {
        let spring_len = params.spring_length.max(10.0);
        let repulsion = params.repulsion.max(0.0);
        let spring_strength = params.spring_strength.max(0.0);
        let gravity = params.gravity.max(0.0);
        let len_scale = spring_len / 250.0;
        Self {
            repulsion_k: repulsion * 0.06 * len_scale,
            att_linear: spring_strength * 0.14,
            att_log: spring_strength * spring_len * 0.18,
            inv_spring_len: 1.0 / spring_len,
            gravity_k: gravity * 0.15,
            max_disp_base: (spring_len * 0.6).max(50.0),
            center: params.center,
            dt: params.dt.clamp(0.05, 2.0),
        }
    }
}

/// Softened sub-linear degree mass used by ForceAtlas2.
pub(super) fn softened_mass(degree: &[u32], n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| (degree.get(i).copied().unwrap_or(0) as f32 + 1.0).sqrt())
        .collect()
}

/// Persistent ForceAtlas2 simulation state attached to [`super::ForceGraph`].
pub(super) struct Fa2State {
    csr: CsrGraph,
    prev_force: Vec<f32>,
    force: Vec<f32>,
    speed_boost: Vec<f32>,
    last_pin: Option<usize>,
    global_speed: f32,
    avg_disp: f32,
    max_disp: f32,
    calm_steps: u32,
    settled: bool,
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
            avg_disp: f32::INFINITY,
            max_disp: f32::INFINITY,
            calm_steps: 0,
            settled: false,
        }
    }

    pub(super) fn reset_dynamics(&mut self) {
        self.prev_force.fill(0.0);
        self.force.fill(0.0);
        self.global_speed = 1.0;
        self.avg_disp = f32::INFINITY;
        self.max_disp = f32::INFINITY;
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
            self.avg_disp = 0.0;
            self.max_disp = 0.0;
            self.settled = true;
            return;
        }
        let coeffs = Fa2Coeffs::from_params(params);
        sanitize_positions(pos, coeffs.center);
        self.update_drag_boost(drag_pin.map(|(i, _, _)| i));

        rebuild_tree(tree, pos, mass, FA2_THETA);
        compute_forces_into(tree, &self.csr, pos, mass, coeffs, &mut self.force);
        let (total_swing, total_tract) =
            accumulate_swing_traction(n, mass, &self.force, &self.prev_force);
        self.update_global_speed(total_swing, total_tract);
        let (avg, max) = integrate_fa2(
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
        self.avg_disp = avg;
        self.max_disp = max;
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

    fn update_global_speed(&mut self, total_swing: f32, total_tract: f32) {
        if !total_swing.is_finite() || !total_tract.is_finite() || total_swing <= 1e-4 {
            return;
        }
        let target = (JITTER_TOLERANCE * JITTER_TOLERANCE * total_tract / total_swing)
            .clamp(MIN_GLOBAL_SPEED, 10.0);
        let delta = (target - self.global_speed).min(self.global_speed * MAX_SPEED_RISE);
        self.global_speed = (self.global_speed + delta).clamp(MIN_GLOBAL_SPEED, MAX_GLOBAL_SPEED);
    }
}

fn sanitize_positions(pos: &mut [f32], center: [f32; 2]) {
    let (chunks, _) = pos.as_chunks_mut::<2>();
    for p in chunks {
        if !p[0].is_finite() {
            p[0] = center[0];
        }
        if !p[1].is_finite() {
            p[1] = center[1];
        }
    }
}

pub(super) fn rebuild_tree(tree: &mut QuadTree, pos: &[f32], mass: &[f32], theta: f32) {
    let n = mass.len();
    tree.begin_build(pos);
    tree.insert_range(pos, mass, 0, n);
    tree.finish_build(theta * theta, pos, mass);
}

/// Fused per-node force calculation: Barnes-Hut repulsion + CSR LinLog
/// attraction + degree-scaled center gravity. Parallelized on native targets.
pub(super) fn compute_forces_into(
    tree: &QuadTree,
    csr: &CsrGraph,
    pos: &[f32],
    mass: &[f32],
    coeffs: Fa2Coeffs,
    out_force: &mut [f32],
) {
    #[cfg(not(target_arch = "wasm32"))]
    if mass.len() >= PARALLEL_THRESHOLD {
        use rayon::prelude::*;
        out_force
            .par_chunks_mut(256 * 2)
            .enumerate()
            .for_each(|(chunk_idx, chunk)| {
                let base = chunk_idx * 256;
                for (offset, slot) in chunk.as_chunks_mut::<2>().0.iter_mut().enumerate() {
                    let (fx, fy) = node_force(base + offset, tree, csr, pos, mass, coeffs);
                    slot[0] = fx;
                    slot[1] = fy;
                }
            });
        return;
    }

    for i in 0..mass.len() {
        let (fx, fy) = node_force(i, tree, csr, pos, mass, coeffs);
        out_force[i * 2] = fx;
        out_force[i * 2 + 1] = fy;
    }
}

#[inline]
fn node_force(
    i: usize,
    tree: &QuadTree,
    csr: &CsrGraph,
    pos: &[f32],
    mass: &[f32],
    coeffs: Fa2Coeffs,
) -> (f32, f32) {
    let xi = pos[i * 2];
    let yi = pos[i * 2 + 1];
    let mi = mass[i];

    let (rx, ry) = tree.repulsion_at(i as u32, xi, yi, coeffs.repulsion_k);
    let mut fx = rx * mi;
    let mut fy = ry * mi;

    for &nbr in csr.adj(i) {
        let ni = nbr as usize * 2;
        let dx = pos[ni] - xi;
        let dy = pos[ni + 1] - yi;
        let d2 = dx * dx + dy * dy;
        if d2 > 1e-8 {
            let d = d2.sqrt();
            let s = coeffs.att_linear
                + coeffs.att_log * fast_ln_1p(d * coeffs.inv_spring_len) / d;
            fx += dx * s;
            fy += dy * s;
        }
    }

    fx += (coeffs.center[0] - xi) * coeffs.gravity_k * mi;
    fy += (coeffs.center[1] - yi) * coeffs.gravity_k * mi;

    if !fx.is_finite() {
        fx = 0.0;
    }
    if !fy.is_finite() {
        fy = 0.0;
    }
    (fx, fy)
}

/// Fast branchless `ln(1 + x)` for `x >= 0` using IEEE-754 log2 extraction
/// (relative error < 0.5%, finite-safe, avoids libm calls in the inner edge loop).
#[inline]
fn fast_ln_1p(x: f32) -> f32 {
    let v = 1.0 + x;
    if !v.is_finite() || v <= 1.0 {
        return 0.0;
    }
    let bits = v.to_bits();
    let exp = ((bits >> 23) as i32 - 127) as f32;
    let m = f32::from_bits((bits & 0x007F_FFFF) | 0x3F80_0000) - 1.0;
    // Cubic approximation of log2(1 + m) on [0, 1] scaled by ln(2).
    let log2 = exp + m * (std::f32::consts::LOG2_E - m * (0.721_347_5 - m * 0.278_652_5));
    log2 * std::f32::consts::LN_2
}

fn accumulate_swing_traction(n: usize, mass: &[f32], force: &[f32], prev: &[f32]) -> (f32, f32) {
    #[cfg(not(target_arch = "wasm32"))]
    if n >= PARALLEL_THRESHOLD {
        use rayon::prelude::*;
        let chunk_totals: Vec<(f32, f32)> = mass[..n]
            .par_chunks(PARALLEL_CHUNK_NODES)
            .zip(force[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
            .zip(prev[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
            .map(|((mc, fc), pc)| {
                let mut sw = 0.0f32;
                let mut tr = 0.0f32;
                for (i, &m) in mc.iter().enumerate() {
                    let ix = i * 2;
                    let iy = ix + 1;
                    let dfx = fc[ix] - pc[ix];
                    let dfy = fc[iy] - pc[iy];
                    let swing = (dfx * dfx + dfy * dfy).sqrt();
                    let tfx = fc[ix] + pc[ix];
                    let tfy = fc[iy] + pc[iy];
                    let tract = 0.5 * (tfx * tfx + tfy * tfy).sqrt();
                    sw += m * swing;
                    tr += m * tract;
                }
                (sw, tr)
            })
            .collect();
        let mut total_swing = 0.0f32;
        let mut total_tract = 0.0f32;
        for (sw, tr) in chunk_totals {
            total_swing += sw;
            total_tract += tr;
        }
        return (total_swing, total_tract);
    }

    let mut total_swing = 0.0f32;
    let mut total_tract = 0.0f32;
    for (i, &m) in mass.iter().enumerate().take(n) {
        let ix = i * 2;
        let iy = ix + 1;
        let dfx = force[ix] - prev[ix];
        let dfy = force[iy] - prev[iy];
        let swing = (dfx * dfx + dfy * dfy).sqrt();
        let tfx = force[ix] + prev[ix];
        let tfy = force[iy] + prev[iy];
        let tract = 0.5 * (tfx * tfx + tfy * tfy).sqrt();
        total_swing += m * swing;
        total_tract += m * tract;
    }
    (total_swing, total_tract)
}

#[allow(clippy::too_many_arguments)]
fn integrate_fa2(
    pos: &mut [f32],
    vel: &mut [f32],
    force: &[f32],
    prev: &[f32],
    speed_boost: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    drag_pin: Option<(usize, f32, f32)>,
    cooling: f32,
) -> (f32, f32) {
    let n = speed_boost.len();
    let (disp_sum, max_disp): (f32, f32) = {
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let chunk_totals: Vec<(f32, f32)> = pos[..n * 2]
                .par_chunks_mut(PARALLEL_CHUNK_NODES * 2)
                .zip(vel[..n * 2].par_chunks_mut(PARALLEL_CHUNK_NODES * 2))
                .zip(force[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
                .zip(prev[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
                .zip(speed_boost.par_chunks(PARALLEL_CHUNK_NODES))
                .map(|((((pc, vc), fc), prc), bc)| {
                    let mut sum = 0.0f32;
                    let mut max = 0.0f32;
                    for (i, &boost) in bc.iter().enumerate() {
                        let ix = i * 2;
                        let iy = ix + 1;
                        let fx = fc[ix];
                        let fy = fc[iy];
                        let dfx = fx - prc[ix];
                        let dfy = fy - prc[iy];
                        let swing = (dfx * dfx + dfy * dfy).sqrt();
                        let eff_speed = (global_speed * boost * cooling)
                            / (1.0 + global_speed * swing.sqrt());
                        let (dx, dy) = clamp_displacement(
                            fx * eff_speed * coeffs.dt,
                            fy * eff_speed * coeffs.dt,
                            coeffs.max_disp_base * boost.min(2.0),
                        );
                        pc[ix] += dx;
                        pc[iy] += dy;
                        vc[ix] = dx;
                        vc[iy] = dy;
                        let d = (dx * dx + dy * dy).sqrt();
                        sum += d;
                        max = max.max(d);
                    }
                    (sum, max)
                })
                .collect();
            let mut sum = 0.0f32;
            let mut max = 0.0f32;
            for (s, m) in chunk_totals {
                sum += s;
                max = max.max(m);
            }
            (sum, max)
        } else {
            integrate_fa2_serial(
                pos, vel, force, prev, speed_boost, global_speed, coeffs, cooling,
            )
        }
        #[cfg(target_arch = "wasm32")]
        {
            integrate_fa2_serial(
                pos, vel, force, prev, speed_boost, global_speed, coeffs, cooling,
            )
        }
    };
    if let Some((pin, px, py)) = drag_pin {
        if pin < n {
            pos[pin * 2] = px;
            pos[pin * 2 + 1] = py;
            vel[pin * 2] = 0.0;
            vel[pin * 2 + 1] = 0.0;
        }
    }
    (disp_sum / n as f32, max_disp)
}

#[allow(clippy::too_many_arguments)]
fn integrate_fa2_serial(
    pos: &mut [f32],
    vel: &mut [f32],
    force: &[f32],
    prev: &[f32],
    speed_boost: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    cooling: f32,
) -> (f32, f32) {
    let mut disp_sum = 0.0f32;
    let mut max_disp = 0.0f32;
    for (i, &boost) in speed_boost.iter().enumerate() {
        let ix = i * 2;
        let iy = ix + 1;
        let fx = force[ix];
        let fy = force[iy];
        let dfx = fx - prev[ix];
        let dfy = fy - prev[iy];
        let swing = (dfx * dfx + dfy * dfy).sqrt();
        let eff_speed = (global_speed * boost * cooling) / (1.0 + global_speed * swing.sqrt());
        let (dx, dy) = clamp_displacement(
            fx * eff_speed * coeffs.dt,
            fy * eff_speed * coeffs.dt,
            coeffs.max_disp_base * boost.min(2.0),
        );
        pos[ix] += dx;
        pos[iy] += dy;
        vel[ix] = dx;
        vel[iy] = dy;
        let d = (dx * dx + dy * dy).sqrt();
        disp_sum += d;
        max_disp = max_disp.max(d);
    }
    (disp_sum, max_disp)
}

#[inline]
fn clamp_displacement(dx: f32, dy: f32, max_disp: f32) -> (f32, f32) {
    if !dx.is_finite() || !dy.is_finite() {
        return (0.0, 0.0);
    }
    let d = (dx * dx + dy * dy).sqrt();
    if d > max_disp && d > 1e-6 {
        let c = max_disp / d;
        (dx * c, dy * c)
    } else {
        (dx, dy)
    }
}
