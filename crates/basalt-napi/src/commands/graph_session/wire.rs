use std::mem::MaybeUninit;
use std::sync::Arc;

use crate::core::session::GraphSnapshotRevision;

use super::filter::FilteredGraph;
use super::seed::fnv1a_64;

pub(crate) const OPEN_MAGIC: &[u8; 4] = b"BGS1";
pub(crate) const OPEN_VERSION: u32 = 1;
pub(crate) const OPEN_HEADER_BYTES: usize = 36;

pub(crate) const STEP_MAGIC: &[u8; 4] = b"BGST";
pub(crate) const STEP_HEADER_BYTES: usize = 16;

/// Combine `vault_revision` and `tree_revision` into one stable 64-bit wire hash.
pub(crate) fn revision_hash(rev: GraphSnapshotRevision) -> u64 {
    let mut buf = [0u8; 32];
    buf[0..8].copy_from_slice(&rev.vault.note_revision.to_le_bytes());
    buf[8..16].copy_from_slice(&rev.vault.link_revision.to_le_bytes());
    buf[16..24].copy_from_slice(&rev.vault.asset_revision.to_le_bytes());
    buf[24..32].copy_from_slice(&rev.tree_revision.to_le_bytes());
    fnv1a_64(&buf)
}

/// Allocate the exact final frame directly inside an `Arc<[u8]>` so callers
/// never pay a `Vec<u8> → Arc<[u8]>` reallocation/copy.
fn alloc_frame(len: usize) -> Arc<[MaybeUninit<u8>]> {
    Arc::new_uninit_slice(len)
}

/// Borrow the uninitialized frame storage for the encode pass without
/// materializing `&mut [u8]` over uninitialized memory (which would be UB).
#[inline]
fn frame_bytes(frame: &mut Arc<[MaybeUninit<u8>]>) -> &mut [MaybeUninit<u8>] {
    Arc::get_mut(frame).expect("fresh wire frame is uniquely owned")
}

#[inline]
fn finish_frame(frame: Arc<[MaybeUninit<u8>]>, written: usize) -> Arc<[u8]> {
    assert_eq!(written, frame.len(), "wire frame length mismatch");
    // SAFETY: every byte in `0..written == frame.len()` was initialized via
    // sequential `write_bytes` calls (`MaybeUninit::write_copy_of_slice`).
    unsafe { frame.assume_init() }
}

#[inline]
fn write_bytes(dst: &mut [MaybeUninit<u8>], off: &mut usize, bytes: &[u8]) {
    let end = *off + bytes.len();
    dst[*off..end].write_copy_of_slice(bytes);
    *off = end;
}

#[inline]
fn write_u32_le(dst: &mut [MaybeUninit<u8>], off: &mut usize, value: u32) {
    write_bytes(dst, off, &value.to_le_bytes());
}

#[inline]
fn write_u16_le(dst: &mut [MaybeUninit<u8>], off: &mut usize, value: u16) {
    write_bytes(dst, off, &value.to_le_bytes());
}

#[inline]
fn write_f32_le(dst: &mut [MaybeUninit<u8>], off: &mut usize, value: f32) {
    write_bytes(dst, off, &value.to_le_bytes());
}

#[inline]
fn write_u64_le(dst: &mut [MaybeUninit<u8>], off: &mut usize, value: u64) {
    write_bytes(dst, off, &value.to_le_bytes());
}

#[cfg(target_endian = "little")]
#[inline]
fn write_f32_slice(dst: &mut [MaybeUninit<u8>], off: &mut usize, values: &[f32]) {
    let len = std::mem::size_of_val(values);
    // SAFETY: `f32` has no padding bytes and all bit patterns are valid `u8`.
    let bytes = unsafe { std::slice::from_raw_parts(values.as_ptr() as *const u8, len) };
    write_bytes(dst, off, bytes);
}

#[cfg(not(target_endian = "little"))]
#[inline]
fn write_f32_slice(dst: &mut [MaybeUninit<u8>], off: &mut usize, values: &[f32]) {
    for &v in values {
        write_f32_le(dst, off, v);
    }
}

#[cfg(target_endian = "little")]
#[inline]
fn write_u32_slice(dst: &mut [MaybeUninit<u8>], off: &mut usize, values: &[u32]) {
    let len = std::mem::size_of_val(values);
    // SAFETY: `u32` has no padding bytes and all bit patterns are valid `u8`.
    let bytes = unsafe { std::slice::from_raw_parts(values.as_ptr() as *const u8, len) };
    write_bytes(dst, off, bytes);
}

#[cfg(not(target_endian = "little"))]
#[inline]
fn write_u32_slice(dst: &mut [MaybeUninit<u8>], off: &mut usize, values: &[u32]) {
    for &v in values {
        write_u32_le(dst, off, v);
    }
}

