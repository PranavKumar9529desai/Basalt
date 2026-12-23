//! Fast deterministic two-phase Louvain community detection over flat CSR.
//!
//! Uses reusable generation-stamped scratch arrays instead of per-node hash
//! maps so each local move runs in `O(deg(v))` time with deterministic tie
//! breaking and zero allocations inside the inner loop.

use std::cmp::Reverse;

const MAX_LOCAL_PASSES: usize = 12;
const MIN_MOVED_FRACTION: f32 = 0.005;
const COARSEN_THRESHOLD: usize = 64;
const GAIN_EPSILON: f32 = 1e-6;

/// Output of Louvain community detection on a dense `0..node_count` graph.
#[derive(Debug, Clone)]
pub struct CommunityResult {
    /// Dense community id per node in `0..count`, ordered by size descending.
    pub labels: Vec<u32>,
    /// Number of non-empty communities.
    pub count: usize,
    /// Newman-Girvan modularity `Q` in `[-0.5, 1.0]`.
    pub modularity: f32,
}

struct CsrGraph {
    n: usize,
    offsets: Vec<usize>,
    targets: Vec<u32>,
    weights: Vec<f32>,
    degree: Vec<f32>,
    two_m: f32,
}

struct LouvainScratch {
    comm_tot: Vec<f32>,
    comm_weights: Vec<f32>,
    comm_mark: Vec<u32>,
    touched: Vec<usize>,
    stamp: u32,
}

impl LouvainScratch {
    fn new(n: usize) -> Self {
        Self {
            comm_tot: vec![0.0; n],
            comm_weights: vec![0.0; n],
            comm_mark: vec![0; n],
            touched: Vec::with_capacity(64),
            stamp: 0,
        }
    }

    fn reset_stamp(&mut self) {
        self.touched.clear();
        if self.stamp == u32::MAX {
            self.comm_mark.fill(0);
            self.stamp = 1;
        } else {
            self.stamp += 1;
        }
    }

    #[inline]
    fn add_weight(&mut self, comm: usize, weight: f32) {
        if self.comm_mark[comm] != self.stamp {
            self.comm_mark[comm] = self.stamp;
            self.comm_weights[comm] = weight;
            self.touched.push(comm);
        } else {
            self.comm_weights[comm] += weight;
        }
    }
}

fn build_csr(node_count: usize, edges: &[(u32, u32)]) -> CsrGraph {
    let mut counts = vec![0usize; node_count];
    for &(u, v) in edges {
        let (ui, vi) = (u as usize, v as usize);
        if ui >= node_count || vi >= node_count {
            continue;
        }
        counts[ui] += 1;
        if ui != vi {
            counts[vi] += 1;
        }
    }

    let mut offsets = vec![0usize; node_count + 1];
    for i in 0..node_count {
        offsets[i + 1] = offsets[i] + counts[i];
    }
    let total_entries = offsets[node_count];
    let mut targets = vec![0u32; total_entries];
    let weights = vec![1.0f32; total_entries];
    let mut cursor = offsets[..node_count].to_vec();
    let mut degree = vec![0.0f32; node_count];
    let mut two_m = 0.0f32;

    for &(u, v) in edges {
        let (ui, vi) = (u as usize, v as usize);
        if ui >= node_count || vi >= node_count {
            continue;
        }
        let pos_u = cursor[ui];
        targets[pos_u] = v;
        cursor[ui] = pos_u + 1;
        degree[ui] += 1.0;
        if ui != vi {
            let pos_v = cursor[vi];
            targets[pos_v] = u;
            cursor[vi] = pos_v + 1;
            degree[vi] += 1.0;
            two_m += 2.0;
        } else {
            degree[ui] += 1.0;
            two_m += 2.0;
        }
    }

    CsrGraph {
        n: node_count,
        offsets,
        targets,
        weights,
        degree,
        two_m,
    }
}

