//! Spatial quadtree for O(n log n) Barnes-Hut repulsion (ADR-031 §3 split of
//! force_graph.rs).
//!
//! Arena-based (`Vec<Quad>`) and rebuilt every step from current positions,
//! then *reordered into BFS layout* so that a node's four children occupy
//! contiguous slots. Barnes-Hut traversal is otherwise random-access and
//! cache-thrash bound at 25k nodes; the BFS reorder keeps per-step traversal
//! cache-friendly at that scale (see the `graph_layout` module docs).

/// Temporary quadtree node used during spatial tree construction.
#[derive(Clone, Copy)]
struct BuildQuad {
    /// Bounding-box center and half-extent (box is `2*half` square).
    cx: f32,
    cy: f32,
    half: f32,
    /// Aggregate mass and center of mass (valid once a body lands here).
    mass: f32,
    com_x: f32,
    com_y: f32,
    /// Occupant body index, or -1 for an empty/internal node.
    body: i32,
    /// Child indices into the arena, quadrant order NW, NE, SW, SE; -1 = none.
    children: [i32; 4],
}

/// Ultra-compact 32-byte Barnes-Hut quad node for hot-loop traversal (2 per 64B cache line).
/// Precomputes `size2_theta2` so the opening criterion avoids runtime floating-point multiplication.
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

const EMPTY: i32 = -1;
const MAX_DEPTH: u32 = 24;
/// Sentinel for "not yet placed" in the BFS reorder remap buffer.
const UNPLACED: usize = usize::MAX;

/// Barnes-Hut quadtree over a body arena, rebuilt and BFS-compacted each step.
pub(super) struct QuadTree {
    /// Temporary arena used during spatial insertion.
    build_quads: Vec<BuildQuad>,
    /// Compact 32-byte BFS layout traversed during Barnes-Hut force calculation.
    quads: Vec<QuadHot>,
    /// Reusable remap buffer for the BFS reorder (old-slot -> new-slot).
    reorder: Vec<usize>,
    /// Reusable BFS traversal order.
    order: Vec<usize>,
    /// Reusable BFS queue.
    queue: std::collections::VecDeque<usize>,
}

impl QuadTree {
    /// Scratch buffers sized for `n` bodies (the arena itself grows as needed).
    pub(super) fn with_capacity(n: usize) -> Self {
        Self {
            build_quads: Vec::with_capacity(n * 2),
            quads: Vec::with_capacity(n * 2),
            reorder: Vec::new(),
            order: Vec::new(),
            queue: std::collections::VecDeque::new(),
        }
    }

