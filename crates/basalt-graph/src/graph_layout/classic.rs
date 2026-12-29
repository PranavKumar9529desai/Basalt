//! Classic (Obsidian-parity) force simulation state.
//!
//! Owns Classic-only buffers (spring CSR, collision grid, edge bias, force
//! accumulation) in SoA form so Clustered sessions never allocate them.

use super::collision::CollisionGrid;
use super::layout_graph::LayoutGraph;
use super::multilevel::split_soa;
use super::params::GraphParams;
use super::quadtree::QuadTree;
use super::seed::Lcg;

#[cfg(not(target_arch = "wasm32"))]
use super::par_util::SendPtr;

/// Per-node velocity ceiling that never triggers on normal layouts.
const MAX_VELOCITY: f32 = 2_500.0;
/// Minimum body count before dispatching per-body passes on Rayon.
#[cfg(not(target_arch = "wasm32"))]
pub(super) const PARALLEL_THRESHOLD: usize = 256;
/// Body count above which native Barnes-Hut adapts `theta` to `max(theta, 1.2)`.
pub(super) const ADAPTIVE_THETA_THRESHOLD: usize = 5_000;
pub(super) const ADAPTIVE_THETA_MIN: f32 = 1.2;
/// Body count above which native link springs use vertex-parallel CSR pull.
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_LINKS_THRESHOLD: usize = 5_000;
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_CHUNK_NODES: usize = 256;

/// Compact directed half-edge for vertex-parallel CSR pull springs (8 bytes).
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy)]
struct SpringHalfEdge {
    nbr: u32,
    bias: f32,
}

pub(super) struct ClassicState {
    pub(super) px: Vec<f32>,
    pub(super) py: Vec<f32>,
    pub(super) vx: Vec<f32>,
    pub(super) vy: Vec<f32>,
    pub(super) fx: Vec<f32>,
    pub(super) fy: Vec<f32>,
    pub(super) mass: Vec<f32>,
    edge_bias: Vec<(f32, f32)>,
    #[cfg(not(target_arch = "wasm32"))]
    spring_offsets: Vec<u32>,
    #[cfg(not(target_arch = "wasm32"))]
    spring_half_edges: Vec<SpringHalfEdge>,
    #[cfg(not(target_arch = "wasm32"))]
    pred_x: Vec<f32>,
    #[cfg(not(target_arch = "wasm32"))]
    pred_y: Vec<f32>,
    collision: CollisionGrid,
}

impl ClassicState {
    pub(super) fn new(
        layout: &LayoutGraph,
        params: &GraphParams,
        seed_positions: Option<&[f32]>,
    ) -> Self {
        let n = layout.node_count;
        let (mut px, mut py) = match seed_positions.filter(|s| s.len() == n * 2) {
            Some(flat) => split_soa(flat, n),
            None => {
                let flat = seed_positions_obsidian(layout, params.center);
                split_soa(&flat, n)
            }
        };
        sanitize_positions_soa(&mut px, &mut py, params.center);
        let edge_bias = build_edge_springs(layout);
        #[cfg(not(target_arch = "wasm32"))]
        let (spring_offsets, spring_half_edges) = if n >= PARALLEL_LINKS_THRESHOLD {
            build_spring_csr(n, &layout.edges, &edge_bias)
        } else {
            (Vec::new(), Vec::new())
        };
        #[cfg(not(target_arch = "wasm32"))]
        let (pred_x, pred_y) = if n >= PARALLEL_LINKS_THRESHOLD {
            (Vec::with_capacity(n), Vec::with_capacity(n))
        } else {
            (Vec::new(), Vec::new())
        };
        Self {
            px,
            py,
            vx: vec![0.0f32; n],
            vy: vec![0.0f32; n],
            fx: vec![0.0f32; n],
            fy: vec![0.0f32; n],
            mass: vec![1.0f32; n],
            edge_bias,
            #[cfg(not(target_arch = "wasm32"))]
            spring_offsets,
            #[cfg(not(target_arch = "wasm32"))]
            spring_half_edges,
            #[cfg(not(target_arch = "wasm32"))]
            pred_x,
            #[cfg(not(target_arch = "wasm32"))]
            pred_y,
            collision: CollisionGrid::with_capacity(n),
        }
    }