fn best_community_for_node(
    old_comm: usize,
    ki: f32,
    inv_two_m: f32,
    scratch: &LouvainScratch,
) -> usize {
    let ki_over_2m = ki * inv_two_m;
    let old_k_in = if scratch.comm_mark[old_comm] == scratch.stamp {
        scratch.comm_weights[old_comm]
    } else {
        0.0
    };
    let old_score = old_k_in - scratch.comm_tot[old_comm] * ki_over_2m;
    let mut best_comm = old_comm;
    let mut best_gain = 0.0f32;

    for &cand in &scratch.touched {
        if cand == old_comm {
            continue;
        }
        let score = scratch.comm_weights[cand] - scratch.comm_tot[cand] * ki_over_2m;
        let gain = score - old_score;
        if gain > best_gain + GAIN_EPSILON
            || (gain > GAIN_EPSILON && (gain - best_gain).abs() <= GAIN_EPSILON && cand < best_comm)
        {
            best_gain = gain;
            best_comm = cand;
        }
    }
    best_comm
}

fn local_move_phase(graph: &CsrGraph, labels: &mut [u32], scratch: &mut LouvainScratch) {
    if graph.two_m <= 0.0 {
        return;
    }
    let inv_two_m = 1.0 / graph.two_m;
    scratch.comm_tot.fill(0.0);
    let mut active_nodes = 0usize;
    for node in 0..graph.n {
        let ki = graph.degree[node];
        if ki > 0.0 {
            scratch.comm_tot[labels[node] as usize] += ki;
            active_nodes += 1;
        }
    }
    let min_moves = ((active_nodes as f32) * MIN_MOVED_FRACTION).ceil() as usize;

    for _ in 0..MAX_LOCAL_PASSES {
        let mut moved = 0usize;
        for node in 0..graph.n {
            let ki = graph.degree[node];
            if ki <= 0.0 {
                continue;
            }
            let old_comm = labels[node] as usize;
            scratch.reset_stamp();
            for edge_idx in graph.offsets[node]..graph.offsets[node + 1] {
                let nb = graph.targets[edge_idx] as usize;
                if nb == node {
                    continue;
                }
                scratch.add_weight(labels[nb] as usize, graph.weights[edge_idx]);
            }
            scratch.comm_tot[old_comm] -= ki;
            let best_comm = best_community_for_node(old_comm, ki, inv_two_m, scratch);
            scratch.comm_tot[best_comm] += ki;
            if best_comm != old_comm {
                labels[node] = best_comm as u32;
                moved += 1;
            }
        }
        if moved == 0 || moved < min_moves {
            break;
        }
    }
}

fn compact_labels(labels: &mut [u32]) -> usize {
    let mut remap = vec![u32::MAX; labels.len()];
    let mut next_id = 0u32;
    for label in labels.iter_mut() {
        let idx = *label as usize;
        let mapped = remap[idx];
        if mapped == u32::MAX {
            remap[idx] = next_id;
            *label = next_id;
            next_id += 1;
        } else {
            *label = mapped;
        }
    }
    next_id as usize
}

fn count_active_communities(graph: &CsrGraph, labels: &[u32], num_comms: usize) -> usize {
    let mut has_edge = vec![false; num_comms];
    for node in 0..graph.n {
        if graph.degree[node] > 0.0 {
            has_edge[labels[node] as usize] = true;
        }
    }
    has_edge.into_iter().filter(|&flag| flag).count()
}

fn build_coarse_graph(
    graph: &CsrGraph,
    labels: &[u32],
    num_comms: usize,
) -> Option<CsrGraph> {
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); num_comms];
    for (node, &comm) in labels.iter().enumerate() {
        if graph.degree[node] > 0.0 {
            members[comm as usize].push(node);
        }
    }

    let mut offsets = Vec::with_capacity(num_comms + 1);
    offsets.push(0);
    let mut targets = Vec::new();
    let mut weights = Vec::new();
    let mut degree = vec![0.0f32; num_comms];
    let mut has_inter_edges = false;

    let mut accum = vec![0.0f32; num_comms];
    let mut mark = vec![0u32; num_comms];
    let mut touched = Vec::with_capacity(64);
    let mut stamp = 0u32;

    for (c, nodes) in members.iter().enumerate() {
        stamp = stamp.wrapping_add(1).max(1);
        if stamp == 1 {
            mark.fill(0);
        }
        touched.clear();
        let mut self_loop_w = 0.0f32;
        for &u in nodes {
            for edge_idx in graph.offsets[u]..graph.offsets[u + 1] {
                let v = graph.targets[edge_idx] as usize;
                let vc = labels[v] as usize;
                let w = graph.weights[edge_idx];
                if vc == c {
                    self_loop_w += w;
                    continue;
                }
                has_inter_edges = true;
                if mark[vc] != stamp {
                    mark[vc] = stamp;
                    accum[vc] = w;
                    touched.push(vc);
                } else {
                    accum[vc] += w;
                }
            }
        }
        degree[c] = self_loop_w;
        for &vc in &touched {
            let w = accum[vc];
            targets.push(vc as u32);
            weights.push(w);
            degree[c] += w;
        }
        offsets.push(targets.len());
    }

    if !has_inter_edges {
        return None;
    }

    Some(CsrGraph {
        n: num_comms,
        offsets,
        targets,
        weights,
        degree,
        two_m: graph.two_m,
    })
}

