use basalt_graph::MapOverview;

use crate::core::session::GraphSnapshotRevision;

use super::filter::FilteredGraph;
use super::seed::fnv1a_64;
use super::types::GraphMapLens;

pub(crate) const OPEN_MAGIC: &[u8; 4] = b"BGS1";
pub(crate) const OPEN_VERSION: u32 = 2;
pub(crate) const OPEN_HEADER_BYTES: usize = 36;

pub(crate) const STEP_MAGIC: &[u8; 4] = b"BGST";
pub(crate) const STEP_HEADER_BYTES: usize = 16;

/// Effective render mode recorded in the open frame trailer.
pub(crate) const MODE_CLASSIC: u8 = 0;
pub(crate) const MODE_MAP: u8 = 1;

/// Combine `vault_revision` and `tree_revision` into one stable 64-bit wire hash.
pub(crate) fn revision_hash(rev: GraphSnapshotRevision) -> u64 {
    let mut buf = [0u8; 32];
    buf[0..8].copy_from_slice(&rev.vault.note_revision.to_le_bytes());
    buf[8..16].copy_from_slice(&rev.vault.link_revision.to_le_bytes());
    buf[16..24].copy_from_slice(&rev.vault.asset_revision.to_le_bytes());
    buf[24..32].copy_from_slice(&rev.tree_revision.to_le_bytes());
    fnv1a_64(&buf)
}

pub(crate) fn lens_code(lens: GraphMapLens) -> u8 {
    match lens {
        GraphMapLens::Folders => 0,
        GraphMapLens::Tags => 1,
        GraphMapLens::Communities => 2,
    }
}

fn write_open_header(
    buf: &mut Vec<u8>,
    node_count: u32,
    edge_count: u32,
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    unchanged: bool,
    local_root_idx: i32,
) {
    buf.extend_from_slice(OPEN_MAGIC);
    buf.extend_from_slice(&OPEN_VERSION.to_le_bytes());
    buf.extend_from_slice(&node_count.to_le_bytes());
    buf.extend_from_slice(&edge_count.to_le_bytes());
    buf.extend_from_slice(&rev_hash.to_le_bytes());
    buf.extend_from_slice(&alpha.to_le_bytes());
    buf.push(u8::from(settled));
    buf.push(u8::from(unchanged));
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&local_root_idx.to_le_bytes());
    debug_assert_eq!(buf.len(), OPEN_HEADER_BYTES);
}

#[inline]
fn write_f32_slice(buf: &mut Vec<u8>, values: &[f32]) {
    buf.reserve(values.len() * 4);
    let (chunks, remainder) = values.as_chunks::<8>();
    for chunk in chunks {
        let mut out = [0u8; 32];
        for (i, &v) in chunk.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&v.to_le_bytes());
        }
        buf.extend_from_slice(&out);
    }
    for &v in remainder {
        buf.extend_from_slice(&v.to_le_bytes());
    }
}

#[inline]
fn write_u32_slice(buf: &mut Vec<u8>, values: &[u32]) {
    buf.reserve(values.len() * 4);
    let (chunks, remainder) = values.as_chunks::<8>();
    for chunk in chunks {
        let mut out = [0u8; 32];
        for (i, &v) in chunk.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&v.to_le_bytes());
        }
        buf.extend_from_slice(&out);
    }
    for &v in remainder {
        buf.extend_from_slice(&v.to_le_bytes());
    }
}

fn write_string(buf: &mut Vec<u8>, value: &str) {
    let len = value.len().min(u16::MAX as usize);
    buf.extend_from_slice(&(len as u16).to_le_bytes());
    buf.extend_from_slice(&value.as_bytes()[..len]);
}

fn write_paths(buf: &mut Vec<u8>, paths: &[String]) {
    for path in paths {
        write_string(buf, path);
    }
}

fn write_trailer_prefix(
    buf: &mut Vec<u8>,
    mode: u8,
    lens: GraphMapLens,
    visible_notes: u32,
) {
    buf.push(mode);
    buf.push(lens_code(lens));
    buf.extend_from_slice(&0u16.to_le_bytes());
    buf.extend_from_slice(&visible_notes.to_le_bytes());
}

/// Encode the compact `unchanged = 1` `BGS1` response containing only positions.
pub(crate) fn encode_open_unchanged(
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    local_root_idx: i32,
    positions: &[f32],
) -> Vec<u8> {
    let node_count = (positions.len() / 2) as u32;
    let mut buf = Vec::with_capacity(OPEN_HEADER_BYTES + positions.len() * 4);
    write_open_header(
        &mut buf,
        node_count,
        0,
        rev_hash,
        alpha,
        settled,
        true,
        local_root_idx,
    );
    write_f32_slice(&mut buf, positions);
    buf
}

