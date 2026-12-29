//! Spatial quadtree for O(n log n) Barnes-Hut repulsion (ADR-043 §3 split of
//! force_graph.rs).
//!
//! Arena-based (`Vec<BuildQuad>`) partitioned across the 4 root quadrants so
//! native builds insert into disjoint 32-byte-node sub-arenas in parallel
//! with Rayon, then *compact into 4-wide SoA `Quad4` blocks* so that a parent's
//! four sibling children are evaluated together with auto-vectorized SIMD
//! opening/repulsion math.

/// Compact 32-byte temporary quadtree node used during spatial construction
/// (2 per 64B cache line). `sum_x` / `sum_y` store mass-weighted coordinates
/// (`m * x`, `m * y`) to avoid a floating-point division at every level.
#[repr(C)]
#[derive(Clone, Copy)]
struct BuildQuad {
    mass: f32,
    sum_x: f32,
    sum_y: f32,
    /// Occupant body index, or -1 for an empty/internal node.
    body: i32,
    /// Child indices into the owning sub-arena, quadrant order NW, NE, SW, SE; -1 = none.
    children: [i32; 4],
}

/// Compact 32-byte temporary Barnes-Hut quad node emitted by the parallel
/// compaction phase before transposing into SoA `Quad4` blocks.
#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct QuadHot {
    pub com_x: f32,
    pub com_y: f32,
    pub mass: f32,
    pub size2_theta2: f32,
    pub body: i32,
    pub first_child: u32,
    pub child_count: u8,
    pub _pad: [u8; 7],
}

/// SoA block holding the four sibling quadrant children of one internal node.
/// All lanes share the same cell size, so `size2_theta2` is stored once.
/// Traversal reads `com_x[0..4]`, `com_y[0..4]`, `mass[0..4]` as contiguous
/// 4-wide vectors (SSE/AVX2/NEON auto-vectorization).
#[repr(C, align(16))]
#[derive(Clone, Copy)]
pub(super) struct Quad4 {
    pub com_x: [f32; 4],
    pub com_y: [f32; 4],
    pub mass: [f32; 4],
    pub body: [i32; 4],
    /// Block index of each lane's own children, or `NO_BLOCK` for a leaf/empty lane.
    pub children_block: [u32; 4],
    pub size2_theta2: f32,
    /// Number of active sibling lanes packed densely in `0..child_count`.
    pub child_count: u8,
    pub _pad: [u8; 11],
}

const EMPTY: i32 = -1;
const NO_BLOCK: u32 = u32::MAX;
const MAX_DEPTH: u32 = 24;
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_BUILD_THRESHOLD: usize = 512;
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_REORDER_THRESHOLD: usize = 256;

/// d3-force `forceManyBody().distanceMin(30)`: the inverse-square denominator
/// stops shrinking below 30 world units.
pub(super) const DISTANCE_MIN_SQUARED: f32 = 900.0;

/// Traversal stack capacity (ADR-0140 decision 33). A node whose children do
/// not fit is dropped from that body's force sum and counted — never silently.
pub(super) const BH_STACK_CAPACITY: usize = 256;

const EMPTY_QUAD4: Quad4 = Quad4 {
    com_x: [0.0; 4],
    com_y: [0.0; 4],
    mass: [0.0; 4],
    body: [EMPTY; 4],
    children_block: [NO_BLOCK; 4],
    size2_theta2: 0.0,
    child_count: 0,
    _pad: [0; 11],
};

#[derive(Clone, Copy)]
struct RootNode {
    com_x: f32,
    com_y: f32,
    mass: f32,
    size2_theta2: f32,
    body: i32,
    children_block: u32,
}

const EMPTY_ROOT: RootNode = RootNode {
    com_x: 0.0,
    com_y: 0.0,
    mass: 0.0,
    size2_theta2: 0.0,
    body: EMPTY,
    children_block: NO_BLOCK,
};

/// Barnes-Hut quadtree over a body arena. On native targets with >= 512 bodies,
/// bodies are Morton-sorted (Z-curve) and built/compacted in parallel across 16
/// Level-2 sub-arenas before assembling into SoA `Quad4` blocks.
pub(super) struct QuadTree {
    root_cx: f32,
    root_cy: f32,
    root_half: f32,
    /// Finite bounding box `(min_x, min_y, max_x, max_y)` from `begin_build`.
    bounds: Option<(f32, f32, f32, f32)>,
    /// Root aggregate + its children block.
    root: RootNode,
    /// Per-root-quadrant body index buckets (small graphs / wasm32 / fallback).
    sub_buckets: [Vec<u32>; 4],
    /// Disjoint temporary sub-arenas for small graphs / wasm32 (NW, NE, SW, SE).
    sub_arenas: [Vec<BuildQuad>; 4],
    /// Compact BFS-layout scratch emitted by the compaction phase before the
    /// SoA `Quad4` transpose.
    quads: Vec<QuadHot>,
    /// Per-node `QuadHot` index -> owning `Quad4` block index scratch.
    block_of_node: Vec<u32>,
    /// SoA 4-wide child blocks traversed during Barnes-Hut force calculation.
    quad4s: Vec<Quad4>,
    /// Reusable BFS traversal queue packing `(quadrant << 30) | local_idx`.
    /// Only allocated by the fallback reorder path.
    order: Vec<u32>,
    /// Morton-sorted body indices populated during the native 16-way parallel build.
    #[cfg(not(target_arch = "wasm32"))]
    morton_order: Vec<u32>,
    /// Reusable `(morton_code, body_idx)` buffer for radix sort on native.
    #[cfg(not(target_arch = "wasm32"))]
    morton_pairs: Vec<(u32, u32)>,
    /// Reusable ping-pong scratch buffer for radix sort on native.
    #[cfg(not(target_arch = "wasm32"))]
    morton_scratch: Vec<(u32, u32)>,
    /// Reusable per-chunk histograms for the parallel Morton radix sort.
    #[cfg(not(target_arch = "wasm32"))]
    radix_hist: Vec<[u32; 256]>,
    /// Disjoint Level-2 sub-arenas built in parallel (16 = 4×4 spatial grid).
    #[cfg(not(target_arch = "wasm32"))]
    sub_arenas16: [Vec<BuildQuad>; 16],
    /// Reusable per-Level-2-bucket BFS output buffers for parallel compaction.
    #[cfg(not(target_arch = "wasm32"))]
    sub_quads16: [Vec<QuadHot>; 16],
    /// Reusable per-Level-2-bucket BFS queues for parallel compaction.
    #[cfg(not(target_arch = "wasm32"))]
    sub_orders16: [Vec<u32>; 16],
    /// Contiguous range tracking so `insert_range` is O(1) on native.
    #[cfg(not(target_arch = "wasm32"))]
    inserted_end: usize,
    #[cfg(not(target_arch = "wasm32"))]
    contiguous_range: bool,
    /// Cumulative subtrees dropped at the traversal stack bound. Atomic
    /// interior mutability keeps `repulsion_at(&self)` `Sync`, allocation-free,
    /// and safe to call from Rayon workers in parallel.
    drops: std::sync::atomic::AtomicU64,
}

