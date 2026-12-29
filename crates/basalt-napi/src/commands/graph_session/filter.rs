use std::collections::{HashSet, VecDeque};
use std::hash::{BuildHasherDefault, Hasher};

use basalt_types::path_utils::stem_of;
use basalt_types::DocumentKind;
use basalt_vault::{GraphNodeMeta, GraphSnapshot};
use rayon::prelude::ParallelSliceMut;

use super::types::{GraphColorGroupRule, GraphSessionOpenArgs};

const NODE_FLAG_TAG: u8 = 1 << 0;
const NODE_FLAG_FOLDER: u8 = 1 << 1;
const NODE_FLAG_ATTACHMENT: u8 = 1 << 2;
const NODE_FLAG_UNRESOLVED: u8 = 1 << 3;

const EDGE_FLAG_FOLDER: u8 = 1 << 0;
const EDGE_FLAG_REVERSE_DUPLICATE: u8 = 1 << 1;

const MAX_COLOR_GROUP_INDEX: usize = 254;
const UNMATCHED_COLOR_GROUP: u8 = 255;

#[derive(Debug, Default)]
pub(crate) struct FilterTokens {
    pub tag_toks: Vec<String>,
    pub neg_tag_toks: Vec<String>,
    pub path_toks: Vec<String>,
    pub neg_path_toks: Vec<String>,
    pub text_toks: Vec<String>,
    pub neg_text_toks: Vec<String>,
}

/// Parse a graph filter or color-group query into case-folded token buckets.
pub(crate) fn parse_query(query: &str) -> FilterTokens {
    let mut out = FilterTokens::default();
    for token in query.trim().to_lowercase().split_whitespace() {
        if let Some(rest) = token.strip_prefix("-tag:") {
            out.neg_tag_toks
                .push(rest.trim_start_matches('#').to_string());
        } else if let Some(rest) = token.strip_prefix("tag:") {
            out.tag_toks.push(rest.trim_start_matches('#').to_string());
        } else if let Some(rest) = token.strip_prefix("-path:") {
            out.neg_path_toks.push(rest.to_string());
        } else if let Some(rest) = token.strip_prefix("path:") {
            out.path_toks.push(rest.to_string());
        } else if let Some(rest) = token.strip_prefix('-') {
            if !rest.is_empty() {
                out.neg_text_toks.push(rest.to_string());
            }
        } else if let Some(rest) = token.strip_prefix('#') {
            if !rest.is_empty() {
                out.tag_toks.push(rest.to_string());
            }
        } else {
            out.text_toks.push(token.to_string());
        }
    }
    out
}

/// Match one node against parsed query tokens (`filters.ts` semantics).
pub(crate) fn node_matches_query(
    path_lower: &str,
    stem_lower: &str,
    tags_lower: &[String],
    is_tag: bool,
    tokens: &FilterTokens,
) -> bool {
    if tokens
        .neg_path_toks
        .iter()
        .any(|tok| path_lower.contains(tok.as_str()))
    {
        return false;
    }
    if tokens
        .neg_tag_toks
        .iter()
        .any(|tok| tags_lower.iter().any(|t| t.contains(tok.as_str())))
    {
        return false;
    }
    if tokens
        .neg_text_toks
        .iter()
        .any(|tok| stem_lower.contains(tok.as_str()))
    {
        return false;
    }
    if is_tag {
        if tokens.tag_toks.is_empty() && tokens.path_toks.is_empty() && tokens.text_toks.is_empty()
        {
            return true;
        }
        return !tokens.tag_toks.is_empty()
            && tokens
                .tag_toks
                .iter()
                .all(|tok| path_lower.contains(tok.as_str()));
    }
    if !tokens
        .path_toks
        .iter()
        .all(|tok| path_lower.contains(tok.as_str()))
    {
        return false;
    }
    if !tokens
        .tag_toks
        .iter()
        .all(|tok| tags_lower.iter().any(|t| t.contains(tok.as_str())))
    {
        return false;
    }
    tokens
        .text_toks
        .iter()
        .all(|tok| stem_lower.contains(tok.as_str()))
}