    pub(super) fn buffer_bytes(&self) -> usize {
        let floats = self.px.capacity()
            + self.py.capacity()
            + self.vx.capacity()
            + self.vy.capacity()
            + self.fx.capacity()
            + self.fy.capacity()
            + self.mass.capacity();
        let mut bytes = floats * std::mem::size_of::<f32>();
        bytes += self.edge_bias.capacity() * std::mem::size_of::<(f32, f32)>();
        #[cfg(not(target_arch = "wasm32"))]
        {
            bytes += self.spring_offsets.capacity() * std::mem::size_of::<u32>();
            bytes += self.spring_half_edges.capacity() * std::mem::size_of::<SpringHalfEdge>();
            bytes += (self.pred_x.capacity() + self.pred_y.capacity()) * std::mem::size_of::<f32>();
        }
        bytes += self.collision.buffer_bytes();
        bytes
    }

    pub(super) fn set_positions_from_flat(&mut self, positions: &[f32]) {
        let count = positions.len().min(self.px.len() * 2);
        for (flat_idx, &src) in positions.iter().take(count).enumerate() {
            if !src.is_finite() {
                continue;
            }
            let node = flat_idx / 2;
            if flat_idx % 2 == 0 {
                self.px[node] = src;
            } else {
                self.py[node] = src;
            }
        }
        self.vx.fill(0.0);
        self.vy.fill(0.0);
    }

    pub(super) fn write_positions_flat(&self, out: &mut [f32]) {
        let n = self.px.len();
        for i in 0..n {
            out[i * 2] = self.px[i];
            out[i * 2 + 1] = self.py[i];
        }
    }

    pub(super) fn set_position(&mut self, i: usize, x: f32, y: f32) {
        self.px[i] = x;
        self.py[i] = y;
        self.vx[i] = 0.0;
        self.vy[i] = 0.0;
    }

    #[cfg(test)]
    pub(super) fn velocity(&self, i: usize) -> (f32, f32) {
        (self.vx[i], self.vy[i])
    }

    pub(super) fn sanitize_finite(&mut self, center: [f32; 2]) {
        sanitize_positions_soa(&mut self.px, &mut self.py, center);
        for i in 0..self.vx.len() {
            if !self.vx[i].is_finite() {
                self.vx[i] = 0.0;
            }
            if !self.vy[i].is_finite() {
                self.vy[i] = 0.0;
            }
        }
    }

