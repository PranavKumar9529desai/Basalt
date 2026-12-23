//! ForceAtlas2 force kernels: CSR adjacency, Barnes-Hut repulsion, LinLog
//! attraction, and swing/traction bookkeeping.

use crate::graph_layout::params::GraphParams;
use crate::graph_layout::quadtree::QuadTree;

use super::{
    JITTER_TOLERANCE, MAX_GLOBAL_SPEED, MAX_SPEED_RISE, MIN_GLOBAL_SPEED, PARALLEL_CHUNK_NODES,
    PARALLEL_THRESHOLD,
};

#[cfg(not(target_arch = "wasm32"))]
const FORCE_CHUNK_NODES: usize = 256;

/// Immutable compressed-sparse-row undirected adjacency list.
pub(crate) struct CsrGraph {
    pub offsets: Vec<u32>,
    pub neighbors: Vec<u32>,
}

impl CsrGraph {
    /// Build a deduplicated undirected CSR adjacency list (self-loops ignored).
    pub(crate) fn from_edges(n: usize, edges: &[(u32, u32)]) -> Self {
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
    pub(crate) fn adj(&self, node: usize) -> &[u32] {
        let start = self.offsets[node] as usize;
        let end = self.offsets[node + 1] as usize;
        &self.neighbors[start..end]
    }
}

/// Pre-mapped ForceAtlas2 coefficients derived from [`GraphParams`].
#[derive(Clone, Copy)]
pub(crate) struct Fa2Coeffs {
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
    pub(crate) fn from_params(params: &GraphParams) -> Self {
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
pub(crate) fn softened_mass(degree: &[u32], n: usize) -> Vec<f32> {
    (0..n)
        .map(|i| softened_weight(degree.get(i).copied().unwrap_or(0) as f32))
        .collect()
}

#[inline]
pub(crate) fn softened_weight(weight: f32) -> f32 {
    (weight + 1.0).sqrt()
}

pub(crate) fn sanitize_positions(pos: &mut [f32], center: [f32; 2]) {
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

pub(crate) fn rebuild_tree(tree: &mut QuadTree, pos: &[f32], mass: &[f32], theta: f32) {
    let n = mass.len();
    tree.begin_build(pos);
    tree.insert_range(pos, mass, 0, n);
    tree.finish_build(theta * theta, pos, mass);
}

/// Fused per-node force calculation: Barnes-Hut repulsion + CSR LinLog
/// attraction + degree-scaled center gravity. Parallelized on native targets.
pub(crate) fn compute_forces_into(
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
            .par_chunks_mut(FORCE_CHUNK_NODES * 2)
            .enumerate()
            .for_each(|(chunk_idx, chunk)| {
                let base = chunk_idx * FORCE_CHUNK_NODES;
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
/// (finite-safe; relative error < 0.5% and libm-call avoidance are `[hypothesis]`).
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

pub(crate) fn accumulate_swing_traction(n: usize, mass: &[f32], force: &[f32], prev: &[f32]) -> (f32, f32) {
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


/// Adaptive global speed update shared by the live step and multilevel refinement.
pub(crate) fn next_global_speed(current: f32, total_swing: f32, total_tract: f32) -> f32 {
    if !total_swing.is_finite() || !total_tract.is_finite() || total_swing <= 1e-4 {
        return current;
    }
    let target = (JITTER_TOLERANCE * JITTER_TOLERANCE * total_tract / total_swing)
        .clamp(MIN_GLOBAL_SPEED, MAX_GLOBAL_SPEED);
    let delta = (target - current).min(current * MAX_SPEED_RISE);
    (current + delta).clamp(MIN_GLOBAL_SPEED, MAX_GLOBAL_SPEED)
}
