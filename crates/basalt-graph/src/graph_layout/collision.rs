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

/// Reusable uniform grid over the current positions.
pub(super) struct CollisionGrid {
    cell_start: Vec<u32>,
    cell_cursor: Vec<u32>,
    cell_items: Vec<u32>,
}

impl CollisionGrid {
    pub(super) fn with_capacity(n: usize) -> Self {
        Self {
            cell_start: Vec::new(),
            cell_cursor: Vec::new(),
            cell_items: Vec::with_capacity(n),
        }
    }

    /// Add one separation impulse per overlapping pair to `vel`. The primary
    /// Obsidian kernel does not scale this pass by the cooling alpha.
    pub(super) fn apply(&mut self, pos: &[f32], vel: &mut [f32]) {
        let n = pos.len() / 2;
        if n < 2 || vel.len() < pos.len() {
            return;
        }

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
        if !min_x.is_finite() || !min_y.is_finite() || !max_x.is_finite() || !max_y.is_finite() {
            return;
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
            return;
        }
        let inv_cell = 1.0 / cell;

        self.cell_start.clear();
        self.cell_start.resize(cells + 1, 0);
        for i in 0..n {
            let cx = (((pos[i * 2] - min_x) * inv_cell) as usize).min(cols - 1);
            let cy = (((pos[i * 2 + 1] - min_y) * inv_cell) as usize).min(rows - 1);
            self.cell_start[cy * cols + cx + 1] += 1;
        }
        for c in 0..cells {
            self.cell_start[c + 1] += self.cell_start[c];
        }

        self.cell_cursor.clear();
        self.cell_cursor
            .extend_from_slice(&self.cell_start[..cells]);
        self.cell_items.resize(n, 0);
        for i in 0..n {
            let cx = (((pos[i * 2] - min_x) * inv_cell) as usize).min(cols - 1);
            let cy = (((pos[i * 2 + 1] - min_y) * inv_cell) as usize).min(rows - 1);
            let c = cy * cols + cx;
            let at = self.cell_cursor[c] as usize;
            self.cell_items[at] = i as u32;
            self.cell_cursor[c] += 1;
        }

        let radius2 = COLLISION_RADIUS * COLLISION_RADIUS;
        for i in 0..n {
            let xi = pos[i * 2];
            let yi = pos[i * 2 + 1];
            let cx = (((xi - min_x) * inv_cell) as usize).min(cols - 1);
            let cy = (((yi - min_y) * inv_cell) as usize).min(rows - 1);
            let x0 = cx.saturating_sub(1);
            let x1 = (cx + 1).min(cols - 1);
            let y0 = cy.saturating_sub(1);
            let y1 = (cy + 1).min(rows - 1);
            for gy in y0..=y1 {
                for gx in x0..=x1 {
                    let c = gy * cols + gx;
                    let start = self.cell_start[c] as usize;
                    let end = self.cell_start[c + 1] as usize;
                    for &item in &self.cell_items[start..end] {
                        let j = item as usize;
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
                        let k = overlap / dist * COLLISION_STRENGTH;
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