fn renumber_by_size_desc(labels: &mut [u32], num_comms: usize) -> usize {
    let mut sizes = vec![0usize; num_comms];
    for &c in labels.iter() {
        sizes[c as usize] += 1;
    }
    let mut order: Vec<(usize, usize)> = sizes
        .into_iter()
        .enumerate()
        .filter(|&(_, sz)| sz > 0)
        .collect();
    order.sort_unstable_by_key(|&(id, sz)| (Reverse(sz), id));

    let mut remap = vec![0u32; num_comms];
    for (new_id, &(old_id, _)) in order.iter().enumerate() {
        remap[old_id] = new_id as u32;
    }
    for label in labels.iter_mut() {
        *label = remap[*label as usize];
    }
    order.len()
}

fn compute_modularity(graph: &CsrGraph, labels: &[u32], comm_count: usize) -> f32 {
    if graph.two_m <= 0.0 {
        return 0.0;
    }
    let mut intra_weight = 0.0f64;
    let mut comm_deg = vec![0.0f64; comm_count];
    for u in 0..graph.n {
        let cu = labels[u] as usize;
        comm_deg[cu] += graph.degree[u] as f64;
        for edge_idx in graph.offsets[u]..graph.offsets[u + 1] {
            let v = graph.targets[edge_idx] as usize;
            if labels[v] as usize == cu {
                intra_weight += graph.weights[edge_idx] as f64;
            }
        }
    }
    let two_m = graph.two_m as f64;
    let expected: f64 = comm_deg.into_iter().map(|d| (d / two_m).powi(2)).sum();
    ((intra_weight / two_m) - expected) as f32
}

/// Detect communities using a deterministic two-phase Louvain algorithm.
#[must_use]
pub fn detect_communities(node_count: usize, edges: &[(u32, u32)]) -> CommunityResult {
    if node_count == 0 {
        return CommunityResult {
            labels: Vec::new(),
            count: 0,
            modularity: 0.0,
        };
    }

    let graph = build_csr(node_count, edges);
    let mut labels: Vec<u32> = (0..node_count as u32).collect();
    if graph.two_m <= 0.0 {
        return CommunityResult {
            labels,
            count: node_count,
            modularity: 0.0,
        };
    }

    let mut scratch = LouvainScratch::new(node_count);
    local_move_phase(&graph, &mut labels, &mut scratch);

    let mut num_comms = compact_labels(&mut labels);
    if count_active_communities(&graph, &labels, num_comms) > COARSEN_THRESHOLD {
        if let Some(coarse) = build_coarse_graph(&graph, &labels, num_comms) {
            let mut super_labels: Vec<u32> = (0..num_comms as u32).collect();
            let mut coarse_scratch = LouvainScratch::new(num_comms);
            local_move_phase(&coarse, &mut super_labels, &mut coarse_scratch);
            for label in &mut labels {
                *label = super_labels[*label as usize];
            }
            num_comms = compact_labels(&mut labels);
        }
    }

    let count = renumber_by_size_desc(&mut labels, num_comms);
    let modularity = compute_modularity(&graph, &labels, count);
    CommunityResult {
        labels,
        count,
        modularity,
    }
}