    /// Rebuild the tree from the current body positions and masses.
    pub(super) fn build(&mut self, pos: &[f32], mass: &[f32], theta2: f32) {
        self.build_quads.clear();
        let n = pos.len() / 2;
        if n == 0 {
            self.quads.clear();
            return;
        }

        // Root bounds from current positions (with a small margin).
        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for i in 0..n {
            let x = pos[i * 2];
            let y = pos[i * 2 + 1];
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
        let half = ((max_x - min_x).max(max_y - min_y) * 0.5 + 1.0).max(1.0);
        let cx = (min_x + max_x) * 0.5;
        let cy = (min_y + max_y) * 0.5;

        self.build_quads.push(BuildQuad {
            cx,
            cy,
            half,
            mass: 0.0,
            com_x: 0.0,
            com_y: 0.0,
            body: EMPTY,
            children: [EMPTY; 4],
        });

        for i in 0..n {
            self.insert(pos, mass, 0, i as u32, 0);
        }

        // Reorder into compact 32-byte BFS layout so each node's children are contiguous.
        self.reorder_tree(theta2);
    }

    fn insert(&mut self, pos: &[f32], mass: &[f32], node: usize, bi: u32, depth: u32) {
        // Extract the body's data before mutating the arena.
        let bx = pos[bi as usize * 2];
        let by = pos[bi as usize * 2 + 1];
        let m = mass[bi as usize];

        // Empty leaf: claim it.
        if self.build_quads[node].body == EMPTY && self.build_quads[node].children == [EMPTY; 4] {
            let q = &mut self.build_quads[node];
            q.body = bi as i32;
            q.mass = m;
            q.com_x = bx;
            q.com_y = by;
            return;
        }

        // Leaf holding a single body: subdivide, push the old body down, then
        // continue as an internal node for `bi`.
        if self.build_quads[node].body >= 0 {
            let old = self.build_quads[node].body as u32;
            self.build_quads[node].body = EMPTY;
            self.subdivide_and_insert(pos, mass, node, old, depth);
            // falls through to internal handling below
        }

        // Internal node: fold `bi` into the running center of mass, then descend.
        {
            let q = &mut self.build_quads[node];
            let new_mass = q.mass + m;
            q.com_x = (q.com_x * q.mass + bx * m) / new_mass;
            q.com_y = (q.com_y * q.mass + by * m) / new_mass;
            q.mass = new_mass;
        }
        self.subdivide_and_insert(pos, mass, node, bi, depth);
    }

    #[inline]
    fn quadrant(node: &BuildQuad, x: f32, y: f32) -> usize {
        let east = x >= node.cx;
        let south = y >= node.cy;
        ((south as usize) << 1) | (east as usize)
    }

    fn subdivide_and_insert(
        &mut self,
        pos: &[f32],
        mass: &[f32],
        node: usize,
        bi: u32,
        depth: u32,
    ) {
        if depth >= MAX_DEPTH {
            // Degenerate clustering: stop subdividing and let the body stay
            // aggregated into this node's center of mass.
            return;
        }
        let bx = pos[bi as usize * 2];
        let by = pos[bi as usize * 2 + 1];

        let quad = Self::quadrant(&self.build_quads[node], bx, by);
        let child = self.ensure_child(node, quad);
        self.insert(pos, mass, child, bi, depth + 1);
    }

    fn ensure_child(&mut self, node: usize, quad: usize) -> usize {
        let existing = self.build_quads[node].children[quad];
        if existing != EMPTY {
            return existing as usize;
        }
        let (cx, cy, half) = {
            let q = &self.build_quads[node];
            (q.cx, q.cy, q.half)
        };
        let child_half = half * 0.5;
        let (dx, dy) = match quad {
            0 => (-child_half, -child_half), // NW
            1 => (child_half, -child_half),  // NE
            2 => (-child_half, child_half),  // SW
            3 => (child_half, child_half),   // SE
            _ => unreachable!(),
        };
        let child = self.build_quads.len();
        self.build_quads.push(BuildQuad {
            cx: cx + dx,
            cy: cy + dy,
            half: child_half,
            mass: 0.0,
            com_x: 0.0,
            com_y: 0.0,
            body: EMPTY,
            children: [EMPTY; 4],
        });
        self.build_quads[node].children[quad] = child as i32;
        child
    }

    /// Reorder the arena into compact 32-byte BFS layout so that each node's active children
    /// occupy contiguous slots (roots-first). Traversal then touches mostly sequential memory
    /// and precalculated opening thresholds.
    fn reorder_tree(&mut self, theta2: f32) {
        let count = self.build_quads.len();
        if count == 0 {
            self.quads.clear();
            return;
        }
        self.reorder.clear();
        self.reorder.resize(count, UNPLACED);
        self.order.clear();
        self.queue.clear();
        self.queue.push_back(0);

        while let Some(old) = self.queue.pop_front() {
            if self.reorder[old] != UNPLACED {
                continue;
            }
            let ni = self.order.len();
            self.reorder[old] = ni;
            self.order.push(old);
            for &c in &self.build_quads[old].children {
                if c != EMPTY {
                    self.queue.push_back(c as usize);
                }
            }
        }

        self.quads.clear();
        self.quads.reserve(self.order.len());
        for &old in &self.order {
            let bq = self.build_quads[old];
            let mut first_child = 0u32;
            let mut child_count = 0u8;
            for &c in &bq.children {
                if c != EMPTY {
                    let remapped = self.reorder[c as usize];
                    if child_count == 0 {
                        first_child = remapped as u32;
                    }
                    child_count += 1;
                }
            }
            let size = 2.0 * bq.half;
            let size2_theta2 = (size * size) / theta2;
            self.quads.push(QuadHot {
                com_x: bq.com_x,
                com_y: bq.com_y,
                mass: bq.mass,
                size2_theta2,
                body: bq.body,
                first_child,
                child_count,
                _pad: [0; 7],
            });
        }
    }

    /// Barnes-Hut repulsion acceleration on body `bi` at `(xi, yi)`.
    ///
    /// Takes `&self` and uses an inline stack (64 entries) — zero heap allocation,
    /// bounds-check free, and completely re-entrant.
    #[inline]
    pub(super) fn repulsion_at(
        &self,
        bi: u32,
        xi: f32,
        yi: f32,
        repulsion: f32,
    ) -> (f32, f32) {
        let mut fx = 0.0f32;
        let mut fy = 0.0f32;
        if self.quads.is_empty() {
            return (fx, fy);
        }

        let mut stack = [0u32; 64];
        let mut stack_top = 1usize;
        stack[0] = 0;
        while stack_top > 0 {
            stack_top -= 1;
            let node = stack[stack_top] as usize;
            let q = self.quads[node];
            if q.mass == 0.0 {
                continue;
            }
            // Skip self (a leaf whose only occupant is `bi`).
            if q.body == bi as i32 {
                continue;
            }

            let dx = xi - q.com_x;
            let dy = yi - q.com_y;
            let dist2 = dx * dx + dy * dy + 1e-6;

            let is_leaf = q.body >= 0;
            if is_leaf || q.size2_theta2 < dist2 {
                // Treat the whole subtree as a single point mass.
                let dist = dist2.sqrt();
                let inv_d3 = repulsion * q.mass / (dist2 * dist);
                fx += inv_d3 * dx;
                fy += inv_d3 * dy;
                // Elastic collision separation for proximate bodies so siblings fan out into clean radial arcs:
                if is_leaf && dist < 45.0 {
                    let overlap = (45.0 - dist) / dist;
                    fx += dx * overlap * 12.0;
                    fy += dy * overlap * 12.0;
                }
            } else {
                let start = q.first_child;
                let count = q.child_count as u32;
                for c in 0..count {
                    if stack_top < 64 {
                        stack[stack_top] = start + c;
                        stack_top += 1;
                    }
                }
            }
        }
        (fx, fy)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_quadhot_size_is_32_bytes() {
        assert_eq!(std::mem::size_of::<QuadHot>(), 32);
    }
}
