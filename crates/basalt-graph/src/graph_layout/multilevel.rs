//! Deterministic coarse-to-fine multilevel layout initialization (ADR-0148).
//!
//! 1. Separates zero-degree orphans so they never distort cluster geometry.
//! 2. Coarsens the connected subgraph via deterministic heavy-edge matching
//!    (each node pairs with at most one unmatched neighbor per level, so
//!    mega-hub tags cannot collapse the entire graph in a single pass).
//! 3. Lays out the coarsest graph (`<= 80` nodes) from a sunflower seed.
//! 4. Projects coarse coordinates downward with tiny deterministic jitter and
//!    runs budgeted parallel ForceAtlas2 refinement at each level.
//! 5. Places orphans neatly in a deterministic outer halo around the core's
//!    p95 radius.

use super::force_atlas2::{compute_forces_into, rebuild_tree, CsrGraph, Fa2Coeffs, FA2_THETA};
use super::layout_graph::LayoutGraph;
use super::params::GraphParams;
use super::quadtree::QuadTree;

const COARSE_STOP_NODES: usize = 80;
const COARSE_STOP_RATIO: f32 = 0.80;
const MAX_LEVELS: usize = 12;
const GOLDEN_ANGLE: f32 = 2.399_963_2;

struct CoarseGraph {
    node_count: usize,
    parent: Vec<u32>,
    edges: Vec<(u32, u32)>,
    weights: Vec<f32>,
}

struct Level {
    n: usize,
    parent: Vec<u32>,
    csr: CsrGraph,
    mass: Vec<f32>,
}

/// Deterministic LCG matching the repository's existing seed convention.
struct Lcg(u32);

impl Lcg {
    fn next_unit(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 >> 8) as f32 / 16_777_216.0
    }

    fn next_signed(&mut self) -> f32 {
        self.next_unit() * 2.0 - 1.0
    }
}

/// Compute deterministic multilevel initial positions for `layout`.
pub fn compute_multilevel_positions(layout: &LayoutGraph, params: &GraphParams) -> Vec<f32> {
    let n = layout.node_count;
    let mut out = vec![0.0f32; n * 2];
    if n == 0 {
        return out;
    }

    let (conn_ids, orphans) = split_connected_and_orphans(n, &layout.degree);
    if conn_ids.is_empty() {
        place_sunflower(&mut out, &orphans, params.center, 70.0);
        return out;
    }

    let conn_pos = layout_connected_multilevel(layout, &conn_ids, params);
    for (ci, &orig) in conn_ids.iter().enumerate() {
        out[orig * 2] = conn_pos[ci * 2];
        out[orig * 2 + 1] = conn_pos[ci * 2 + 1];
    }

    if !orphans.is_empty() {
        let p95_r = core_p95_radius(&conn_pos, params.center);
        place_orphan_halo(&mut out, &orphans, params.center, p95_r);
    }
    out
}

fn split_connected_and_orphans(n: usize, degree: &[u32]) -> (Vec<usize>, Vec<usize>) {
    let mut conn = Vec::with_capacity(n);
    let mut orphans = Vec::new();
    for i in 0..n {
        if degree.get(i).copied().unwrap_or(0) > 0 {
            conn.push(i);
        } else {
            orphans.push(i);
        }
    }
    (conn, orphans)
}

fn layout_connected_multilevel(
    layout: &LayoutGraph,
    conn_ids: &[usize],
    params: &GraphParams,
) -> Vec<f32> {
    let conn_n = conn_ids.len();
    let mut remap = vec![u32::MAX; layout.node_count];
    for (ci, &orig) in conn_ids.iter().enumerate() {
        remap[orig] = ci as u32;
    }
    let mut edges = collect_undirected_edges(&layout.edges, &remap);
    let mut weights = vec![1.0f32; conn_n];
    let mut levels = Vec::with_capacity(MAX_LEVELS);

    let mut cur_n = conn_n;
    for _ in 0..MAX_LEVELS {
        let csr = CsrGraph::from_edges(cur_n, &edges);
        if cur_n <= COARSE_STOP_NODES {
            levels.push(Level {
                n: cur_n,
                parent: Vec::new(),
                csr,
                mass: weights.iter().map(|w| (w + 1.0).sqrt()).collect(),
            });
            break;
        }
        let coarse = coarsen_heavy_edge(cur_n, &csr, &weights);
        let ratio = coarse.node_count as f32 / cur_n as f32;
        levels.push(Level {
            n: cur_n,
            parent: coarse.parent,
            csr,
            mass: weights.iter().map(|w| (w + 1.0).sqrt()).collect(),
        });
        if ratio > COARSE_STOP_RATIO || coarse.node_count <= COARSE_STOP_NODES {
            let coarse_csr = CsrGraph::from_edges(coarse.node_count, &coarse.edges);
            levels.push(Level {
                n: coarse.node_count,
                parent: Vec::new(),
                csr: coarse_csr,
                mass: coarse.weights.iter().map(|w| (w + 1.0).sqrt()).collect(),
            });
            break;
        }
        cur_n = coarse.node_count;
        edges = coarse.edges;
        weights = coarse.weights;
    }

    uncoarsen_and_refine(&levels, params)
}