    /// Repulsion for bodies `start..end`, written into the SoA force buffer.
    pub(super) fn compute_repulsion_range(
        &mut self,
        start: usize,
        end: usize,
        tree: &QuadTree,
        repulsion: f32,
    ) {
        #[cfg(not(target_arch = "wasm32"))]
        if end.saturating_sub(start) >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let px = &self.px;
            let py = &self.py;
            self.fx[start..end]
                .par_iter_mut()
                .zip(self.fy[start..end].par_iter_mut())
                .enumerate()
                .for_each(|(offset, (fx, fy))| {
                    let i = start + offset;
                    let (rx, ry) = tree.repulsion_at(i as u32, px[i], py[i], repulsion);
                    *fx = rx;
                    *fy = ry;
                });
            return;
        }
        for i in start..end {
            let (fx, fy) = tree.repulsion_at(i as u32, self.px[i], self.py[i], repulsion);
            self.fx[i] = fx;
            self.fy[i] = fy;
        }
    }

    /// Fused full-step repulsion: compute in Morton traversal order and add the
    /// alpha-scaled impulse directly into velocities without a force pass.
    fn compute_repulsion_and_apply(&mut self, tree: &QuadTree, repulsion: f32, dt_alpha: f32) {
        let n = self.px.len();
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let order = tree.morton_order();
            let px = &self.px;
            let py = &self.py;
            let vx_ptr = SendPtr(self.vx.as_mut_ptr());
            let vy_ptr = SendPtr(self.vy.as_mut_ptr());
            if order.len() == n {
                order.par_chunks(64).for_each(|chunk| {
                    for &bi in chunk {
                        let i = bi as usize;
                        let (fx, fy) = tree.repulsion_at(bi, px[i], py[i], repulsion);
                        unsafe {
                            let vx = vx_ptr.read(i);
                            let vy = vy_ptr.read(i);
                            vx_ptr.write(i, vx + fx * dt_alpha);
                            vy_ptr.write(i, vy + fy * dt_alpha);
                        }
                    }
                });
                return;
            }
            let chunks = n.div_ceil(64);
            (0..chunks).into_par_iter().for_each(|c| {
                let start = c * 64;
                let end = (start + 64).min(n);
                for i in start..end {
                    let (fx, fy) = tree.repulsion_at(i as u32, px[i], py[i], repulsion);
                    unsafe {
                        let vx = vx_ptr.read(i);
                        let vy = vy_ptr.read(i);
                        vx_ptr.write(i, vx + fx * dt_alpha);
                        vy_ptr.write(i, vy + fy * dt_alpha);
                    }
                }
            });
            return;
        }
        for i in 0..n {
            let (fx, fy) = tree.repulsion_at(i as u32, self.px[i], self.py[i], repulsion);
            self.vx[i] += fx * dt_alpha;
            self.vy[i] += fy * dt_alpha;
        }
    }

    pub(super) fn apply_collision(&mut self, bounds: Option<(f32, f32, f32, f32)>) {
        self.collision
            .apply_with_bounds(&self.px, &self.py, &mut self.vx, &mut self.vy, bounds);
    }

    /// Apply alpha-scaled repulsion from the SoA force buffer (tick-split path).
    pub(super) fn apply_repulsion(&mut self, dt_alpha: f32) {
        let n = self.vx.len();
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let fx = &self.fx;
            let fy = &self.fy;
            let vx_ptr = SendPtr(self.vx.as_mut_ptr());
            let vy_ptr = SendPtr(self.vy.as_mut_ptr());
            let chunks = n.div_ceil(PARALLEL_CHUNK_NODES);
            (0..chunks).into_par_iter().for_each(|c| {
                let start = c * PARALLEL_CHUNK_NODES;
                let end = (start + PARALLEL_CHUNK_NODES).min(n);
                for i in start..end {
                    unsafe {
                        let vx = vx_ptr.read(i);
                        let vy = vy_ptr.read(i);
                        vx_ptr.write(i, vx + fx[i] * dt_alpha);
                        vy_ptr.write(i, vy + fy[i] * dt_alpha);
                    }
                }
            });
            return;
        }
        for i in 0..n {
            self.vx[i] += self.fx[i] * dt_alpha;
            self.vy[i] += self.fy[i] * dt_alpha;
        }
    }

    /// Sequential edge springs matching Obsidian `sim.wasm`, or the parallel
    /// CSR pull path for large native graphs.
    pub(super) fn apply_links_range(
        &mut self,
        start: usize,
        end: usize,
        edges: &[(u32, u32)],
        params: &GraphParams,
        alpha: f32,
    ) {
        let spring_length = params.spring_length;
        let spring_strength = params.spring_strength;
        #[cfg(not(target_arch = "wasm32"))]
        if start == 0
            && end == edges.len()
            && self.px.len() >= PARALLEL_LINKS_THRESHOLD
            && !self.spring_offsets.is_empty()
        {
            use rayon::prelude::*;
            let n = self.px.len();
            self.pred_x.resize(n, 0.0);
            self.pred_y.resize(n, 0.0);
            let px = &self.px;
            let py = &self.py;
            let vx = &self.vx;
            let vy = &self.vy;
            self.pred_x
                .par_iter_mut()
                .zip(self.pred_y.par_iter_mut())
                .enumerate()
                .for_each(|(i, (pred_x, pred_y))| {
                    *pred_x = px[i] + vx[i];
                    *pred_y = py[i] + vy[i];
                });

            let pred_x = &self.pred_x;
            let pred_y = &self.pred_y;
            let offsets = &self.spring_offsets;
            let half_edges = &self.spring_half_edges;
            let k = spring_strength * alpha;
            let vx_ptr = SendPtr(self.vx.as_mut_ptr());
            let vy_ptr = SendPtr(self.vy.as_mut_ptr());
            let chunks = n.div_ceil(PARALLEL_CHUNK_NODES);
            (0..chunks).into_par_iter().for_each(|c| {
                let u_start = c * PARALLEL_CHUNK_NODES;
                let u_end = (u_start + PARALLEL_CHUNK_NODES).min(n);
                for u in u_start..u_end {
                    let s = offsets[u] as usize;
                    let e = offsets[u + 1] as usize;
                    if s == e {
                        continue;
                    }
                    let ux = pred_x[u];
                    let uy = pred_y[u];
                    let mut dvx = 0.0f32;
                    let mut dvy = 0.0f32;
                    for he in &half_edges[s..e] {
                        let ni = he.nbr as usize;
                        let dx = pred_x[ni] - ux;
                        let dy = pred_y[ni] - uy;
                        let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
                        let stretch = (dist - spring_length) / dist * k * he.bias;
                        dvx += dx * stretch;
                        dvy += dy * stretch;
                    }
                    unsafe {
                        let vx = vx_ptr.read(u);
                        let vy = vy_ptr.read(u);
                        vx_ptr.write(u, vx + dvx);
                        vy_ptr.write(u, vy + dvy);
                    }
                }
            });
            return;
        }
        for idx in start..end {
            let (u, v) = edges[idx];
            let ui = u as usize;
            let vi = v as usize;
            let dx = (self.px[vi] + self.vx[vi]) - (self.px[ui] + self.vx[ui]);
            let dy = (self.py[vi] + self.vy[vi]) - (self.py[ui] + self.vy[ui]);
            let dist = (dx * dx + dy * dy).sqrt().max(1e-4);
            let stretch = (dist - spring_length) / dist * spring_strength * alpha;
            let fx = dx * stretch;
            let fy = dy * stretch;
            let (bias_u, bias_v) = self.edge_bias[idx];
            self.vx[ui] += fx * bias_u;
            self.vy[ui] += fy * bias_u;
            self.vx[vi] -= fx * bias_v;
            self.vy[vi] -= fy * bias_v;
        }
    }

    /// Fused centre gravity + damping + integration over SoA state.
    pub(super) fn center_and_integrate(&mut self, params: &GraphParams, alpha: f32) {
        let n = self.px.len();
        let g = if params.gravity > 0.0 {
            params.gravity * alpha
        } else {
            0.0
        };
        let cx = params.center[0];
        let cy = params.center[1];
        let dt = params.dt;
        let retain = 1.0 - params.velocity_decay;
        let max_v2 = MAX_VELOCITY * MAX_VELOCITY;
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            self.px
                .par_chunks_mut(PARALLEL_CHUNK_NODES)
                .zip(self.py.par_chunks_mut(PARALLEL_CHUNK_NODES))
                .zip(self.vx.par_chunks_mut(PARALLEL_CHUNK_NODES))
                .zip(self.vy.par_chunks_mut(PARALLEL_CHUNK_NODES))
                .for_each(|(((px, py), vx), vy)| {
                    for i in 0..px.len() {
                        if g > 0.0 {
                            vx[i] += (cx - px[i]) * g;
                            vy[i] += (cy - py[i]) * g;
                        }
                        vx[i] *= retain;
                        vy[i] *= retain;
                        let speed2 = vx[i] * vx[i] + vy[i] * vy[i];
                        if speed2 > max_v2 {
                            let scale = MAX_VELOCITY / speed2.sqrt();
                            vx[i] *= scale;
                            vy[i] *= scale;
                        }
                        px[i] += vx[i] * dt;
                        py[i] += vy[i] * dt;
                    }
                });
        } else {
            for i in 0..n {
                if g > 0.0 {
                    self.vx[i] += (cx - self.px[i]) * g;
                    self.vy[i] += (cy - self.py[i]) * g;
                }
                self.vx[i] *= retain;
                self.vy[i] *= retain;
                let speed2 = self.vx[i] * self.vx[i] + self.vy[i] * self.vy[i];
                if speed2 > max_v2 {
                    let scale = MAX_VELOCITY / speed2.sqrt();
                    self.vx[i] *= scale;
                    self.vy[i] *= scale;
                }
                self.px[i] += self.vx[i] * dt;
                self.py[i] += self.vy[i] * dt;
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            for i in 0..n {
                if g > 0.0 {
                    self.vx[i] += (cx - self.px[i]) * g;
                    self.vy[i] += (cy - self.py[i]) * g;
                }
                self.vx[i] *= retain;
                self.vy[i] *= retain;
                let speed2 = self.vx[i] * self.vx[i] + self.vy[i] * self.vy[i];
                if speed2 > max_v2 {
                    let scale = MAX_VELOCITY / speed2.sqrt();
                    self.vx[i] *= scale;
                    self.vy[i] *= scale;
                }
                self.px[i] += self.vx[i] * dt;
                self.py[i] += self.vy[i] * dt;
            }
        }
    }

    pub(super) fn enforce_drag_pin(&mut self, drag_pin: Option<(usize, f32, f32)>) {
        if let Some((i, x, y)) = drag_pin {
            if i < self.px.len() {
                self.px[i] = x;
                self.py[i] = y;
                self.vx[i] = 0.0;
                self.vy[i] = 0.0;
            }
        }
    }

    pub(super) fn step_full(
        &mut self,
        tree: &mut QuadTree,
        theta: f32,
        edges: &[(u32, u32)],
        params: &GraphParams,
        alpha: f32,
        drag_pin: Option<(usize, f32, f32)>,
    ) {
        let n = self.px.len();
        self.sanitize_finite(params.center);
        tree.begin_build(&self.px, &self.py);
        tree.insert_range(&self.px, &self.py, &self.mass, 0, n);
        tree.finish_build(theta * theta, &self.px, &self.py, &self.mass);
        let dt_alpha = params.dt * alpha;
        self.compute_repulsion_and_apply(tree, params.repulsion, dt_alpha);
        self.collision.apply_with_bounds(
            &self.px,
            &self.py,
            &mut self.vx,
            &mut self.vy,
            tree.bounds(),
        );
        self.apply_links_range(0, edges.len(), edges, params, alpha);
        self.center_and_integrate(params, alpha);
        self.enforce_drag_pin(drag_pin);
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(super) fn step_timed(
        &mut self,
        tree: &mut QuadTree,
        theta: f32,
        edges: &[(u32, u32)],
        params: &GraphParams,
        alpha: f32,
        drag_pin: Option<(usize, f32, f32)>,
    ) -> (f32, f32, f32, f32, f32) {
        use std::time::Instant;
        let n = self.px.len();
        let t0 = Instant::now();
        self.sanitize_finite(params.center);
        tree.begin_build(&self.px, &self.py);
        tree.insert_range(&self.px, &self.py, &self.mass, 0, n);
        tree.finish_build(theta * theta, &self.px, &self.py, &self.mass);
        let tree_ms = t0.elapsed().as_secs_f64() as f32 * 1000.0;

        let t1 = Instant::now();
        let dt_alpha = params.dt * alpha;
        self.compute_repulsion_and_apply(tree, params.repulsion, dt_alpha);
        let repel_ms = t1.elapsed().as_secs_f64() as f32 * 1000.0;

        let t2 = Instant::now();
        self.collision.apply_with_bounds(
            &self.px,
            &self.py,
            &mut self.vx,
            &mut self.vy,
            tree.bounds(),
        );
        let collide_ms = t2.elapsed().as_secs_f64() as f32 * 1000.0;

        let t3 = Instant::now();
        self.apply_links_range(0, edges.len(), edges, params, alpha);
        let links_ms = t3.elapsed().as_secs_f64() as f32 * 1000.0;

        let t4 = Instant::now();
        self.center_and_integrate(params, alpha);
        self.enforce_drag_pin(drag_pin);
        let integ_ms = t4.elapsed().as_secs_f64() as f32 * 1000.0;
        (tree_ms, repel_ms, collide_ms, links_ms, integ_ms)
    }
}

#[inline]
pub(super) fn sanitize_positions_soa(px: &mut [f32], py: &mut [f32], center: [f32; 2]) {
    for i in 0..px.len() {
        if !px[i].is_finite() {
            px[i] = center[0];
        }
        if !py[i].is_finite() {
            py[i] = center[1];
        }
    }
}

/// Obsidian's graph-view seed, matching `entry.js` `setData`.
fn seed_positions_obsidian(layout: &LayoutGraph, center: [f32; 2]) -> Vec<f32> {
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
    let mut half_edges = vec![SpringHalfEdge { nbr: 0, bias: 0.0 }; total];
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