/// Encode a full `unchanged = 0` `BGS1` Classic response with all typed arrays
/// 4-byte aligned plus the v2 mode trailer.
pub(crate) fn encode_open_full(
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    filtered: &FilteredGraph,
    positions: &[f32],
    lens: GraphMapLens,
) -> Vec<u8> {
    let node_count = filtered.paths.len();
    let edge_count = filtered.directed_edges.len();
    let path_bytes: usize = filtered.paths.iter().map(|p| 2 + p.len()).sum();
    let cap = OPEN_HEADER_BYTES + node_count * 22 + edge_count * 9 + path_bytes + 8;
    let mut buf = Vec::with_capacity(cap);
    let local_root_idx = filtered.local_root_idx.map_or(-1, |idx| idx as i32);

    write_open_header(
        &mut buf,
        node_count as u32,
        edge_count as u32,
        rev_hash,
        alpha,
        settled,
        false,
        local_root_idx,
    );
    write_f32_slice(&mut buf, &positions[..node_count * 2]);
    write_f32_slice(&mut buf, &filtered.sizes);
    write_f32_slice(&mut buf, &filtered.landmark_scores);
    write_u32_slice(&mut buf, &filtered.reveal_times);
    write_u32_slice(&mut buf, &filtered.clusters);
    buf.reserve(edge_count * 8);
    let (edge_chunks, edge_remainder) = filtered.directed_edges.as_chunks::<4>();
    for chunk in edge_chunks {
        let mut out = [0u8; 32];
        for (i, &(u, v)) in chunk.iter().enumerate() {
            out[i * 8..i * 8 + 4].copy_from_slice(&u.to_le_bytes());
            out[i * 8 + 4..i * 8 + 8].copy_from_slice(&v.to_le_bytes());
        }
        buf.extend_from_slice(&out);
    }
    for &(u, v) in edge_remainder {
        buf.extend_from_slice(&u.to_le_bytes());
        buf.extend_from_slice(&v.to_le_bytes());
    }
    buf.extend_from_slice(&filtered.color_group_indices);
    buf.extend_from_slice(&filtered.node_flags);
    buf.extend_from_slice(&filtered.edge_flags);
    write_paths(&mut buf, &filtered.paths);
    write_trailer_prefix(&mut buf, MODE_CLASSIC, lens, node_count as u32);
    buf
}

/// Encode a full `unchanged = 0` `BGS1` Map overview frame: areas are the
/// "nodes" and the backbone aggregate links are the "edges", followed by the
/// map manifest (visible-note count, link weights, and area metadata).
pub(crate) fn encode_open_full_map(
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    overview: &MapOverview,
    positions: &[f32],
    lens: GraphMapLens,
) -> Vec<u8> {
    let area_count = overview.areas.len();
    let edge_count = overview.links.len();
    let label_bytes: usize = overview.areas.iter().map(|a| 4 + a.label.len()).sum();
    let cap = OPEN_HEADER_BYTES + area_count * 22 + edge_count * 12 + label_bytes + 64;
    let mut buf = Vec::with_capacity(cap);

    write_open_header(
        &mut buf,
        area_count as u32,
        edge_count as u32,
        rev_hash,
        alpha,
        settled,
        false,
        -1,
    );
    write_f32_slice(&mut buf, &positions[..area_count * 2]);
    let sizes: Vec<f32> = overview.areas.iter().map(|a| a.size).collect();
    let landmarks: Vec<f32> = overview.areas.iter().map(|a| a.landmark).collect();
    write_f32_slice(&mut buf, &sizes);
    write_f32_slice(&mut buf, &landmarks);
    write_u32_slice(&mut buf, &vec![0u32; area_count]);
    // Area index as a stable synthetic cluster id.
    let clusters: Vec<u32> = (0..area_count as u32).collect();
    write_u32_slice(&mut buf, &clusters);
    let mut edges_u32 = Vec::with_capacity(edge_count * 2);
    for link in &overview.links {
        edges_u32.push(link.a);
        edges_u32.push(link.b);
    }
    write_u32_slice(&mut buf, &edges_u32);
    buf.extend(std::iter::repeat_n(255u8, area_count));
    buf.extend(std::iter::repeat_n(2u8, area_count)); // NODE_FLAG_FOLDER
    buf.extend(std::iter::repeat_n(0u8, edge_count));
    let labels: Vec<String> = overview.areas.iter().map(|a| a.label.clone()).collect();
    write_paths(&mut buf, &labels);
    write_trailer_prefix(&mut buf, MODE_MAP, lens, overview.visible_notes);
    buf.extend_from_slice(&(overview.links.len() as u32).to_le_bytes());
    let weights: Vec<u32> = overview.links.iter().map(|l| l.weight).collect();
    write_u32_slice(&mut buf, &weights);
    for area in &overview.areas {
        write_string(&mut buf, &area.key);
        write_string(&mut buf, &area.label);
        buf.extend_from_slice(&area.member_count.to_le_bytes());
        buf.push(area.provenance);
        buf.push(area.top_tags.len().min(u8::MAX as usize) as u8);
        for tag in &area.top_tags {
            write_string(&mut buf, tag);
        }
    }
    buf
}

/// Encode a `BGST` step frame carrying header metadata and flat `[x, y]` positions.
pub(crate) fn encode_step_response(
    node_count: u32,
    alpha: f32,
    settled: bool,
    positions: &[f32],
) -> Vec<u8> {
    let mut buf = Vec::with_capacity(STEP_HEADER_BYTES + positions.len() * 4);
    buf.extend_from_slice(STEP_MAGIC);
    buf.extend_from_slice(&node_count.to_le_bytes());
    buf.extend_from_slice(&alpha.to_le_bytes());
    buf.push(u8::from(settled));
    buf.extend_from_slice(&[0u8; 3]);
    debug_assert_eq!(buf.len(), STEP_HEADER_BYTES);
    write_f32_slice(&mut buf, &positions[..(node_count as usize) * 2]);
    buf
}
