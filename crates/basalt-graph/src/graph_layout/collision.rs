//! Short-range separation, matching the primary Obsidian kernel.
//!
//! The reference gives every body a 60-unit radius (`forceCollide(60)`) and
//! separates overlapping pairs; each body of an equal-radius pair receives
//! `delta * overlap / dist * 0.5 * 0.5`. The kernel is position-only and is
//! **not** scaled by the cooling alpha (verified against `sim.wasm`, whose
//! separation is identical at alpha 1 and alpha .1), so it runs as its own
//! velocity pass rather than sharing the repulsion acceleration.
//!
//! A uniform grid replaces the reference's quadtree: the kernel has a fixed
//! radius, so a 3x3 neighbour scan is exact and allocation-free after warmup.

/// Sum of the two collision radii (`forceCollide(60)` per body).
pub(super) const COLLISION_RADIUS: f32 = 120.0;
/// Per-body gain: strength 0.5 times the equal-radius split 0.5.
pub(super) const COLLISION_STRENGTH: f32 = 0.25;
/// Floor for the pair distance. Mirrors the repulsion kernel's short-range
/// guard and keeps a coincident pair from producing a huge impulse.
const MIN_DIST: f32 = 1.0;
/// Minimum body count before dispatching the pair-separation pass on Rayon.
#[cfg(not(target_arch = "wasm32"))]
const PARALLEL_THRESHOLD: usize = 256;
/// Body count above which per-cell scan stride is capped during extreme collapse.
const LARGE_GRAPH_THRESHOLD: usize = 5_000;
/// Upper bound on bodies sampled per grid cell on large native graphs.
#[cfg(not(target_arch = "wasm32"))]
const MAX_CELL_SAMPLES_LARGE: usize = 32;
/// Upper bound on bodies sampled per grid cell on large wasm32 graphs.
#[cfg(target_arch = "wasm32")]
const MAX_CELL_SAMPLES_LARGE: usize = 64;

struct GridDims {
    min_x: f32,
    min_y: f32,
    inv_cell: f32,
    cols: usize,
    rows: usize,
}

/// Reusable uniform grid over the current positions.
pub(super) struct CollisionGrid {
    cell_start: Vec<u32>,
    cell_cursor: Vec<u32>,
    cell_items: Vec<u32>,
    cell_indices: Vec<u32>,
}

impl CollisionGrid {
    pub(super) fn with_capacity(n: usize) -> Self {
        Self {
            cell_start: Vec::new(),
            cell_cursor: Vec::new(),
            cell_items: Vec::with_capacity(n),
            cell_indices: Vec::with_capacity(n),
        }
    }

    /// Add one separation impulse per overlapping pair to `vel`. The primary
    /// Obsidian kernel does not scale this pass by the cooling alpha.
    #[cfg(test)]
    pub(super) fn apply(&mut self, pos: &[f32], vel: &mut [f32]) {
        self.apply_with_bounds(pos, vel, None);
    }