pub(crate) struct FilteredGraph {
    pub paths: Vec<String>,
    pub sizes: Vec<f32>,
    pub landmark_scores: Vec<f32>,
    pub reveal_times: Vec<u32>,
    pub clusters: Vec<u32>,
    pub color_group_indices: Vec<u8>,
    pub node_flags: Vec<u8>,
    pub directed_edges: Vec<(u32, u32)>,
    pub edge_flags: Vec<u8>,
    pub sim_edges: Vec<(u32, u32)>,
    pub sim_degrees: Vec<u32>,
    pub local_root_idx: Option<u32>,
}

#[derive(Default)]
struct FastU64Hasher(u64);

impl Hasher for FastU64Hasher {
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.0 = (self.0 ^ b as u64).wrapping_mul(0x517c_c1b7_2722_0a95);
        }
    }

    #[inline]
    fn write_u64(&mut self, v: u64) {
        let mut x = v.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        x ^= x >> 30;
        x = x.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x ^= x >> 27;
        self.0 = x;
    }

    #[inline]
    fn finish(&self) -> u64 {
        self.0
    }
}

type FastU64BuildHasher = BuildHasherDefault<FastU64Hasher>;

struct CsrAdj {
    offsets: Vec<usize>,
    nbrs: Vec<u32>,
}

impl CsrAdj {
    #[inline]
    fn neighbors(&self, u: usize) -> &[u32] {
        &self.nbrs[self.offsets[u]..self.offsets[u + 1]]
    }

    #[inline]
    fn is_empty(&self, u: usize) -> bool {
        self.offsets[u] == self.offsets[u + 1]
    }
}

struct FullAdjacency {
    undirected: CsrAdj,
    forward: Option<CsrAdj>,
    backward: Option<CsrAdj>,
}

struct LoweredNode {
    path: String,
    stem: String,
    tags: Vec<String>,
}

struct SubsetEdges {
    directed_edges: Vec<(u32, u32)>,
    edge_flags: Vec<u8>,
    sim_edges: Vec<(u32, u32)>,
    sim_degrees: Vec<u32>,
}

fn build_csr(n: usize, edges: &[u32], undirected: bool, reverse: bool) -> CsrAdj {
    let mut offsets = vec![0usize; n + 1];
    for &[u, v] in edges.as_chunks::<2>().0 {
        let (ui, vi) = (u as usize, v as usize);
        if ui >= n || vi >= n {
            continue;
        }
        if undirected {
            offsets[ui + 1] += 1;
            offsets[vi + 1] += 1;
        } else if reverse {
            offsets[vi + 1] += 1;
        } else {
            offsets[ui + 1] += 1;
        }
    }
    for i in 0..n {
        offsets[i + 1] += offsets[i];
    }
    let total = offsets[n];
    let mut nbrs = vec![0u32; total];
    let mut cursor = offsets[..n].to_vec();
    for &[u, v] in edges.as_chunks::<2>().0 {
        let (ui, vi) = (u as usize, v as usize);
        if ui >= n || vi >= n {
            continue;
        }
        if undirected {
            nbrs[cursor[ui]] = v;
            cursor[ui] += 1;
            nbrs[cursor[vi]] = u;
            cursor[vi] += 1;
        } else if reverse {
            nbrs[cursor[vi]] = u;
            cursor[vi] += 1;
        } else {
            nbrs[cursor[ui]] = v;
            cursor[ui] += 1;
        }
    }
    CsrAdj { offsets, nbrs }
}

fn build_full_adjacency(n: usize, edges: &[u32], need_directional: bool) -> FullAdjacency {
    let undirected = build_csr(n, edges, true, false);
    let (forward, backward) = if need_directional {
        (
            Some(build_csr(n, edges, false, false)),
            Some(build_csr(n, edges, false, true)),
        )
    } else {
        (None, None)
    };
    FullAdjacency {
        undirected,
        forward,
        backward,
    }
}

fn compute_node_size(importance: f32) -> f32 {
    (3.0 * (importance.max(0.0) + 1.0).sqrt()).clamp(8.0, 30.0)
}

fn compute_scale_inputs(nodes: &[GraphNodeMeta], adj: &CsrAdj) -> Vec<f32> {
    let n = nodes.len();
    let mut scale_inputs = Vec::with_capacity(n);
    for (i, node) in nodes.iter().enumerate() {
        let mut degree = 0u32;
        for &neighbor in adj.neighbors(i) {
            let neighbor = neighbor as usize;
            if neighbor >= n {
                continue;
            }
            let other = &nodes[neighbor];
            if other.is_folder() {
                continue;
            }
            if (node.is_folder() || node.is_tag()) && other.is_tag() {
                continue;
            }
            degree += 1;
        }
        scale_inputs.push(degree as f32);
    }
    scale_inputs
}