/// Write `(u32, u32)` directed edges without assuming `#[repr(C)]` tuple layout.
#[inline]
fn write_edges(dst: &mut [MaybeUninit<u8>], off: &mut usize, edges: &[(u32, u32)]) {
    let (chunks, remainder) = edges.as_chunks::<4>();
    for chunk in chunks {
        let mut out = [0u8; 32];
        for (i, &(u, v)) in chunk.iter().enumerate() {
            out[i * 8..i * 8 + 4].copy_from_slice(&u.to_le_bytes());
            out[i * 8 + 4..i * 8 + 8].copy_from_slice(&v.to_le_bytes());
        }
        write_bytes(dst, off, &out);
    }
    for &(u, v) in remainder {
        write_u32_le(dst, off, u);
        write_u32_le(dst, off, v);
    }
}

struct OpenHeader {
    node_count: u32,
    edge_count: u32,
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    unchanged: bool,
    local_root_idx: i32,
}

fn write_open_header(dst: &mut [MaybeUninit<u8>], off: &mut usize, header: &OpenHeader) {
    write_bytes(dst, off, OPEN_MAGIC);
    write_u32_le(dst, off, OPEN_VERSION);
    write_u32_le(dst, off, header.node_count);
    write_u32_le(dst, off, header.edge_count);
    write_u64_le(dst, off, header.rev_hash);
    write_f32_le(dst, off, header.alpha);
    write_bytes(
        dst,
        off,
        &[u8::from(header.settled), u8::from(header.unchanged)],
    );
    write_u16_le(dst, off, 0);
    write_bytes(dst, off, &header.local_root_idx.to_le_bytes());
    debug_assert_eq!(*off, OPEN_HEADER_BYTES);
}

/// Encode the compact `unchanged = 1` `BGS1` response containing only positions.
pub(crate) fn encode_open_unchanged(
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    local_root_idx: i32,
    positions: &[f32],
) -> Arc<[u8]> {
    let node_count = (positions.len() / 2) as u32;
    let total = OPEN_HEADER_BYTES + positions.len() * 4;
    let mut frame = alloc_frame(total);
    let mut written = 0usize;
    {
        let dst = frame_bytes(&mut frame);
        write_open_header(
            dst,
            &mut written,
            &OpenHeader {
                node_count,
                edge_count: 0,
                rev_hash,
                alpha,
                settled,
                unchanged: true,
                local_root_idx,
            },
        );
        write_f32_slice(dst, &mut written, positions);
    }
    finish_frame(frame, written)
}

/// Encode a full `unchanged = 0` `BGS1` response with all typed arrays 4-byte aligned.
pub(crate) fn encode_open_full(
    rev_hash: u64,
    alpha: f32,
    settled: bool,
    filtered: &FilteredGraph,
    positions: &[f32],
) -> Arc<[u8]> {
    let node_count = filtered.paths.len();
    let edge_count = filtered.directed_edges.len();
    let path_bytes: usize = filtered
        .paths
        .iter()
        .map(|p| 2 + p.len().min(u16::MAX as usize))
        .sum();
    let total = OPEN_HEADER_BYTES
        + node_count * 2 * 4
        + node_count * 4 * 4
        + edge_count * 8
        + node_count * 2
        + edge_count
        + path_bytes;
    let mut frame = alloc_frame(total);
    let mut written = 0usize;
    {
        let dst = frame_bytes(&mut frame);
        let local_root_idx = filtered.local_root_idx.map_or(-1, |idx| idx as i32);
        write_open_header(
            dst,
            &mut written,
            &OpenHeader {
                node_count: node_count as u32,
                edge_count: edge_count as u32,
                rev_hash,
                alpha,
                settled,
                unchanged: false,
                local_root_idx,
            },
        );
        write_f32_slice(dst, &mut written, &positions[..node_count * 2]);
        write_f32_slice(dst, &mut written, &filtered.sizes);
        write_f32_slice(dst, &mut written, &filtered.landmark_scores);
        write_u32_slice(dst, &mut written, &filtered.reveal_times);
        write_u32_slice(dst, &mut written, &filtered.clusters);
        write_edges(dst, &mut written, &filtered.directed_edges);
        write_bytes(dst, &mut written, &filtered.color_group_indices);
        write_bytes(dst, &mut written, &filtered.node_flags);
        write_bytes(dst, &mut written, &filtered.edge_flags);
        for path in &filtered.paths {
            let len = path.len().min(u16::MAX as usize);
            write_u16_le(dst, &mut written, len as u16);
            write_bytes(dst, &mut written, &path.as_bytes()[..len]);
        }
    }
    finish_frame(frame, written)
}

/// Encode a `BGST` step frame carrying header metadata and flat `[x, y]` positions.
pub(crate) fn encode_step_response(
    node_count: u32,
    alpha: f32,
    settled: bool,
    positions: &[f32],
) -> Arc<[u8]> {
    let pos_count = (node_count as usize) * 2;
    let total = STEP_HEADER_BYTES + pos_count * 4;
    let mut frame = alloc_frame(total);
    let mut written = 0usize;
    {
        let dst = frame_bytes(&mut frame);
        write_bytes(dst, &mut written, STEP_MAGIC);
        write_u32_le(dst, &mut written, node_count);
        write_f32_le(dst, &mut written, alpha);
        write_bytes(dst, &mut written, &[u8::from(settled), 0, 0, 0]);
        debug_assert_eq!(written, STEP_HEADER_BYTES);
        write_f32_slice(dst, &mut written, &positions[..pos_count]);
    }
    finish_frame(frame, written)
}