impl QuadTree {
    /// Scratch buffers sized for `n` bodies. Fallback 4-way arenas are lazily
    /// allocated only when a non-Morton build actually runs.
    pub(super) fn with_capacity(n: usize) -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        let uses_morton16 = n >= PARALLEL_BUILD_THRESHOLD;
        #[cfg(not(target_arch = "wasm32"))]
        let q16_cap = (n / 8).max(16);
        #[cfg(not(target_arch = "wasm32"))]
        let fallback_cap = if uses_morton16 { 0 } else { (n / 4).max(16) };
        Self {
            root_cx: 0.0,
            root_cy: 0.0,
            root_half: 1.0,
            bounds: None,
            root: EMPTY_ROOT,
            #[cfg(not(target_arch = "wasm32"))]
            sub_buckets: std::array::from_fn(|_| {
                if uses_morton16 {
                    Vec::new()
                } else {
                    Vec::with_capacity(fallback_cap)
                }
            }),
            #[cfg(target_arch = "wasm32")]
            sub_buckets: std::array::from_fn(|_| Vec::with_capacity((n / 4).max(16))),
            #[cfg(not(target_arch = "wasm32"))]
            sub_arenas: std::array::from_fn(|_| {
                if uses_morton16 {
                    Vec::new()
                } else {
                    Vec::with_capacity(fallback_cap)
                }
            }),
            #[cfg(target_arch = "wasm32")]
            sub_arenas: std::array::from_fn(|_| Vec::with_capacity((n / 4).max(16))),
            quads: Vec::with_capacity(n * 2),
            block_of_node: Vec::with_capacity(n * 2),
            quad4s: Vec::with_capacity(n),
            order: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            morton_order: Vec::with_capacity(n),
            #[cfg(not(target_arch = "wasm32"))]
            morton_pairs: Vec::with_capacity(n),
            #[cfg(not(target_arch = "wasm32"))]
            morton_scratch: Vec::with_capacity(n),
            #[cfg(not(target_arch = "wasm32"))]
            radix_hist: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            sub_arenas16: std::array::from_fn(|_| {
                if uses_morton16 {
                    Vec::with_capacity(q16_cap)
                } else {
                    Vec::new()
                }
            }),
            #[cfg(not(target_arch = "wasm32"))]
            sub_quads16: std::array::from_fn(|_| {
                if uses_morton16 {
                    Vec::with_capacity(q16_cap)
                } else {
                    Vec::new()
                }
            }),
            #[cfg(not(target_arch = "wasm32"))]
            sub_orders16: std::array::from_fn(|_| {
                if uses_morton16 {
                    Vec::with_capacity(q16_cap)
                } else {
                    Vec::new()
                }
            }),
            #[cfg(not(target_arch = "wasm32"))]
            inserted_end: 0,
            #[cfg(not(target_arch = "wasm32"))]
            contiguous_range: true,
            drops: std::sync::atomic::AtomicU64::new(0),
        }
    }

    /// Finite bounding box `(min_x, min_y, max_x, max_y)` computed in `begin_build`.
    #[inline]
    pub(super) fn bounds(&self) -> Option<(f32, f32, f32, f32)> {
        self.bounds
    }

    /// Morton-sorted body indices from the most recent parallel native build.
    /// Empty on `wasm32`, small graphs (`< 512`), or non-Morton fallback builds.
    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub(super) fn morton_order(&self) -> &[u32] {
        &self.morton_order
    }

    /// Approximate heap bytes held by the lazily allocated 4-way fallback
    /// arenas (0 on native Morton builds).
    #[cfg(test)]
    pub(super) fn fallback_arena_bytes(&self) -> usize {
        let buckets: usize = self
            .sub_buckets
            .iter()
            .map(|v| v.capacity() * std::mem::size_of::<u32>())
            .sum();
        let arenas: usize = self
            .sub_arenas
            .iter()
            .map(|v| v.capacity() * std::mem::size_of::<BuildQuad>())
            .sum();
        buckets + arenas
    }

    /// Phase 1 of a split build: clear sub-buckets and compute root bounds.
    pub(super) fn begin_build(&mut self, px: &[f32], py: &[f32]) {
        for b in &mut self.sub_buckets {
            b.clear();
        }
        for a in &mut self.sub_arenas {
            a.clear();
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.morton_order.clear();
            self.inserted_end = 0;
            self.contiguous_range = true;
        }
        let n = px.len().min(py.len());
        if n == 0 {
            self.quads.clear();
            self.quad4s.clear();
            self.root = EMPTY_ROOT;
            self.bounds = None;
            return;
        }

        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for i in 0..n {
            let x = px[i];
            let y = py[i];
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
        if min_x.is_finite() && min_y.is_finite() && max_x.is_finite() && max_y.is_finite() {
            self.bounds = Some((min_x, min_y, max_x, max_y));
        } else {
            self.bounds = None;
        }
        self.root_half = ((max_x - min_x).max(max_y - min_y) * 0.5 + 1.0).max(1.0);
        self.root_cx = (min_x + max_x) * 0.5;
        self.root_cy = (min_y + max_y) * 0.5;
    }

    /// Phase 2 of a split build: partition bodies in `range` into the 4 root
    /// quadrants (or record contiguous range on native for Morton sorting).
    pub(super) fn insert_range(
        &mut self,
        px: &[f32],
        py: &[f32],
        _mass: &[f32],
        start: usize,
        end: usize,
    ) {
        let clamped_end = end.min(px.len().min(py.len()));
        if start >= clamped_end {
            return;
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            if self.contiguous_range && start == self.inserted_end {
                self.inserted_end = clamped_end;
                return;
            }
            if self.contiguous_range {
                let prev_end = self.inserted_end;
                self.contiguous_range = false;
                self.push_into_sub_buckets(px, py, 0, prev_end);
            }
        }
        self.push_into_sub_buckets(px, py, start, clamped_end);
    }

    #[inline]
    fn push_into_sub_buckets(&mut self, px: &[f32], py: &[f32], start: usize, end: usize) {
        let rcx = self.root_cx;
        let rcy = self.root_cy;
        for i in start..end {
            let x = px[i];
            let y = py[i];
            let q = ((y >= rcy) as usize) << 1 | ((x >= rcx) as usize);
            self.sub_buckets[q].push(i as u32);
        }
    }

    /// Phase 3 of a split build: Morton-sort and build 16 Level-2 sub-arenas in
    /// parallel on native when `total_bodies >= 512`; otherwise build the 4 root
    /// quadrant sub-arenas, BFS-reorder, and transpose into SoA `Quad4` blocks.
    pub(super) fn finish_build(&mut self, theta2: f32, px: &[f32], py: &[f32], mass: &[f32]) {
        #[cfg(not(target_arch = "wasm32"))]
        if self.contiguous_range {
            let total_bodies = self.inserted_end;
            if total_bodies == 0 {
                self.quads.clear();
                self.quad4s.clear();
                self.root = EMPTY_ROOT;
                return;
            }
            if total_bodies >= PARALLEL_BUILD_THRESHOLD {
                self.finish_build_morton16(theta2, px, py, mass, total_bodies);
                return;
            }
            self.push_into_sub_buckets(px, py, 0, total_bodies);
        }

        let total_bodies: usize = self.sub_buckets.iter().map(Vec::len).sum();
        if total_bodies == 0 {
            self.quads.clear();
            self.quad4s.clear();
            self.root = EMPTY_ROOT;
            return;
        }
        let root_half = self.root_half;
        let child_half = root_half * 0.5;
        let centers = [
            (self.root_cx - child_half, self.root_cy - child_half), // NW
            (self.root_cx + child_half, self.root_cy - child_half), // NE
            (self.root_cx - child_half, self.root_cy + child_half), // SW
            (self.root_cx + child_half, self.root_cy + child_half), // SE
        ];

        for q in 0..4 {
            build_sub_arena_at_depth(
                &mut self.sub_arenas[q],
                &self.sub_buckets[q],
                px,
                py,
                mass,
                centers[q].0,
                centers[q].1,
                child_half,
                1,
            );
        }

        #[cfg(not(target_arch = "wasm32"))]
        if total_bodies >= PARALLEL_REORDER_THRESHOLD {
            self.reorder_tree_parallel(theta2);
            self.transpose_to_quad4();
            return;
        }
        self.reorder_tree(theta2);
        self.transpose_to_quad4();
    }

    /// Native 16-way Morton-ordered parallel quadtree build and BFS compaction.
    #[cfg(not(target_arch = "wasm32"))]
    fn finish_build_morton16(
        &mut self,
        theta2: f32,
        px: &[f32],
        py: &[f32],
        mass: &[f32],
        total_bodies: usize,
    ) {
        use super::morton::{level2_boundaries, morton_code, radix_sort_morton};
        use rayon::prelude::*;

        let root_cx = self.root_cx;
        let root_cy = self.root_cy;
        let root_half = self.root_half;
        let min_x = root_cx - root_half;
        let min_y = root_cy - root_half;
        let inv_span = 65_536.0 / (2.0 * root_half);

        // 1. Compute 32-bit Morton codes in parallel.
        self.morton_pairs.resize(total_bodies, (0, 0));
        self.morton_pairs
            .par_iter_mut()
            .enumerate()
            .for_each(|(i, slot)| {
                let code = morton_code(px[i], py[i], min_x, min_y, inv_span);
                *slot = (code, i as u32);
            });

        // 2. 4-pass 8-bit LSD radix sort into reusable ping-pong buffers.
        radix_sort_morton(
            &mut self.morton_pairs,
            &mut self.morton_scratch,
            &mut self.radix_hist,
        );

        // 3. Extract sorted body indices for cache-coherent Barnes-Hut traversal.
        self.morton_order.clear();
        self.morton_order
            .extend(self.morton_pairs.iter().map(|&(_, bi)| bi));
        let boundaries = level2_boundaries(&self.morton_pairs);

        // 4. Build all 16 Level-2 sub-arenas in parallel.
        let l1_half = root_half * 0.5;
        let l2_half = root_half * 0.25;
        let l1_centers = [
            (root_cx - l1_half, root_cy - l1_half),
            (root_cx + l1_half, root_cy - l1_half),
            (root_cx - l1_half, root_cy + l1_half),
            (root_cx + l1_half, root_cy + l1_half),
        ];
        let mut l2_centers = [(0.0f32, 0.0f32); 16];
        for q1 in 0..4 {
            let (cx1, cy1) = l1_centers[q1];
            for q2 in 0..4 {
                l2_centers[q1 * 4 + q2] = child_center(cx1, cy1, l2_half, q2);
            }
        }

        let morton_order = &self.morton_order;
        self.sub_arenas16
            .par_iter_mut()
            .enumerate()
            .for_each(|(b, arena)| {
                arena.clear();
                let slice = &morton_order[boundaries[b]..boundaries[b + 1]];
                if !slice.is_empty() {
                    let (cx, cy) = l2_centers[b];
                    build_sub_arena_at_depth(arena, slice, px, py, mass, cx, cy, l2_half, 2);
                }
            });

        // 5. Compact all 16 Level-2 sub-arena descendants in parallel.
        let inv_theta2 = 1.0 / theta2;
        let sub_arenas16 = &self.sub_arenas16;
        let sub_orders16 = &mut self.sub_orders16;
        self.sub_quads16
            .par_iter_mut()
            .zip(sub_orders16.par_iter_mut())
            .enumerate()
            .for_each(|(b, (out, order))| {
                compact_sub_arena_descendants(out, order, &sub_arenas16[b], l2_half, inv_theta2);
            });

        // 6. Assemble root (idx 0) + active Level-1 nodes + active Level-2 nodes.
        let l1_size = 2.0 * l1_half;
        let l1_size2_theta2 = l1_size * l1_size * inv_theta2;
        let l2_size = 2.0 * l2_half;
        let l2_size2_theta2 = l2_size * l2_size * inv_theta2;
        let root_size = 2.0 * root_half;

        let mut root_mass = 0.0f32;
        let mut root_sx = 0.0f32;
        let mut root_sy = 0.0f32;
        let mut root_children = 0u8;
        let mut active_l1 = [0usize; 4];
        let mut l1_mass = [0.0f32; 4];
        let mut l1_sx = [0.0f32; 4];
        let mut l1_sy = [0.0f32; 4];
        let mut l1_child_count = [0u8; 4];
        let mut active_l2 = [[0usize; 4]; 4];
        let mut total_l2 = 0usize;
        let mut total_desc = 0usize;

        for q1 in 0..4 {
            let mut count = 0u8;
            for q2 in 0..4 {
                let b = q1 * 4 + q2;
                if let Some(&top) = self.sub_arenas16[b].first() {
                    l1_mass[q1] += top.mass;
                    l1_sx[q1] += top.sum_x;
                    l1_sy[q1] += top.sum_y;
                    active_l2[q1][count as usize] = b;
                    count += 1;
                    total_l2 += 1;
                    total_desc += self.sub_quads16[b].len();
                }
            }
            if count > 0 {
                l1_child_count[q1] = count;
                root_mass += l1_mass[q1];
                root_sx += l1_sx[q1];
                root_sy += l1_sy[q1];
                active_l1[root_children as usize] = q1;
                root_children += 1;
            }
        }

        let header_len = 1 + root_children as usize + total_l2;
        let total_nodes = header_len + total_desc;
        if self.quads.len() < total_nodes {
            let zero_qh = QuadHot {
                com_x: 0.0,
                com_y: 0.0,
                mass: 0.0,
                size2_theta2: 0.0,
                body: EMPTY,
                first_child: 0,
                child_count: 0,
                _pad: [0; 7],
            };
            self.quads.resize(total_nodes, zero_qh);
        } else {
            self.quads.truncate(total_nodes);
        }

        // Write root at index 0.
        let root_inv_m = if root_mass > 0.0 {
            1.0 / root_mass
        } else {
            0.0
        };
        self.quads[0] = QuadHot {
            com_x: root_sx * root_inv_m,
            com_y: root_sy * root_inv_m,
            mass: root_mass,
            size2_theta2: root_size * root_size * inv_theta2,
            body: EMPTY,
            first_child: 1,
            child_count: root_children,
            _pad: [0; 7],
        };

        // Write Level-1 nodes at 1..=root_children and Level-2 nodes right after.
        let mut l2_cursor = (1 + root_children as usize) as u32;
        let mut desc_cursor = header_len as u32;
        let mut base_offsets = [0u32; 16];

        for (i1, &q1) in active_l1[..root_children as usize].iter().enumerate() {
            let l1_first_child = l2_cursor;
            let l1_cnt = l1_child_count[q1];
            let inv_m1 = if l1_mass[q1] > 0.0 {
                1.0 / l1_mass[q1]
            } else {
                0.0
            };
            self.quads[1 + i1] = QuadHot {
                com_x: l1_sx[q1] * inv_m1,
                com_y: l1_sy[q1] * inv_m1,
                mass: l1_mass[q1],
                size2_theta2: l1_size2_theta2,
                body: EMPTY,
                first_child: l1_first_child,
                child_count: l1_cnt,
                _pad: [0; 7],
            };

            for &b in &active_l2[q1][..l1_cnt as usize] {
                let top = self.sub_arenas16[b][0];
                let mut child_count = 0u8;
                for &c in &top.children {
                    if c != EMPTY {
                        child_count += 1;
                    }
                }
                let base = desc_cursor;
                base_offsets[b] = base;
                desc_cursor += self.sub_quads16[b].len() as u32;

                let inv_m2 = if top.mass > 0.0 { 1.0 / top.mass } else { 0.0 };
                self.quads[l2_cursor as usize] = QuadHot {
                    com_x: top.sum_x * inv_m2,
                    com_y: top.sum_y * inv_m2,
                    mass: top.mass,
                    size2_theta2: l2_size2_theta2,
                    body: top.body,
                    first_child: base,
                    child_count,
                    _pad: [0; 7],
                };
                l2_cursor += 1;
            }
        }

        // 7. Parallel offset-adjusted copy of all 16 descendant slices into `self.quads`.
        let mut jobs: [Option<&mut [QuadHot]>; 16] = std::array::from_fn(|_| None);
        let mut rem = &mut self.quads[header_len..];
        for &q1 in &active_l1[..root_children as usize] {
            for &b in &active_l2[q1][..l1_child_count[q1] as usize] {
                let src_len = self.sub_quads16[b].len();
                if src_len == 0 {
                    continue;
                }
                let (dst, rest) = rem.split_at_mut(src_len);
                rem = rest;
                jobs[b] = Some(dst);
            }
        }
        let sub_quads16 = &self.sub_quads16;
        jobs.into_par_iter().enumerate().for_each(|(b, job)| {
            let Some(dst) = job else { return };
            let src = sub_quads16[b].as_slice();
            let base = base_offsets[b];
            for (d, &qh) in dst.iter_mut().zip(src.iter()) {
                let offset = if qh.child_count > 0 { base } else { 0 };
                *d = QuadHot {
                    first_child: qh.first_child + offset,
                    ..qh
                };
            }
        });
        self.transpose_to_quad4();
    }

    /// Parallel BFS compaction across the 4 disjoint root quadrant sub-arenas.
    #[cfg(not(target_arch = "wasm32"))]
    fn reorder_tree_parallel(&mut self, theta2: f32) {
        use rayon::prelude::*;

        let total_nodes: usize = 1 + self.sub_arenas.iter().map(Vec::len).sum::<usize>();
        let inv_theta2 = 1.0 / theta2;
        let top_half = self.root_half * 0.5;
        let top_size = 2.0 * top_half;
        let top_size2_theta2 = top_size * top_size * inv_theta2;

        let sub_arenas = &self.sub_arenas;
        let sub_orders = &mut self.sub_orders16[..4];
        self.sub_quads16[..4]
            .par_iter_mut()
            .zip(sub_orders.par_iter_mut())
            .enumerate()
            .for_each(|(q, (out, order))| {
                compact_sub_arena_descendants(out, order, &sub_arenas[q], top_half, inv_theta2);
            });

        let mut root_mass = 0.0f32;
        let mut root_sx = 0.0f32;
        let mut root_sy = 0.0f32;
        let mut root_children = 0u8;
        let mut active_quads = [0usize; 4];
        for (q, arena) in self.sub_arenas.iter().enumerate() {
            if let Some(&top) = arena.first() {
                root_mass += top.mass;
                root_sx += top.sum_x;
                root_sy += top.sum_y;
                active_quads[root_children as usize] = q;
                root_children += 1;
            }
        }

        let root_inv_m = if root_mass > 0.0 {
            1.0 / root_mass
        } else {
            0.0
        };
        let root_size = 2.0 * self.root_half;
        self.quads.clear();
        self.quads.reserve(total_nodes);
        self.quads.push(QuadHot {
            com_x: root_sx * root_inv_m,
            com_y: root_sy * root_inv_m,
            mass: root_mass,
            size2_theta2: root_size * root_size * inv_theta2,
            body: EMPTY,
            first_child: 1,
            child_count: root_children,
            _pad: [0; 7],
        });

        let mut base_offsets = [0u32; 4];
        let mut cursor = (1 + root_children as usize) as u32;
        for &q in &active_quads[..root_children as usize] {
            let top = self.sub_arenas[q][0];
            let mut child_count = 0u8;
            for &c in &top.children {
                if c != EMPTY {
                    child_count += 1;
                }
            }
            let base = cursor;
            base_offsets[q] = base;
            cursor += self.sub_quads16[q].len() as u32;

            let inv_m = if top.mass > 0.0 { 1.0 / top.mass } else { 0.0 };
            self.quads.push(QuadHot {
                com_x: top.sum_x * inv_m,
                com_y: top.sum_y * inv_m,
                mass: top.mass,
                size2_theta2: top_size2_theta2,
                body: top.body,
                first_child: base,
                child_count,
                _pad: [0; 7],
            });
        }

        for &q in &active_quads[..root_children as usize] {
            let base = base_offsets[q];
            let out = &self.sub_quads16[q];
            self.quads.extend(out.iter().map(|&qh| {
                let offset = if qh.child_count > 0 { base } else { 0 };
                QuadHot {
                    first_child: qh.first_child + offset,
                    ..qh
                }
            }));
        }
    }

    /// Reorder the 4 sub-arenas into one compact BFS layout in a single pass.
    fn reorder_tree(&mut self, theta2: f32) {
        let total_nodes: usize = 1 + self.sub_arenas.iter().map(Vec::len).sum::<usize>();
        self.quads.clear();
        self.quads.reserve(total_nodes);
        self.order.clear();
        self.order.reserve(total_nodes);

        let mut root_mass = 0.0f32;
        let mut root_sx = 0.0f32;
        let mut root_sy = 0.0f32;
        let mut root_children = 0u8;
        for q in 0..4u32 {
            if let Some(&top) = self.sub_arenas[q as usize].first() {
                root_mass += top.mass;
                root_sx += top.sum_x;
                root_sy += top.sum_y;
                self.order.push(q << 30);
                root_children += 1;
            }
        }
        let inv_theta2 = 1.0 / theta2;
        let root_inv_m = if root_mass > 0.0 {
            1.0 / root_mass
        } else {
            0.0
        };
        let root_size = 2.0 * self.root_half;
        self.quads.push(QuadHot {
            com_x: root_sx * root_inv_m,
            com_y: root_sy * root_inv_m,
            mass: root_mass,
            size2_theta2: root_size * root_size * inv_theta2,
            body: EMPTY,
            first_child: 1,
            child_count: root_children,
            _pad: [0; 7],
        });

        let mut head = 0usize;
        let mut level_end = self.order.len();
        let mut half = self.root_half * 0.5;
        while head < self.order.len() {
            if head == level_end {
                half *= 0.5;
                level_end = self.order.len();
            }
            let packed = self.order[head];
            head += 1;
            let q_idx = (packed >> 30) as usize;
            let local = (packed & 0x3FFF_FFFF) as usize;
            let bq = self.sub_arenas[q_idx][local];

            let first_child = (self.order.len() + 1) as u32;
            let mut child_count = 0u8;
            let q_bits = (q_idx as u32) << 30;
            for &c in &bq.children {
                if c != EMPTY {
                    self.order.push(q_bits | (c as u32));
                    child_count += 1;
                }
            }

            let inv_m = if bq.mass > 0.0 { 1.0 / bq.mass } else { 0.0 };
            let size = 2.0 * half;
            self.quads.push(QuadHot {
                com_x: bq.sum_x * inv_m,
                com_y: bq.sum_y * inv_m,
                mass: bq.mass,
                size2_theta2: size * size * inv_theta2,
                body: bq.body,
                first_child,
                child_count,
                _pad: [0; 7],
            });
        }
    }

    /// Transpose the compact BFS `QuadHot` slice into SoA `Quad4` child blocks
    /// (4 sibling children per block) for 4-wide SIMD traversal.
    fn transpose_to_quad4(&mut self) {
        let n_nodes = self.quads.len();
        if n_nodes == 0 {
            self.root = EMPTY_ROOT;
            self.quad4s.clear();
            return;
        }
        let quads = &self.quads;
        self.block_of_node.clear();
        self.block_of_node.resize(n_nodes, NO_BLOCK);
        let mut num_blocks = 0u32;
        for (i, q) in quads.iter().enumerate() {
            if q.child_count > 0 {
                self.block_of_node[i] = num_blocks;
                num_blocks += 1;
            }
        }
        self.quad4s.clear();
        self.quad4s.resize(num_blocks as usize, EMPTY_QUAD4);
        for (i, q) in quads.iter().enumerate() {
            if q.child_count == 0 {
                continue;
            }
            let b = self.block_of_node[i];
            if b == NO_BLOCK {
                continue;
            }
            let start = q.first_child as usize;
            let mut block = EMPTY_QUAD4;
            let count = q.child_count as usize;
            block.child_count = q.child_count;
            if count > 0 {
                block.size2_theta2 = quads[start].size2_theta2;
            }
            for lane in 0..count.min(4) {
                let child = quads[start + lane];
                block.com_x[lane] = child.com_x;
                block.com_y[lane] = child.com_y;
                block.mass[lane] = child.mass;
                block.body[lane] = child.body;
                block.children_block[lane] = if child.child_count > 0 {
                    self.block_of_node[start + lane]
                } else {
                    NO_BLOCK
                };
            }
            self.quad4s[b as usize] = block;
        }
        let root_q = quads[0];
        self.root = RootNode {
            com_x: root_q.com_x,
            com_y: root_q.com_y,
            mass: root_q.mass,
            size2_theta2: root_q.size2_theta2,
            body: root_q.body,
            children_block: if root_q.child_count > 0 {
                self.block_of_node[0]
            } else {
                NO_BLOCK
            },
        };
    }

    /// Cumulative count of subtrees dropped at the stack bound since creation
    /// (or the last `reset_drops`). Exposed so tests and the WASM verify
    /// harness can assert the bound is never hit silently (ADR-0140 §33).
    pub(super) fn drops(&self) -> u64 {
        self.drops.load(std::sync::atomic::Ordering::Relaxed)
    }

    pub(super) fn reset_drops(&self) {
        self.drops.store(0, std::sync::atomic::Ordering::Relaxed);
    }

    /// Barnes-Hut repulsion acceleration on body `bi` at `(xi, yi)`.
    ///
    /// Takes `&self` and uses an inline stack (`BH_STACK_CAPACITY` entries) of
    /// `Quad4` block indices — zero heap allocation and completely re-entrant.
    #[inline]
    pub(super) fn repulsion_at(&self, bi: u32, xi: f32, yi: f32, repulsion: f32) -> (f32, f32) {
        let mut fx = 0.0f32;
        let mut fy = 0.0f32;
        if self.root.mass == 0.0 {
            return (fx, fy);
        }
        let bi_i = bi as i32;
        let mut stack = [0u32; BH_STACK_CAPACITY];
        let mut stack_top = 0usize;

        // Evaluate the root aggregate first.
        if self.root.body != bi_i {
            let dx = xi - self.root.com_x;
            let dy = yi - self.root.com_y;
            let dist2 = dx * dx + dy * dy + 1e-6;
            let is_leaf = self.root.body >= 0;
            if is_leaf || self.root.size2_theta2 < dist2 {
                let l = if dist2 < DISTANCE_MIN_SQUARED {
                    (DISTANCE_MIN_SQUARED * dist2).sqrt()
                } else {
                    dist2
                };
                let inv = repulsion * self.root.mass / l;
                fx += inv * dx;
                fy += inv * dy;
            } else if self.root.children_block != NO_BLOCK {
                stack[0] = self.root.children_block;
                stack_top = 1;
            }
        }

        let mut fx4 = [0.0f32; 4];
        let mut fy4 = [0.0f32; 4];
        while stack_top > 0 {
            stack_top -= 1;
            let block = &self.quad4s[stack[stack_top] as usize];
            let com_x = block.com_x;
            let com_y = block.com_y;
            let mass = block.mass;
            let body = block.body;
            let theta2 = block.size2_theta2;
            let mut open_mask = 0u8;
            let count = block.child_count as usize;
            if count == 4 {
                // Full sibling block: fixed 4-lane SoA loop auto-vectorizes
                // cleanly (SSE/AVX2/NEON).
                for lane in 0..4 {
                    let m = mass[lane];
                    let dx = xi - com_x[lane];
                    let dy = yi - com_y[lane];
                    let dist2 = dx * dx + dy * dy + 1e-6;
                    let is_leaf = body[lane] >= 0;
                    let valid = m > 0.0 && body[lane] != bi_i;
                    let accept = valid && (is_leaf || theta2 < dist2);
                    let inv = if accept {
                        let l = if dist2 < DISTANCE_MIN_SQUARED {
                            (DISTANCE_MIN_SQUARED * dist2).sqrt()
                        } else {
                            dist2
                        };
                        repulsion * m / l
                    } else {
                        0.0
                    };
                    fx4[lane] += inv * dx;
                    fy4[lane] += inv * dy;
                    if valid && !is_leaf && theta2 >= dist2 {
                        open_mask |= 1 << lane;
                    }
                }
            } else {
                for lane in 0..count {
                    let m = mass[lane];
                    if m == 0.0 || body[lane] == bi_i {
                        continue;
                    }
                    let dx = xi - com_x[lane];
                    let dy = yi - com_y[lane];
                    let dist2 = dx * dx + dy * dy + 1e-6;
                    let is_leaf = body[lane] >= 0;
                    if is_leaf || theta2 < dist2 {
                        let l = if dist2 < DISTANCE_MIN_SQUARED {
                            (DISTANCE_MIN_SQUARED * dist2).sqrt()
                        } else {
                            dist2
                        };
                        let inv = repulsion * m / l;
                        fx += inv * dx;
                        fy += inv * dy;
                    } else {
                        open_mask |= 1 << lane;
                    }
                }
            }
            if open_mask != 0 {
                for (lane, &child_blk) in block.children_block.iter().enumerate().take(count) {
                    if open_mask & (1 << lane) != 0 && child_blk != NO_BLOCK {
                        if stack_top < BH_STACK_CAPACITY {
                            stack[stack_top] = child_blk;
                            stack_top += 1;
                        } else {
                            self.drops
                                .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        }
                    }
                }
            }
        }
        fx += (fx4[0] + fx4[1]) + (fx4[2] + fx4[3]);
        fy += (fy4[0] + fy4[1]) + (fy4[2] + fy4[3]);
        (fx, fy)
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn compact_sub_arena_descendants(
    out: &mut Vec<QuadHot>,
    order: &mut Vec<u32>,
    arena: &[BuildQuad],
    top_half: f32,
    inv_theta2: f32,
) {
    out.clear();
    order.clear();
    let Some(&top) = arena.first() else {
        return;
    };
    out.reserve(arena.len().saturating_sub(1));
    for &c in &top.children {
        if c != EMPTY {
            order.push(c as u32);
        }
    }

    let mut head = 0usize;
    let mut level_end = order.len();
    let mut half = top_half * 0.5;
    while head < order.len() {
        if head == level_end {
            half *= 0.5;
            level_end = order.len();
        }
        let local = order[head] as usize;
        head += 1;
        let bq = arena[local];

        let first_child = order.len() as u32;
        let mut child_count = 0u8;
        for &c in &bq.children {
            if c != EMPTY {
                order.push(c as u32);
                child_count += 1;
            }
        }

        let inv_m = if bq.mass > 0.0 { 1.0 / bq.mass } else { 0.0 };
        let size = 2.0 * half;
        out.push(QuadHot {
            com_x: bq.sum_x * inv_m,
            com_y: bq.sum_y * inv_m,
            mass: bq.mass,
            size2_theta2: size * size * inv_theta2,
            body: bq.body,
            first_child,
            child_count,
            _pad: [0; 7],
        });
    }
}

#[inline]
fn quadrant_index(cx: f32, cy: f32, x: f32, y: f32) -> usize {
    let east = x >= cx;
    let south = y >= cy;
    ((south as usize) << 1) | (east as usize)
}

#[allow(clippy::too_many_arguments)]
fn build_sub_arena_at_depth(
    arena: &mut Vec<BuildQuad>,
    bodies: &[u32],
    px: &[f32],
    py: &[f32],
    mass: &[f32],
    root_cx: f32,
    root_cy: f32,
    root_half: f32,
    start_depth: u32,
) {
    if bodies.is_empty() {
        return;
    }
    arena.push(BuildQuad {
        mass: 0.0,
        sum_x: 0.0,
        sum_y: 0.0,
        body: EMPTY,
        children: [EMPTY; 4],
    });
    for &bi in bodies {
        insert_into_arena(
            arena,
            px,
            py,
            mass,
            0,
            bi,
            start_depth,
            root_cx,
            root_cy,
            root_half,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn insert_into_arena(
    arena: &mut Vec<BuildQuad>,
    px: &[f32],
    py: &[f32],
    mass: &[f32],
    mut node: usize,
    bi: u32,
    mut depth: u32,
    mut cx: f32,
    mut cy: f32,
    mut half: f32,
) {
    let bi_usize = bi as usize;
    let bx = px[bi_usize];
    let by = py[bi_usize];
    let m = mass[bi_usize];
    let mx = bx * m;
    let my = by * m;

    loop {
        let body = arena[node].body;
        let is_empty_leaf = body == EMPTY && arena[node].children == [EMPTY; 4];
        if is_empty_leaf {
            let q = &mut arena[node];
            q.body = bi as i32;
            q.mass = m;
            q.sum_x = mx;
            q.sum_y = my;
            return;
        }

        if body >= 0 {
            let old = body as u32;
            arena[node].body = EMPTY;
            if depth < MAX_DEPTH {
                let old_x = px[old as usize];
                let old_y = py[old as usize];
                let oq = quadrant_index(cx, cy, old_x, old_y);
                let old_child = ensure_child_in_arena(arena, node, oq);
                let ch = half * 0.5;
                let (ocx, ocy) = child_center(cx, cy, ch, oq);
                insert_into_arena(arena, px, py, mass, old_child, old, depth + 1, ocx, ocy, ch);
            }
        }

        {
            let q = &mut arena[node];
            q.mass += m;
            q.sum_x += mx;
            q.sum_y += my;
        }

        if depth >= MAX_DEPTH {
            return;
        }
        let quad = quadrant_index(cx, cy, bx, by);
        node = ensure_child_in_arena(arena, node, quad);
        half *= 0.5;
        (cx, cy) = child_center(cx, cy, half, quad);
        depth += 1;
    }
}

#[inline]
fn child_center(cx: f32, cy: f32, child_half: f32, quad: usize) -> (f32, f32) {
    match quad {
        0 => (cx - child_half, cy - child_half), // NW
        1 => (cx + child_half, cy - child_half), // NE
        2 => (cx - child_half, cy + child_half), // SW
        3 => (cx + child_half, cy + child_half), // SE
        _ => unreachable!(),
    }
}

#[inline]
fn ensure_child_in_arena(arena: &mut Vec<BuildQuad>, node: usize, quad: usize) -> usize {
    let existing = arena[node].children[quad];
    if existing != EMPTY {
        return existing as usize;
    }
    let child = arena.len();
    arena.push(BuildQuad {
        mass: 0.0,
        sum_x: 0.0,
        sum_y: 0.0,
        body: EMPTY,
        children: [EMPTY; 4],
    });
    arena[node].children[quad] = child as i32;
    child
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_quadhot_size_is_32_bytes() {
        assert_eq!(std::mem::size_of::<QuadHot>(), 32);
        assert_eq!(std::mem::size_of::<BuildQuad>(), 32);
        assert_eq!(std::mem::size_of::<Quad4>(), 96);
    }

    #[test]
    fn stack_capacity_is_256_per_adr_0140() {
        assert_eq!(BH_STACK_CAPACITY, 256);
    }

    #[test]
    fn no_subtree_drops_on_a_dense_field() {
        // 4000 bodies on a jittered grid: traversal of every body must stay
        // within the 256-entry stack — any drop increments the counter.
        let n = 4000usize;
        let mut px = vec![0.0f32; n];
        let mut py = vec![0.0f32; n];
        let mut state: u64 = 0x2545_F491;
        let mut rand = || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state >> 40) as f32 / 16_777_216.0
        };
        let side = (n as f32).sqrt().ceil() as usize;
        for i in 0..n {
            px[i] = ((i % side) as f32) * 10.0 + rand() * 5.0;
            py[i] = ((i / side) as f32) * 10.0 + rand() * 5.0;
        }
        let mass = vec![1.0f32; n];
        let mut tree = QuadTree::with_capacity(n);
        tree.begin_build(&px, &py);
        tree.insert_range(&px, &py, &mass, 0, n);
        tree.finish_build(0.81, &px, &py, &mass);
        for i in 0..n {
            let _ = tree.repulsion_at(i as u32, px[i], py[i], 1000.0);
        }
        assert_eq!(tree.drops(), 0, "silent subtree drop at stack bound");
        tree.reset_drops();
        assert_eq!(tree.drops(), 0);
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn fallback_arenas_stay_lazy_on_morton_builds() {
        let n = 2000usize;
        let px: Vec<f32> = (0..n).map(|i| (i % 50) as f32 * 10.0).collect();
        let py: Vec<f32> = (0..n).map(|i| (i / 50) as f32 * 10.0).collect();
        let mass = vec![1.0f32; n];
        let mut tree = QuadTree::with_capacity(n);
        assert_eq!(tree.fallback_arena_bytes(), 0);
        tree.begin_build(&px, &py);
        tree.insert_range(&px, &py, &mass, 0, n);
        tree.finish_build(0.81, &px, &py, &mass);
        assert_eq!(tree.morton_order().len(), n);
        assert_eq!(tree.fallback_arena_bytes(), 0);
        assert!(!tree.quad4s.is_empty());
    }
}