fn collect_undirected_edges(edges: &[(u32, u32)], remap: &[u32]) -> Vec<(u32, u32)> {
    let mut out = Vec::with_capacity(edges.len());
    for &(u, v) in edges {
        let ru = remap[u as usize];
        let rv = remap[v as usize];
        if ru != u32::MAX && rv != u32::MAX && ru != rv {
            out.push(if ru < rv { (ru, rv) } else { (rv, ru) });
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

/// Deterministic heavy-edge matching: nodes ordered by ascending degree pair
/// with at most one unmatched neighbor, keeping supernode growth bounded.
fn coarsen_heavy_edge(n: usize, csr: &CsrGraph, weights: &[f32]) -> CoarseGraph {
    let mut order: Vec<u32> = (0..n as u32).collect();
    order.sort_unstable_by_key(|&i| (csr.adj(i as usize).len(), i));

    let mut matched = vec![false; n];
    let mut parent = vec![u32::MAX; n];
    let mut coarse_weights = Vec::with_capacity(n / 2 + 1);

    for &u in &order {
        let ui = u as usize;
        if matched[ui] {
            continue;
        }
        matched[ui] = true;
        let best = best_unmatched_neighbor(ui, csr, &matched, weights);
        let cid = coarse_weights.len() as u32;
        parent[ui] = cid;
        let mut w = weights[ui];
        if let Some(v) = best {
            let vi = v as usize;
            matched[vi] = true;
            parent[vi] = cid;
            w += weights[vi];
        }
        coarse_weights.push(w);
    }

    let coarse_edges = build_coarse_edges(n, csr, &parent);
    CoarseGraph {
        node_count: coarse_weights.len(),
        parent,
        edges: coarse_edges,
        weights: coarse_weights,
    }
}

#[inline]
fn best_unmatched_neighbor(
    u: usize,
    csr: &CsrGraph,
    matched: &[bool],
    weights: &[f32],
) -> Option<u32> {
    let mut best: Option<(f32, u32)> = None;
    for &v in csr.adj(u) {
        let vi = v as usize;
        if matched[vi] {
            continue;
        }
        let score = weights[vi];
        match best {
            None => best = Some((score, v)),
            Some((bs, bv)) if score < bs || (score == bs && v < bv) => best = Some((score, v)),
            _ => {}
        }
    }
    best.map(|(_, v)| v)
}

fn build_coarse_edges(n: usize, csr: &CsrGraph, parent: &[u32]) -> Vec<(u32, u32)> {
    let mut out = Vec::with_capacity(csr.neighbors.len() / 2);
    for u in 0..n {
        let cu = parent[u];
        for &v in csr.adj(u) {
            let cv = parent[v as usize];
            if cu < cv {
                out.push((cu, cv));
            }
        }
    }
    out.sort_unstable();
    out.dedup();
    out
}

fn uncoarsen_and_refine(levels: &[Level], params: &GraphParams) -> Vec<f32> {
    let Some(coarsest) = levels.last() else {
        return Vec::new();
    };
    let mut rng = Lcg(0x9E37_79B9);
    let mut pos = vec![0.0f32; coarsest.n * 2];
    let ids: Vec<usize> = (0..coarsest.n).collect();
    place_sunflower(&mut pos, &ids, params.center, params.spring_length * 0.45);

    let max_n = levels[0].n;
    let mut tree = QuadTree::with_capacity(max_n);
    let mut force = Vec::with_capacity(max_n * 2);

    refine_level(coarsest, &mut pos, &mut tree, &mut force, params, 64);

    for li in (0..levels.len().saturating_sub(1)).rev() {
        let level = &levels[li];
        let jitter = (params.spring_length * 0.12).max(12.0);
        let mut fine_pos = vec![0.0f32; level.n * 2];
        for i in 0..level.n {
            let p = level.parent[i] as usize;
            fine_pos[i * 2] = pos[p * 2] + rng.next_signed() * jitter;
            fine_pos[i * 2 + 1] = pos[p * 2 + 1] + rng.next_signed() * jitter;
        }
        let steps = refinement_steps_for(level.n);
        refine_level(level, &mut fine_pos, &mut tree, &mut force, params, steps);
        pos = fine_pos;
    }

    pos
}

fn refinement_steps_for(n: usize) -> usize {
    if n <= 500 {
        16
    } else if n <= 2_500 {
        10
    } else if n <= 8_000 {
        6
    } else {
        4
    }
}

fn refine_level(
    level: &Level,
    pos: &mut [f32],
    tree: &mut QuadTree,
    force: &mut Vec<f32>,
    params: &GraphParams,
    steps: usize,
) {
    let n = level.n;
    if n < 2 || steps == 0 {
        return;
    }
    force.resize(n * 2, 0.0);
    let coeffs = Fa2Coeffs::from_params(params);
    let mut prev = vec![0.0f32; n * 2];
    let mut global_speed = 1.0f32;

    for _ in 0..steps {
        rebuild_tree(tree, pos, &level.mass, FA2_THETA);
        compute_forces_into(tree, &level.csr, pos, &level.mass, coeffs, force);

        let mut total_swing = 0.0f32;
        let mut total_tract = 0.0f32;
        for (i, &m) in level.mass.iter().enumerate().take(n) {
            let ix = i * 2;
            let dfx = force[ix] - prev[ix];
            let dfy = force[ix + 1] - prev[ix + 1];
            let tfx = force[ix] + prev[ix];
            let tfy = force[ix + 1] + prev[ix + 1];
            total_swing += m * (dfx * dfx + dfy * dfy).sqrt();
            total_tract += m * 0.5 * (tfx * tfx + tfy * tfy).sqrt();
        }
        if total_swing > 1e-4 && total_tract.is_finite() {
            let target = (total_tract / total_swing).clamp(0.05, 6.0);
            global_speed =
                (global_speed + (target - global_speed).min(global_speed * 0.5)).clamp(0.05, 4.0);
        }

        for i in 0..n {
            let ix = i * 2;
            let dfx = force[ix] - prev[ix];
            let dfy = force[ix + 1] - prev[ix + 1];
            let swing = (dfx * dfx + dfy * dfy).sqrt();
            let s = global_speed / (1.0 + global_speed * swing.sqrt());
            let mut dx = force[ix] * s * coeffs.dt;
            let mut dy = force[ix + 1] * s * coeffs.dt;
            let d = (dx * dx + dy * dy).sqrt();
            if d > coeffs.max_disp_base && d > 1e-6 {
                let c = coeffs.max_disp_base / d;
                dx *= c;
                dy *= c;
            }
            if dx.is_finite() && dy.is_finite() {
                pos[ix] += dx;
                pos[ix + 1] += dy;
            }
            prev[ix] = force[ix];
            prev[ix + 1] = force[ix + 1];
        }
    }
}

fn core_p95_radius(pos: &[f32], center: [f32; 2]) -> f32 {
    let n = pos.len() / 2;
    if n == 0 {
        return 100.0;
    }
    let mut radii: Vec<f32> = (0..n)
        .map(|i| {
            let dx = pos[i * 2] - center[0];
            let dy = pos[i * 2 + 1] - center[1];
            (dx * dx + dy * dy).sqrt()
        })
        .collect();
    radii.sort_unstable_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((radii.len() as f32 - 1.0) * 0.95).round() as usize;
    radii[idx.min(radii.len() - 1)].max(120.0)
}

fn place_sunflower(out: &mut [f32], ids: &[usize], center: [f32; 2], scale: f32) {
    for (k, &id) in ids.iter().enumerate() {
        let r = scale * (k as f32 + 0.5).sqrt();
        let angle = k as f32 * GOLDEN_ANGLE;
        out[id * 2] = center[0] + r * angle.cos();
        out[id * 2 + 1] = center[1] + r * angle.sin();
    }
}

fn place_orphan_halo(out: &mut [f32], orphans: &[usize], center: [f32; 2], p95_r: f32) {
    let inner = p95_r * 1.15;
    let ring_step = 48.0_f32;
    let count = orphans.len();
    for (k, &id) in orphans.iter().enumerate() {
        let t = k as f32 / count.max(1) as f32;
        let r = inner + ring_step * (t * (count as f32 * 0.08).max(1.0)).sqrt();
        let angle = k as f32 * GOLDEN_ANGLE;
        out[id * 2] = center[0] + r * angle.cos();
        out[id * 2 + 1] = center[1] + r * angle.sin();
    }
}
