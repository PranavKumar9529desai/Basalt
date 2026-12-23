use std::collections::HashMap;
use std::f32::consts::PI;

use basalt_graph::GraphParams;

use super::filter::FilteredGraph;
use super::types::{GraphForcesArgs, GraphLayoutMode, GraphSessionOpenArgs};

const SLIDER_CURVE: f32 = 0.01;
const NEIGHBOR_JITTER_RADIUS: f32 = 15.0;
const ANNULUS_NODE_AREA: f32 = 3600.0;

/// Obsidian `c0(e, 0.01)`: maps a `[0, 1]` slider position to a force value.
pub(crate) fn slider_force(position: f32) -> f32 {
    let v = position.clamp(0.0, 1.0);
    (SLIDER_CURVE.powf(1.0 - v) - SLIDER_CURVE) / (1.0 - SLIDER_CURVE)
}

/// Map UI force slider arguments into `GraphParams` (matching `forces.ts`).
pub(crate) fn map_forces(forces: &GraphForcesArgs) -> GraphParams {
    GraphParams {
        repulsion: 1000.0 * (forces.repel_strength.max(0.0) / 10.0).powi(3),
        spring_length: forces.link_distance.max(10.0),
        spring_strength: slider_force(forces.link_strength),
        gravity: slider_force(forces.center_strength),
        ..GraphParams::default()
    }
}