    /// Same as [`Self::apply`], reusing a precomputed finite bounding box
    /// `(min_x, min_y, max_x, max_y)` when available to skip the bbox scan.
    pub(super) fn apply_with_bounds(
        &mut self,
        pos: &[f32],
        vel: &mut [f32],
        bounds: Option<(f32, f32, f32, f32)>,
    ) {
        let n = pos.len() / 2;
        if n < 2 || vel.len() < pos.len() {
            return;
        }
        let Some(dims) = self.build_grid(pos, n, bounds) else {
            return;
        };

        let max_samples = if n >= LARGE_GRAPH_THRESHOLD {
            MAX_CELL_SAMPLES_LARGE
        } else {
            usize::MAX
        };
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            self.apply_parallel(&dims, pos, vel, max_samples);
            return;
        }
        self.apply_serial_with_grid(&dims, pos, vel, n, max_samples);
    }

    /// Serial separation pass (used on `wasm32`, small graphs, and equivalence tests).
    #[cfg(test)]
    pub(super) fn apply_serial(&mut self, pos: &[f32], vel: &mut [f32]) {
        let n = pos.len() / 2;
        if n < 2 || vel.len() < pos.len() {
            return;
        }
        if let Some(dims) = self.build_grid(pos, n, None) {
            let max_samples = if n >= LARGE_GRAPH_THRESHOLD {
                MAX_CELL_SAMPLES_LARGE
            } else {
                usize::MAX
            };
            self.apply_serial_with_grid(&dims, pos, vel, n, max_samples);
        }
    }

    fn build_grid(
        &mut self,
        pos: &[f32],
        n: usize,
        bounds: Option<(f32, f32, f32, f32)>,
    ) -> Option<GridDims> {
        let (min_x, min_y, max_x, max_y) = if let Some(b) = bounds {
            b
        } else {
            let (mut min_x, mut min_y) = (f32::INFINITY, f32::INFINITY);
            let (mut max_x, mut max_y) = (f32::NEG_INFINITY, f32::NEG_INFINITY);
            for i in 0..n {
                let x = pos[i * 2];
                let y = pos[i * 2 + 1];
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
            }
            (min_x, min_y, max_x, max_y)
        };
        if !min_x.is_finite() || !min_y.is_finite() || !max_x.is_finite() || !max_y.is_finite() {
            return None;
        }

        // A cell spans at least the collision radius, so the 3x3 scan sees
        // every pair. The budget keeps a diverged layout from allocating a
        // giant grid: a cover larger than this means the positions are far
        // beyond the collision radius, so the pass is skipped.
        let span = (max_x - min_x).max(max_y - min_y).max(1.0);
        let cell = COLLISION_RADIUS.max(span / 1024.0);
        let cols = (((max_x - min_x) / cell) as usize + 1).clamp(1, 1025);
        let rows = (((max_y - min_y) / cell) as usize + 1).clamp(1, 1025);
        let cells = cols * rows;
        let max_cells = (n * 4 + 64).min(1_048_576);
        if cells > max_cells {
            return None;
        }
        let inv_cell = 1.0 / cell;

        // Compute each body's cell index once and reuse it for counting, scatter,
        // and the parallel 3x3 neighbour scan.
        self.cell_indices.resize(n, 0);
        let max_col = cols - 1;
        let max_row = rows - 1;
        #[cfg(not(target_arch = "wasm32"))]
        if n >= LARGE_GRAPH_THRESHOLD {
            use rayon::prelude::*;
            self.cell_indices
                .par_iter_mut()
                .enumerate()
                .for_each(|(i, slot)| {
                    let cx = (((pos[i * 2] - min_x) * inv_cell) as usize).min(max_col);
                    let cy = (((pos[i * 2 + 1] - min_y) * inv_cell) as usize).min(max_row);
                    *slot = (cy * cols + cx) as u32;
                });
        } else {
            for i in 0..n {
                let cx = (((pos[i * 2] - min_x) * inv_cell) as usize).min(max_col);
                let cy = (((pos[i * 2 + 1] - min_y) * inv_cell) as usize).min(max_row);
                self.cell_indices[i] = (cy * cols + cx) as u32;
            }
        }
        #[cfg(target_arch = "wasm32")]
        for i in 0..n {
            let cx = (((pos[i * 2] - min_x) * inv_cell) as usize).min(max_col);
            let cy = (((pos[i * 2 + 1] - min_y) * inv_cell) as usize).min(max_row);
            self.cell_indices[i] = (cy * cols + cx) as u32;
        }

        self.cell_start.clear();
        self.cell_start.resize(cells + 1, 0);
        for &c in &self.cell_indices[..n] {
            self.cell_start[c as usize + 1] += 1;
        }
        for c in 0..cells {
            self.cell_start[c + 1] += self.cell_start[c];
        }

        self.cell_cursor.clear();
        self.cell_cursor
            .extend_from_slice(&self.cell_start[..cells]);
        self.cell_items.resize(n, 0);
        for (i, &c) in self.cell_indices[..n].iter().enumerate() {
            let c = c as usize;
            let at = self.cell_cursor[c] as usize;
            self.cell_items[at] = i as u32;
            self.cell_cursor[c] += 1;
        }

        Some(GridDims {
            min_x,
            min_y,
            inv_cell,
            cols,
            rows,
        })
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn apply_parallel(&self, dims: &GridDims, pos: &[f32], vel: &mut [f32], max_samples: usize) {
        use rayon::prelude::*;
        let n = pos.len() / 2;
        let cell_start = &self.cell_start;
        let cell_items = &self.cell_items;
        let cell_indices = &self.cell_indices;
        let radius2 = COLLISION_RADIUS * COLLISION_RADIUS;

        vel[..n * 2]
            .par_chunks_exact_mut(2)
            .enumerate()
            .for_each(|(i, slot)| {
                let (dvx, dvy) = accumulate_body_impulse(
                    i,
                    pos,
                    dims,
                    cell_indices[i] as usize,
                    cell_start,
                    cell_items,
                    radius2,
                    max_samples,
                );
                slot[0] += dvx;
                slot[1] += dvy;
            });
    }

    fn apply_serial_with_grid(
        &self,
        dims: &GridDims,
        pos: &[f32],
        vel: &mut [f32],
        n: usize,
        max_samples: usize,
    ) {
        let radius2 = COLLISION_RADIUS * COLLISION_RADIUS;
        for i in 0..n {
            let xi = pos[i * 2];
            let yi = pos[i * 2 + 1];
            let cx = (((xi - dims.min_x) * dims.inv_cell) as usize).min(dims.cols - 1);
            let cy = (((yi - dims.min_y) * dims.inv_cell) as usize).min(dims.rows - 1);
            let x0 = cx.saturating_sub(1);
            let x1 = (cx + 1).min(dims.cols - 1);
            let y0 = cy.saturating_sub(1);
            let y1 = (cy + 1).min(dims.rows - 1);
            for gy in y0..=y1 {
                for gx in x0..=x1 {
                    let c = gy * dims.cols + gx;
                    let start = self.cell_start[c] as usize;
                    let end = self.cell_start[c + 1] as usize;
                    let items = &self.cell_items[start..end];
                    let step = if items.len() > max_samples {
                        items.len().div_ceil(max_samples)
                    } else {
                        1
                    };
                    let weight = step as f32;
                    let mut idx = 0usize;
                    while idx < items.len() {
                        let j = items[idx] as usize;
                        idx += step;
                        if j <= i {
                            continue;
                        }
                        let dx = xi - pos[j * 2];
                        let dy = yi - pos[j * 2 + 1];
                        let dist2 = dx * dx + dy * dy;
                        if dist2 >= radius2 {
                            continue;
                        }
                        let dist = dist2.sqrt().max(MIN_DIST);
                        let overlap = COLLISION_RADIUS - dist;
                        if overlap <= 0.0 {
                            continue;
                        }
                        let k = overlap / dist * COLLISION_STRENGTH * weight;
                        vel[i * 2] += dx * k;
                        vel[i * 2 + 1] += dy * k;
                        vel[j * 2] -= dx * k;
                        vel[j * 2 + 1] -= dy * k;
                    }
                }
            }
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[inline]
#[allow(clippy::too_many_arguments)]
fn accumulate_body_impulse(
    i: usize,
    pos: &[f32],
    dims: &GridDims,
    cell_idx: usize,
    cell_start: &[u32],
    cell_items: &[u32],
    radius2: f32,
    max_samples: usize,
) -> (f32, f32) {
    let xi = pos[i * 2];
    let yi = pos[i * 2 + 1];
    let cx = cell_idx % dims.cols;
    let cy = cell_idx / dims.cols;
    let x0 = cx.saturating_sub(1);
    let x1 = (cx + 1).min(dims.cols - 1);
    let y0 = cy.saturating_sub(1);
    let y1 = (cy + 1).min(dims.rows - 1);

    let mut dvx = 0.0f32;
    let mut dvy = 0.0f32;
    for gy in y0..=y1 {
        for gx in x0..=x1 {
            let c = gy * dims.cols + gx;
            let start = cell_start[c] as usize;
            let end = cell_start[c + 1] as usize;
            let items = &cell_items[start..end];
            let step = if items.len() > max_samples {
                items.len().div_ceil(max_samples)
            } else {
                1
            };
            let weight = step as f32;
            let mut idx = 0usize;
            while idx < items.len() {
                let j = items[idx] as usize;
                idx += step;
                if j == i {
                    continue;
                }
                let dx = xi - pos[j * 2];
                let dy = yi - pos[j * 2 + 1];
                let dist2 = dx * dx + dy * dy;
                if dist2 >= radius2 {
                    continue;
                }
                let dist = dist2.sqrt().max(MIN_DIST);
                let overlap = COLLISION_RADIUS - dist;
                if overlap <= 0.0 {
                    continue;
                }
                let k = overlap / dist * COLLISION_STRENGTH * weight;
                dvx += dx * k;
                dvy += dy * k;
            }
        }
    }
    (dvx, dvy)
}