fn compute_node_flags(node: &GraphNodeMeta) -> u8 {
    let mut flags = 0u8;
    if node.is_tag() {
        flags |= NODE_FLAG_TAG;
    }
    if node.is_folder() {
        flags |= NODE_FLAG_FOLDER;
    }
    if node.is_attachment() {
        flags |= NODE_FLAG_ATTACHMENT;
    }
    if node.is_unresolved() {
        flags |= NODE_FLAG_UNRESOLVED;
    }
    let kind_bits = match node.leaf_kind() {
        None => 0u8,
        Some(DocumentKind::Markdown) => 1u8,
        Some(DocumentKind::Canvas) => 2u8,
        Some(DocumentKind::Kanban) => 3u8,
        Some(DocumentKind::Drawing) => 4u8,
        Some(DocumentKind::Calendar) => 5u8,
    };
    flags | (kind_bits << 4)
}

fn lower_node_fields(node: &GraphNodeMeta) -> LoweredNode {
    let path = node.path.to_lowercase();
    let stem = stem_of(&path).unwrap_or(&path).to_string();
    let tags = node.tags.iter().map(|t| t.to_lowercase()).collect();
    LoweredNode { path, stem, tags }
}

fn compute_visible(
    snapshot: &GraphSnapshot,
    adj: &CsrAdj,
    args: &GraphSessionOpenArgs,
    need_lower: bool,
) -> (Vec<usize>, Option<Vec<LoweredNode>>) {
    let n = snapshot.nodes.len();
    let mut visible = Vec::with_capacity(n);
    if !need_lower {
        for (i, node) in snapshot.nodes.iter().enumerate() {
            if !args.show_tags && node.is_tag() {
                continue;
            }
            if !args.show_folders && node.is_folder() {
                continue;
            }
            if !args.show_orphans && adj.is_empty(i) {
                continue;
            }
            if !args.show_attach && node.is_attachment() {
                continue;
            }
            if args.hide_unresolved && node.is_unresolved() {
                continue;
            }
            visible.push(i);
        }
        return (visible, None);
    }

    let tokens = parse_query(&args.query);
    let mut lowered = Vec::with_capacity(n);
    for (i, node) in snapshot.nodes.iter().enumerate() {
        let fields = lower_node_fields(node);
        let passes = node_matches_query(
            &fields.path,
            &fields.stem,
            &fields.tags,
            node.is_tag(),
            &tokens,
        );
        lowered.push(fields);
        if !passes {
            continue;
        }
        if !args.show_tags && node.is_tag() && tokens.tag_toks.is_empty() {
            continue;
        }
        if !args.show_folders && node.is_folder() {
            continue;
        }
        if !args.show_orphans && adj.is_empty(i) {
            continue;
        }
        if !args.show_attach && node.is_attachment() {
            continue;
        }
        if args.hide_unresolved && node.is_unresolved() {
            continue;
        }
        visible.push(i);
    }
    (visible, Some(lowered))
}

fn bfs_reachable(
    adj: &FullAdjacency,
    root: usize,
    depth: u32,
    forelinks: bool,
    backlinks: bool,
) -> HashSet<usize> {
    let mut visited = HashSet::new();
    visited.insert(root);
    let mut queue = VecDeque::from([(root, 0u32)]);
    let directional = !forelinks || !backlinks;

    while let Some((u, d)) = queue.pop_front() {
        if d >= depth {
            continue;
        }
        let mut push_neighbors = |neighbors: &[u32]| {
            for &v in neighbors {
                let vi = v as usize;
                if visited.insert(vi) {
                    queue.push_back((vi, d + 1));
                }
            }
        };
        if directional {
            if forelinks {
                if let Some(fwd) = &adj.forward {
                    push_neighbors(fwd.neighbors(u));
                }
            }
            if backlinks {
                if let Some(bwd) = &adj.backward {
                    push_neighbors(bwd.neighbors(u));
                }
            }
        } else {
            push_neighbors(adj.undirected.neighbors(u));
        }
    }
    visited
}

