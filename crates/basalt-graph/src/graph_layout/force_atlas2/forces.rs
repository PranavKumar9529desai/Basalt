//! ForceAtlas2 force kernels: CSR adjacency, Barnes-Hut repulsion, LinLog
//! attraction, and fused swing/traction bookkeeping.

use crate::graph_layout::params::GraphParams;
use crate::graph_layout::quadtree::QuadTree;

#[cfg(not(target_arch = "wasm32"))]
use crate::graph_layout::par_util::SendPtr;

use super::{
    JITTER_TOLERANCE, MAX_GLOBAL_SPEED, MAX_SPEED_RISE, MIN_GLOBAL_SPEED, PARALLEL_THRESHOLD,
};

#[cfg(not(target_arch = "wasm32"))]
const FORCE_CHUNK_NODES: usize = 64;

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

    pub(crate) fn buffer_bytes(&self) -> usize {
        (self.offsets.capacity() + self.neighbors.capacity()) * std::mem::size_of::<u32>()
    }

    /// Reorder rows and relabel neighbor indices by `new_slot = inverse[old_slot]`.
    /// `order[new_slot] = old_slot`. Neighbor lists are sorted in the new index
    /// space so CSR reads stay spatially local after the permutation.
    pub(crate) fn permute_morton(&mut self, order: &[u32], inverse: &[u32]) {
        let n = order.len();
        let mut new_offsets = vec![0u32; n + 1];
        for k in 0..n {
            let old = order[k] as usize;
            let deg = self.offsets[old + 1] - self.offsets[old];
            new_offsets[k + 1] = new_offsets[k] + deg;
        }
        let mut new_neighbors = vec![0u32; new_offsets[n] as usize];
        for k in 0..n {
            let old = order[k] as usize;
            let start = self.offsets[old] as usize;
            let end = self.offsets[old + 1] as usize;
            let out_start = new_offsets[k] as usize;
            for (j, &v) in self.neighbors[start..end].iter().enumerate() {
                new_neighbors[out_start + j] = inverse[v as usize];
            }
            new_neighbors[out_start..out_start + (end - start)].sort_unstable();
        }
        self.offsets = new_offsets;
        self.neighbors = new_neighbors;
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

pub(crate) fn sanitize_positions(px: &mut [f32], py: &mut [f32], center: [f32; 2]) {
    for i in 0..px.len() {
        if !px[i].is_finite() {
            px[i] = center[0];
        }
        if !py[i].is_finite() {
            py[i] = center[1];
        }
    }
}

pub(crate) fn rebuild_tree(tree: &mut QuadTree, px: &[f32], py: &[f32], mass: &[f32], theta: f32) {
    let n = mass.len();
    tree.begin_build(px, py);
    tree.insert_range(px, py, mass, 0, n);
    tree.finish_build(theta * theta, px, py, mass);
}

#[inline]
fn node_force(
    i: usize,
    tree: &QuadTree,
    csr: &CsrGraph,
    px: &[f32],
    py: &[f32],
    mass: &[f32],
    coeffs: Fa2Coeffs,
) -> (f32, f32) {
    let xi = px[i];
    let yi = py[i];
    let mi = mass[i];

    let (rx, ry) = tree.repulsion_at(i as u32, xi, yi, coeffs.repulsion_k);
    let mut fx = rx * mi;
    let mut fy = ry * mi;

    for &nbr in csr.adj(i) {
        let ni = nbr as usize;
        let dx = px[ni] - xi;
        let dy = py[ni] - yi;
        let d2 = dx * dx + dy * dy;
        if d2 > 1e-8 {
            let d = d2.sqrt();
            let s = coeffs.att_linear + coeffs.att_log * (d * coeffs.inv_spring_len).ln_1p() / d;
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

#[inline]
#[allow(clippy::too_many_arguments)]
fn force_and_swing(
    i: usize,
    tree: &QuadTree,
    csr: &CsrGraph,
    px: &[f32],
    py: &[f32],
    mass: &[f32],
    prev_fx: &[f32],
    prev_fy: &[f32],
    coeffs: Fa2Coeffs,
) -> (f32, f32, f32, f32) {
    let (fx, fy) = node_force(i, tree, csr, px, py, mass, coeffs);
    let pfx = prev_fx[i];
    let pfy = prev_fy[i];
    let dfx = fx - pfx;
    let dfy = fy - pfy;
    let tfx = fx + pfx;
    let tfy = fy + pfy;
    let swing = (dfx * dfx + dfy * dfy).sqrt();
    let tract = 0.5 * (tfx * tfx + tfy * tfy).sqrt();
    let mi = mass[i];
    (fx, fy, mi * swing, mi * tract)
}

/// Fused per-node force calculation + swing/traction accumulation:
/// Barnes-Hut repulsion (iterated in Morton order when available) + CSR
/// LinLog attraction + degree-scaled center gravity, accumulated with a
/// Rayon `.reduce()` so no per-step heap buffer is allocated.
#[allow(clippy::too_many_arguments)]
pub(crate) fn compute_forces_and_swing(
    tree: &QuadTree,
    csr: &CsrGraph,
    px: &[f32],
    py: &[f32],
    mass: &[f32],
    prev_fx: &[f32],
    prev_fy: &[f32],
    coeffs: Fa2Coeffs,
    out_fx: &mut [f32],
    out_fy: &mut [f32],
) -> (f32, f32) {
    let n = mass.len();
    assert!(
        out_fx.len() >= n && out_fy.len() >= n,
        "force output buffers must cover all {n} nodes"
    );
    #[cfg(not(target_arch = "wasm32"))]
    if n >= PARALLEL_THRESHOLD {
        use rayon::prelude::*;
        let fx_ptr = SendPtr(out_fx.as_mut_ptr());
        let fy_ptr = SendPtr(out_fy.as_mut_ptr());
        let order = tree.morton_order();
        if order.len() == n {
            return order
                .par_chunks(FORCE_CHUNK_NODES)
                .map(|chunk| {
                    let mut sw = 0.0f32;
                    let mut tr = 0.0f32;
                    for &bi in chunk {
                        let i = bi as usize;
                        let (fx, fy, s, t) =
                            force_and_swing(i, tree, csr, px, py, mass, prev_fx, prev_fy, coeffs);
                        unsafe {
                            fx_ptr.write(i, fx);
                            fy_ptr.write(i, fy);
                        }
                        sw += s;
                        tr += t;
                    }
                    (sw, tr)
                })
                .reduce(|| (0.0f32, 0.0f32), |a, b| (a.0 + b.0, a.1 + b.1));
        }
        let chunk_count = n.div_ceil(FORCE_CHUNK_NODES);
        return (0..chunk_count)
            .into_par_iter()
            .map(|c| {
                let start = c * FORCE_CHUNK_NODES;
                let end = (start + FORCE_CHUNK_NODES).min(n);
                let mut sw = 0.0f32;
                let mut tr = 0.0f32;
                for i in start..end {
                    let (fx, fy, s, t) =
                        force_and_swing(i, tree, csr, px, py, mass, prev_fx, prev_fy, coeffs);
                    unsafe {
                        fx_ptr.write(i, fx);
                        fy_ptr.write(i, fy);
                    }
                    sw += s;
                    tr += t;
                }
                (sw, tr)
            })
            .reduce(|| (0.0f32, 0.0f32), |a, b| (a.0 + b.0, a.1 + b.1));
    }
    let mut total_swing = 0.0f32;
    let mut total_tract = 0.0f32;
    for i in 0..n {
        let (fx, fy, s, t) = force_and_swing(i, tree, csr, px, py, mass, prev_fx, prev_fy, coeffs);
        out_fx[i] = fx;
        out_fy[i] = fy;
        total_swing += s;
        total_tract += t;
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