/// Deterministic 64-bit FNV-1a hash used for config identity and seeding jitter.
pub(crate) fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn hash_unit(seed: u64, salt: u64) -> f32 {
    let mut h = seed ^ salt.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    h = (h ^ (h >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    h = (h ^ (h >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    h ^= h >> 31;
    (h >> 40) as f32 / ((1u64 << 24) as f32)
}

/// Hash the session-affecting open arguments (excluding `session_id`, `reheat`, `seed_*`).
pub(crate) fn compute_config_hash(args: &GraphSessionOpenArgs) -> u64 {
    let mut buf = Vec::with_capacity(256);
    buf.extend_from_slice(args.query.as_bytes());
    buf.push(0);
    for flag in [
        args.show_orphans,
        args.show_tags,
        args.show_folders,
        args.show_attach,
        args.hide_unresolved,
        args.local,
        args.local_forelinks,
        args.local_backlinks,
        args.local_interlinks,
    ] {
        buf.push(u8::from(flag));
    }
    buf.extend_from_slice(&args.local_depth.to_le_bytes());
    if let Some(root) = &args.local_root {
        buf.extend_from_slice(root.as_bytes());
    }
    buf.push(0);
    for rule in &args.color_groups {
        buf.extend_from_slice(rule.query.as_bytes());
        buf.push(0);
    }
    for v in [
        args.forces.center_strength,
        args.forces.repel_strength,
        args.forces.link_strength,
        args.forces.link_distance,
    ] {
        buf.extend_from_slice(&v.to_bits().to_le_bytes());
    }
    buf.push(match args.layout_mode {
        GraphLayoutMode::Auto => 0,
        GraphLayoutMode::Classic => 1,
        GraphLayoutMode::Clustered => 2,
    });
    fnv1a_64(&buf)
}

/// Hash the topology-affecting filter arguments that determine visible nodes and edges.
/// Excludes `color_groups`, `forces`, `layout_mode`, `session_id`, `reheat`, and `seed_*`.
pub(crate) fn compute_topology_hash(args: &GraphSessionOpenArgs) -> u64 {
    let mut buf = Vec::with_capacity(128);
    buf.extend_from_slice(args.query.as_bytes());
    buf.push(0);
    for flag in [
        args.show_orphans,
        args.show_tags,
        args.show_folders,
        args.show_attach,
        args.hide_unresolved,
        args.local,
        args.local_forelinks,
        args.local_backlinks,
        args.local_interlinks,
    ] {
        buf.push(u8::from(flag));
    }
    buf.extend_from_slice(&args.local_depth.to_le_bytes());
    if let Some(root) = &args.local_root {
        buf.extend_from_slice(root.as_bytes());
    }
    fnv1a_64(&buf)
}

/// Build a `fnv1a_64(path)` -> `(x, y, 0, 0)` seed map from optional respawn recovery arrays.
pub(crate) fn build_respawn_seed(
    seed_paths: Option<&[String]>,
    seed_positions: Option<&[f32]>,
) -> HashMap<u64, (f32, f32, f32, f32)> {
    let (Some(paths), Some(positions)) = (seed_paths, seed_positions) else {
        return HashMap::new();
    };
    let count = paths.len().min(positions.len() / 2);
    let mut map = HashMap::with_capacity(count);
    for (i, path) in paths.iter().take(count).enumerate() {
        let x = positions[i * 2];
        let y = positions[i * 2 + 1];
        if x.is_finite() && y.is_finite() {
            map.insert(fnv1a_64(path.as_bytes()), (x, y, 0.0, 0.0));
        }
    }
    map
}

fn build_sim_neighbors(n: usize, edges: &[(u32, u32)]) -> Vec<Vec<usize>> {
    let mut adj = vec![Vec::new(); n];
    for &(u, v) in edges {
        let (u, v) = (u as usize, v as usize);
        if u < n && v < n {
            adj[u].push(v);
            adj[v].push(u);
        }
    }
    adj
}

fn seed_from_neighbors(
    path: &str,
    neighbors: &[usize],
    placed: &[bool],
    pos: &[f32],
) -> Option<(f32, f32)> {
    let mut sum_x = 0.0f32;
    let mut sum_y = 0.0f32;
    let mut count = 0u32;
    for &j in neighbors {
        if placed[j] {
            sum_x += pos[j * 2];
            sum_y += pos[j * 2 + 1];
            count += 1;
        }
    }
    if count == 0 {
        return None;
    }
    let inv = 1.0 / count as f32;
    let h = fnv1a_64(path.as_bytes());
    let angle = 2.0 * PI * hash_unit(h, 1);
    let radius = NEIGHBOR_JITTER_RADIUS * hash_unit(h, 2).sqrt();
    Some((
        sum_x * inv + radius * angle.cos(),
        sum_y * inv + radius * angle.sin(),
    ))
}

/// Seed surviving nodes at their previous `(x, y)`, newly connected nodes near
/// positioned neighbors, and newly unlinked nodes in Obsidian's outer annulus `[v, v + O]`.
///
/// Returns `None` when no surviving nodes exist (cold open).
pub(crate) fn seed_incremental_positions(
    filtered: &FilteredGraph,
    prev_state: &HashMap<u64, (f32, f32, f32, f32)>,
) -> Option<Vec<f32>> {
    let n = filtered.paths.len();
    if n == 0 || prev_state.is_empty() {
        return None;
    }
    let mut pos = vec![0.0f32; n * 2];
    let mut placed = vec![false; n];
    let mut surviving = 0usize;
    let mut max_radius = 0.0f32;

    for (i, path) in filtered.paths.iter().enumerate() {
        if let Some(&(x, y, _, _)) = prev_state.get(&fnv1a_64(path.as_bytes())) {
            if x.is_finite() && y.is_finite() {
                pos[i * 2] = x;
                pos[i * 2 + 1] = y;
                placed[i] = true;
                surviving += 1;
                max_radius = max_radius.max(x.hypot(y));
            }
        }
    }
    if surviving == 0 {
        return None;
    }

    if surviving < n {
        let neighbors = build_sim_neighbors(n, &filtered.sim_edges);
        let mut unlinked = Vec::new();
        for i in 0..n {
            if placed[i] {
                continue;
            }
            if let Some((x, y)) =
                seed_from_neighbors(&filtered.paths[i], &neighbors[i], &placed, &pos)
            {
                pos[i * 2] = x;
                pos[i * 2 + 1] = y;
                placed[i] = true;
            } else {
                unlinked.push(i);
            }
        }

        if !unlinked.is_empty() {
            let area = ANNULUS_NODE_AREA * unlinked.len() as f32;
            let outer_delta = (area / PI + max_radius * max_radius).sqrt() - max_radius;
            let outer_radius = max_radius + outer_delta;
            let r_inner_sq = max_radius * max_radius;
            let r_span_sq = outer_radius * outer_radius - r_inner_sq;
            for (rank, idx) in unlinked.into_iter().enumerate() {
                let h = fnv1a_64(filtered.paths[idx].as_bytes());
                let angle = 2.0 * PI * hash_unit(h, rank as u64 + 3);
                let t = hash_unit(h, rank as u64 + 17);
                let radius = (r_inner_sq + t * r_span_sq).sqrt();
                pos[idx * 2] = radius * angle.cos();
                pos[idx * 2 + 1] = radius * angle.sin();
            }
        }
    }

    Some(pos)
}