fn apply_local_filter(
    visible: Vec<usize>,
    adj: &FullAdjacency,
    snapshot: &GraphSnapshot,
    args: &GraphSessionOpenArgs,
) -> (Vec<usize>, Option<usize>) {
    if !args.local {
        return (visible, None);
    }
    let Some(root_path) = args.local_root.as_deref() else {
        return (visible, None);
    };
    let Some(root_idx) = snapshot.nodes.iter().position(|n| n.path == root_path) else {
        return (visible, None);
    };
    let reach = bfs_reachable(
        adj,
        root_idx,
        args.local_depth,
        args.local_forelinks,
        args.local_backlinks,
    );
    let filtered = visible.into_iter().filter(|i| reach.contains(i)).collect();
    (filtered, Some(root_idx))
}

fn compute_color_group_index(fields: &LoweredNode, is_tag: bool, rules: &[FilterTokens]) -> u8 {
    for (idx, tokens) in rules.iter().enumerate() {
        if idx > MAX_COLOR_GROUP_INDEX {
            break;
        }
        if node_matches_query(&fields.path, &fields.stem, &fields.tags, is_tag, tokens) {
            return idx as u8;
        }
    }
    UNMATCHED_COLOR_GROUP
}

fn parse_color_rules(rules: &[GraphColorGroupRule]) -> Vec<FilterTokens> {
    rules
        .iter()
        .take(MAX_COLOR_GROUP_INDEX + 1)
        .map(|r| parse_query(&r.query))
        .collect()
}

fn compute_reveal_times(initial: &[u32], directed_edges: &[(u32, u32)]) -> Vec<u32> {
    let mut times = initial.to_vec();
    for &(u, v) in directed_edges {
        let (ui, vi) = (u as usize, v as usize);
        let (tu, tv) = (initial[ui], initial[vi]);
        if initial[ui] == 0 && tv > 0 && (times[ui] == 0 || tv < times[ui]) {
            times[ui] = tv;
        }
        if initial[vi] == 0 && tu > 0 && (times[vi] == 0 || tu < times[vi]) {
            times[vi] = tu;
        }
    }
    times
}

fn build_subset_edges(
    full_edges: &[u32],
    full_to_sub: &[i32],
    node_flags: &[u8],
    local_root_full: Option<usize>,
    interlinks: bool,
) -> SubsetEdges {
    let n = node_flags.len();
    let edge_pairs = full_edges.len() / 2;
    let cap = if local_root_full.is_some() {
        n.saturating_mul(8).min(edge_pairs)
    } else {
        edge_pairs
    };
    let mut directed_edges = Vec::with_capacity(cap);
    let mut edge_flags = Vec::with_capacity(cap);
    let mut sim_edges = Vec::with_capacity(cap);
    let mut sim_degrees = vec![0u32; n];
    let mut seen_undirected: HashSet<u64, FastU64BuildHasher> =
        HashSet::with_capacity_and_hasher(cap, FastU64BuildHasher::default());

    for &[fu, fv] in full_edges.as_chunks::<2>().0 {
        let full_u = fu as usize;
        let full_v = fv as usize;
        if !interlinks {
            if let Some(root) = local_root_full {
                if full_u != root && full_v != root {
                    continue;
                }
            }
        }
        let u = full_to_sub.get(full_u).copied().unwrap_or(-1);
        let v = full_to_sub.get(full_v).copied().unwrap_or(-1);
        if u < 0 || v < 0 {
            continue;
        }
        let (u, v) = (u as u32, v as u32);
        let is_folder_edge = (node_flags[u as usize] & NODE_FLAG_FOLDER) != 0
            || (node_flags[v as usize] & NODE_FLAG_FOLDER) != 0;
        let undirected = if u <= v { (u, v) } else { (v, u) };
        let key = ((undirected.0 as u64) << 32) | (undirected.1 as u64);
        let is_reverse_duplicate = !seen_undirected.insert(key);
        let mut flags = 0u8;
        if is_folder_edge {
            flags |= EDGE_FLAG_FOLDER;
        }
        if is_reverse_duplicate {
            flags |= EDGE_FLAG_REVERSE_DUPLICATE;
        } else {
            sim_edges.push(undirected);
            sim_degrees[u as usize] += 1;
            sim_degrees[v as usize] += 1;
        }
        directed_edges.push((u, v));
        edge_flags.push(flags);
    }

    SubsetEdges {
        directed_edges,
        edge_flags,
        sim_edges,
        sim_degrees,
    }
}

