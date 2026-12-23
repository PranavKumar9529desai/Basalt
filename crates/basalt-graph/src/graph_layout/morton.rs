//! 32-bit Morton (Z-curve) spatial encoding and allocation-free LSD radix sort
//! for cache-coherent quadtree construction and Barnes-Hut traversal.

/// Spread the lower 16 bits of `v` into the even bit positions `0, 2, ..., 30`.
#[inline]
fn spread_bits_16(mut v: u32) -> u32 {
    v &= 0xFFFF;
    v = (v | (v << 8)) & 0x00FF_00FF;
    v = (v | (v << 4)) & 0x0F0F_0F0F;
    v = (v | (v << 2)) & 0x3333_3333;
    v = (v | (v << 1)) & 0x5555_5555;
    v
}

/// Encode `(x, y)` into a 32-bit Morton code quantized over
/// `[min_x, min_x + 65536 / inv_span] × [min_y, min_y + 65536 / inv_span]`.
///
/// Bit layout matches `quadtree::quadrant_index`: `y` sits in the odd bits
/// (MSB = bit 31 = south) and `x` sits in the even bits (bit 30 = east), so
/// `code >> 30` is Level-1 quadrant `q1` and `(code >> 28) & 3` is Level-2
/// quadrant `q2`.
#[inline]
pub(super) fn morton_code(x: f32, y: f32, min_x: f32, min_y: f32, inv_span: f32) -> u32 {
    let qx = ((x - min_x) * inv_span).clamp(0.0, 65_535.0) as u32;
    let qy = ((y - min_y) * inv_span).clamp(0.0, 65_535.0) as u32;
    (spread_bits_16(qy) << 1) | spread_bits_16(qx)
}

/// Allocation-free 4-pass 8-bit LSD radix sort of `(morton_code, body_idx)` pairs.
///
/// Reuses `scratch` as the ping-pong buffer and leaves the sorted result in `buf`.
pub(super) fn radix_sort_morton(buf: &mut Vec<(u32, u32)>, scratch: &mut Vec<(u32, u32)>) {
    let n = buf.len();
    if n <= 1 {
        return;
    }
    scratch.resize(n, (0, 0));
    let mut swapped = false;

    for shift in [0u32, 8, 16, 24] {
        let (src, dst) = if swapped {
            (scratch.as_slice(), buf.as_mut_slice())
        } else {
            (buf.as_slice(), scratch.as_mut_slice())
        };

        let mut counts = [0u32; 256];
        for &(code, _) in src {
            counts[((code >> shift) & 0xFF) as usize] += 1;
        }

        let mut sum = 0u32;
        let mut all_same = false;
        for c in &mut counts {
            if *c == n as u32 {
                all_same = true;
                break;
            }
            let prev = *c;
            *c = sum;
            sum += prev;
        }
        if all_same {
            continue;
        }

        for &pair in src {
            let bucket = ((pair.0 >> shift) & 0xFF) as usize;
            let at = counts[bucket] as usize;
            dst[at] = pair;
            counts[bucket] += 1;
        }
        swapped = !swapped;
    }

    if swapped {
        std::mem::swap(buf, scratch);
    }
}

/// Compute the 17 contiguous slice boundaries partitioning a Morton-sorted
/// `(code, body_idx)` slice into 16 Level-2 buckets (top 4 bits `code >> 28`).
pub(super) fn level2_boundaries(sorted: &[(u32, u32)]) -> [usize; 17] {
    let mut boundaries = [0usize; 17];
    for b in 0..16 {
        let start = boundaries[b];
        let rel = if b == 15 {
            sorted.len() - start
        } else {
            let next_prefix = (b as u32 + 1) << 28;
            sorted[start..].partition_point(|&(code, _)| code < next_prefix)
        };
        boundaries[b + 1] = start + rel;
    }
    boundaries
}