/// Pack non-duplicate edges first, ordered descending by endpoint landmark
/// importance (with a `1.25x` boost for intra-community edges when clustered).
pub(crate) fn sort_edges_by_importance(filtered: &mut FilteredGraph, use_clusters: bool) {
    let mut records: Vec<(u8, f32, u32, u32, u8)> = filtered
        .directed_edges
        .iter()
        .copied()
        .zip(filtered.edge_flags.iter().copied())
        .map(|((u, v), flag)| {
            let rev = u8::from((flag & EDGE_FLAG_REVERSE_DUPLICATE) != 0);
            let score = edge_importance(filtered, u, v, use_clusters);
            (rev, score, u, v, flag)
        })
        .collect();

    let cmp = |a: &(u8, f32, u32, u32, u8), b: &(u8, f32, u32, u32, u8)| {
        a.0.cmp(&b.0)
            .then_with(|| b.1.total_cmp(&a.1))
            .then_with(|| (a.2, a.3).cmp(&(b.2, b.3)))
    };
    if records.len() >= 4_096 {
        records.par_sort_unstable_by(cmp);
    } else {
        records.sort_unstable_by(cmp);
    }

    for (i, (_, _, u, v, flag)) in records.into_iter().enumerate() {
        filtered.directed_edges[i] = (u, v);
        filtered.edge_flags[i] = flag;
    }
}

#[inline]
fn edge_importance(filtered: &FilteredGraph, u: u32, v: u32, use_clusters: bool) -> f32 {
    let su = filtered.landmark_scores[u as usize];
    let sv = filtered.landmark_scores[v as usize];
    let mut score = su.max(sv) + 0.35 * su.min(sv);
    if use_clusters && filtered.clusters[u as usize] == filtered.clusters[v as usize] {
        score *= 1.25;
    }
    score
}

/// Upper bound on local BFS depth for the edge-scan fast path (skips building
/// full 25k-node CSRs for small local graphs).
const LOCAL_SCAN_MAX_DEPTH: u32 = 8;

/// Filter, remap, size, score, and deduplicate a vault `GraphSnapshot` for a graph session.
pub(crate) fn build_filtered_graph(
    snapshot: &GraphSnapshot,
    args: &GraphSessionOpenArgs,
) -> FilteredGraph {
    if args.local && args.local_depth <= LOCAL_SCAN_MAX_DEPTH {
        if let Some(root_path) = args.local_root.as_deref() {
            if let Some(root_idx) = snapshot.nodes.iter().position(|n| n.path == root_path) {
                return build_local_filtered_graph_scan(snapshot, args, root_idx);
            }
        }
    }
    build_filtered_graph_with_csr(snapshot, args)
}

pub(super) fn build_filtered_graph_with_csr(
    snapshot: &GraphSnapshot,
    args: &GraphSessionOpenArgs,
) -> FilteredGraph {
    let full_n = snapshot.nodes.len();
    let need_directional = args.local && (!args.local_forelinks || !args.local_backlinks);
    let need_lower = !args.query.trim().is_empty() || !args.color_groups.is_empty();
    let adj = build_full_adjacency(full_n, &snapshot.edges, need_directional);
    let scale_inputs = compute_scale_inputs(&snapshot.nodes, &adj.undirected);
    let (visible, lowered) = compute_visible(snapshot, &adj.undirected, args, need_lower);
    let (visible, local_root_full) = apply_local_filter(visible, &adj, snapshot, args);
    let color_rules = if args.color_groups.is_empty() {
        Vec::new()
    } else {
        parse_color_rules(&args.color_groups)
    };

    let mut full_to_sub = vec![-1i32; full_n];
    let sub_n = visible.len();
    let mut paths = Vec::with_capacity(sub_n);
    let mut sizes = Vec::with_capacity(sub_n);
    let mut landmark_scores = Vec::with_capacity(sub_n);
    let mut initial_times = Vec::with_capacity(sub_n);
    let mut clusters = Vec::with_capacity(sub_n);
    let mut color_group_indices = Vec::with_capacity(sub_n);
    let mut node_flags = Vec::with_capacity(sub_n);
    let mut local_root_idx = None;

    for (sub_i, &full_i) in visible.iter().enumerate() {
        full_to_sub[full_i] = sub_i as i32;
        let node = &snapshot.nodes[full_i];
        let is_local_root = local_root_full == Some(full_i);
        if is_local_root {
            local_root_idx = Some(sub_i as u32);
        }
        let importance = scale_inputs[full_i];
        let size = if is_local_root {
            compute_node_size(99.0)
        } else {
            compute_node_size(importance)
        };
        let landmark = importance * if node.is_tag() { 1.35 } else { 1.0 }
            + if is_local_root { 1000.0 } else { 0.0 };
        paths.push(node.path.clone());
        sizes.push(size);
        landmark_scores.push(landmark);
        initial_times.push(snapshot.times.get(full_i).copied().unwrap_or(0));
        clusters.push(node.cluster);
        let color_idx = match (lowered.as_deref(), color_rules.is_empty()) {
            (Some(l), false) => compute_color_group_index(&l[full_i], node.is_tag(), &color_rules),
            _ => UNMATCHED_COLOR_GROUP,
        };
        color_group_indices.push(color_idx);
        node_flags.push(compute_node_flags(node));
    }

    let subset = build_subset_edges(
        &snapshot.edges,
        &full_to_sub,
        &node_flags,
        local_root_full,
        args.local_interlinks,
    );
    let reveal_times = compute_reveal_times(&initial_times, &subset.directed_edges);

    FilteredGraph {
        paths,
        sizes,
        landmark_scores,
        reveal_times,
        clusters,
        color_group_indices,
        node_flags,
        directed_edges: subset.directed_edges,
        edge_flags: subset.edge_flags,
        sim_edges: subset.sim_edges,
        sim_degrees: subset.sim_degrees,
        local_root_idx,
    }
}

/// Edge-scan BFS for local graphs: avoids materializing full forward/backward
/// or undirected CSRs over every node in a large vault.
fn local_bfs_scan(
    snapshot: &GraphSnapshot,
    root: usize,
    depth: u32,
    forelinks: bool,
    backlinks: bool,
) -> Vec<bool> {
    let n = snapshot.nodes.len();
    let mut visited = vec![false; n];
    if root >= n {
        return visited;
    }
    visited[root] = true;
    let mut frontier = vec![root];
    let mut frontier_flag = vec![false; n];
    frontier_flag[root] = true;
    for _ in 0..depth {
        let mut next = Vec::new();
        for &[fu, fv] in snapshot.edges.as_chunks::<2>().0 {
            let ui = fu as usize;
            let vi = fv as usize;
            if ui >= n || vi >= n {
                continue;
            }
            if forelinks && frontier_flag[ui] && !visited[vi] {
                visited[vi] = true;
                next.push(vi);
            }
            if backlinks && frontier_flag[vi] && !visited[ui] {
                visited[ui] = true;
                next.push(ui);
            }
        }
        for &u in &frontier {
            frontier_flag[u] = false;
        }
        if next.is_empty() {
            break;
        }
        for &u in &next {
            frontier_flag[u] = true;
        }
        frontier = next;
    }
    visited
}

fn build_local_filtered_graph_scan(
    snapshot: &GraphSnapshot,
    args: &GraphSessionOpenArgs,
    root_idx: usize,
) -> FilteredGraph {
    let full_n = snapshot.nodes.len();
    let reach = local_bfs_scan(
        snapshot,
        root_idx,
        args.local_depth,
        args.local_forelinks,
        args.local_backlinks,
    );
    let mut degree = vec![0u32; full_n];
    for &[fu, fv] in snapshot.edges.as_chunks::<2>().0 {
        let ui = fu as usize;
        let vi = fv as usize;
        if ui >= full_n || vi >= full_n {
            continue;
        }
        degree[ui] += 1;
        degree[vi] += 1;
    }

    let need_lower = !args.query.trim().is_empty() || !args.color_groups.is_empty();
    let mut visible = Vec::new();
    let mut lowered: Option<Vec<LoweredNode>> = None;
    if !need_lower {
        for (i, node) in snapshot.nodes.iter().enumerate() {
            if !reach[i] {
                continue;
            }
            if !args.show_tags && node.is_tag() {
                continue;
            }
            if !args.show_folders && node.is_folder() {
                continue;
            }
            if !args.show_orphans && degree[i] == 0 {
                continue;
            }
            if !args.show_attach && node.is_attachment() {
                continue;
            }
            if args.hide_unresolved && node.is_unresolved() {
                continue;
            }
            visible.push(i);
        }
    } else {
        let tokens = parse_query(&args.query);
        let mut lowered_vec = Vec::with_capacity(full_n);
        for (i, node) in snapshot.nodes.iter().enumerate() {
            let fields = lower_node_fields(node);
            let passes = node_matches_query(
                &fields.path,
                &fields.stem,
                &fields.tags,
                node.is_tag(),
                &tokens,
            );
            lowered_vec.push(fields);
            if !passes || !reach[i] {
                continue;
            }
            if !args.show_tags && node.is_tag() && tokens.tag_toks.is_empty() {
                continue;
            }
            if !args.show_folders && node.is_folder() {
                continue;
            }
            if !args.show_orphans && degree[i] == 0 {
                continue;
            }
            if !args.show_attach && node.is_attachment() {
                continue;
            }
            if args.hide_unresolved && node.is_unresolved() {
                continue;
            }
            visible.push(i);
        }
        lowered = Some(lowered_vec);
    }

    let color_rules = if args.color_groups.is_empty() {
        Vec::new()
    } else {
        parse_color_rules(&args.color_groups)
    };

    let mut full_to_sub = vec![-1i32; full_n];
    for (sub_i, &full_i) in visible.iter().enumerate() {
        full_to_sub[full_i] = sub_i as i32;
    }
    let sub_n = visible.len();
    let mut scale_inputs = vec![0.0f32; sub_n];
    for &[fu, fv] in snapshot.edges.as_chunks::<2>().0 {
        let ui = fu as usize;
        let vi = fv as usize;
        if ui >= full_n || vi >= full_n {
            continue;
        }
        let su = full_to_sub[ui];
        if su >= 0 {
            let node = &snapshot.nodes[ui];
            let other = &snapshot.nodes[vi];
            if !other.is_folder() && !((node.is_folder() || node.is_tag()) && other.is_tag()) {
                scale_inputs[su as usize] += 1.0;
            }
        }
        let sv = full_to_sub[vi];
        if sv >= 0 {
            let node = &snapshot.nodes[vi];
            let other = &snapshot.nodes[ui];
            if !other.is_folder() && !((node.is_folder() || node.is_tag()) && other.is_tag()) {
                scale_inputs[sv as usize] += 1.0;
            }
        }
    }

    let mut paths = Vec::with_capacity(sub_n);
    let mut sizes = Vec::with_capacity(sub_n);
    let mut landmark_scores = Vec::with_capacity(sub_n);
    let mut initial_times = Vec::with_capacity(sub_n);
    let mut clusters = Vec::with_capacity(sub_n);
    let mut color_group_indices = Vec::with_capacity(sub_n);
    let mut node_flags = Vec::with_capacity(sub_n);
    let mut local_root_idx = None;
    let local_root_full = Some(root_idx);

    for (sub_i, &full_i) in visible.iter().enumerate() {
        let node = &snapshot.nodes[full_i];
        let is_local_root = local_root_full == Some(full_i);
        if is_local_root {
            local_root_idx = Some(sub_i as u32);
        }
        let importance = scale_inputs[sub_i];
        let size = if is_local_root {
            compute_node_size(99.0)
        } else {
            compute_node_size(importance)
        };
        let landmark = importance * if node.is_tag() { 1.35 } else { 1.0 }
            + if is_local_root { 1000.0 } else { 0.0 };
        paths.push(node.path.clone());
        sizes.push(size);
        landmark_scores.push(landmark);
        initial_times.push(snapshot.times.get(full_i).copied().unwrap_or(0));
        clusters.push(node.cluster);
        let color_idx = match (lowered.as_deref(), color_rules.is_empty()) {
            (Some(l), false) => compute_color_group_index(&l[full_i], node.is_tag(), &color_rules),
            _ => UNMATCHED_COLOR_GROUP,
        };
        color_group_indices.push(color_idx);
        node_flags.push(compute_node_flags(node));
    }

    let subset = build_subset_edges(
        &snapshot.edges,
        &full_to_sub,
        &node_flags,
        local_root_full,
        args.local_interlinks,
    );
    let reveal_times = compute_reveal_times(&initial_times, &subset.directed_edges);
    FilteredGraph {
        paths,
        sizes,
        landmark_scores,
        reveal_times,
        clusters,
        color_group_indices,
        node_flags,
        directed_edges: subset.directed_edges,
        edge_flags: subset.edge_flags,
        sim_edges: subset.sim_edges,
        sim_degrees: subset.sim_degrees,
        local_root_idx,
    }
}
