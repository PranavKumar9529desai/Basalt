//! Deterministic ForceAtlas2 LinLog coarse layout over the area overview.
//!
//! Runs only on the 20–300 visible areas (never leaf notes), seeded from the
//! deterministic area order and linked by the backbone area links.

use super::{MapArea, MapAreaLink};

const ITERATIONS: usize = 200;
const GOLDEN_ANGLE: f32 = 2.399_963_2;
const SEED_RADIUS: f32 = 90.0;
const REPULSION_K: f32 = 3_000.0;
const ATTRACTION_K: f32 = 4.5;
const GRAVITY: f32 = 0.012;
const DAMPING: f32 = 0.86;

fn seed_positions(areas: &mut [MapArea]) {
    for (i, area) in areas.iter_mut().enumerate() {
        let angle = i as f32 * GOLDEN_ANGLE;
        let radius = SEED_RADIUS * ((i as f32 + 1.0).sqrt());
        area.x = radius * angle.cos();
        area.y = radius * angle.sin();
    }
}

fn step(areas: &mut [MapArea], links: &[MapAreaLink], degree: &[f32], vel: &mut [[f32; 2]], alpha: f32) {
    let n = areas.len();
    let mut forces = vec![[0.0f32; 2]; n];
    for i in 0..n {
        for j in (i + 1)..n {
            let mut dx = areas[j].x - areas[i].x;
            let mut dy = areas[j].y - areas[i].y;
            let dist = (dx * dx + dy * dy).sqrt();
            if dist < 1e-3 {
                let angle = ((i * 97 + j * 31) % 360) as f32 * std::f32::consts::PI / 180.0;
                dx = 0.01 * angle.cos();
                dy = 0.01 * angle.sin();
            }
            let dist = dist.max(1.0);
            let mass = (degree[i] + 1.0) * (degree[j] + 1.0);
            let repulsion = REPULSION_K * mass.sqrt() / dist;
            let fx = dx / dist * repulsion;
            let fy = dy / dist * repulsion;
            forces[i][0] -= fx;
            forces[i][1] -= fy;
            forces[j][0] += fx;
            forces[j][1] += fy;
        }
    }
    for link in links {
        let (a, b) = (link.a as usize, link.b as usize);
        if a >= n || b >= n {
            continue;
        }
        let dx = areas[b].x - areas[a].x;
        let dy = areas[b].y - areas[a].y;
        let dist = (dx * dx + dy * dy).sqrt().max(1.0);
        // LinLog attraction: logarithmic in distance, weighted by aggregate crossings.
        let attraction = (link.weight as f32) * ATTRACTION_K * (1.0 + dist).ln();
        let fx = dx / dist * attraction;
        let fy = dy / dist * attraction;
        forces[a][0] += fx;
        forces[a][1] += fy;
        forces[b][0] -= fx;
        forces[b][1] -= fy;
    }
    for i in 0..n {
        forces[i][0] -= areas[i].x * GRAVITY;
        forces[i][1] -= areas[i].y * GRAVITY;
        let scale = alpha * 0.35;
        vel[i][0] = (vel[i][0] + forces[i][0] * scale) * DAMPING;
        vel[i][1] = (vel[i][1] + forces[i][1] * scale) * DAMPING;
        let speed = (vel[i][0] * vel[i][0] + vel[i][1] * vel[i][1]).sqrt();
        let cap = 60.0;
        if speed > cap {
            let s = cap / speed;
            vel[i][0] *= s;
            vel[i][1] *= s;
        }
        areas[i].x += vel[i][0];
        areas[i].y += vel[i][1];
        if !areas[i].x.is_finite() || !areas[i].y.is_finite() {
            areas[i].x = 0.0;
            areas[i].y = 0.0;
            vel[i][0] = 0.0;
            vel[i][1] = 0.0;
        }
    }
}

/// Lay out areas deterministically using ForceAtlas2 in LinLog attraction mode.
pub fn layout_map_areas(areas: &mut [MapArea], links: &[MapAreaLink]) {
    let n = areas.len();
    if n == 0 {
        return;
    }
    seed_positions(areas);
    if n == 1 {
        areas[0].x = 0.0;
        areas[0].y = 0.0;
        return;
    }
    let mut degree = vec![0.0f32; n];
    for link in links {
        if (link.a as usize) < n && (link.b as usize) < n {
            let w = link.weight as f32;
            degree[link.a as usize] += w;
            degree[link.b as usize] += w;
        }
    }
    let mut vel = vec![[0.0f32; 2]; n];
    for iteration in 0..ITERATIONS {
        let alpha = 1.0 - iteration as f32 / ITERATIONS as f32;
        step(areas, links, &degree, &mut vel, alpha.max(0.08));
    }
    // Relax any overlapping glyphs apart while keeping deterministic ordering.
    for _ in 0..24 {
        for i in 0..n {
            for j in (i + 1)..n {
                let mut dx = areas[j].x - areas[i].x;
                let mut dy = areas[j].y - areas[i].y;
                let mut dist = (dx * dx + dy * dy).sqrt();
                if dist < 1e-3 {
                    let angle = ((i * 97 + j * 31) % 360) as f32
                        * std::f32::consts::PI
                        / 180.0;
                    dx = angle.cos();
                    dy = angle.sin();
                    dist = 1.0;
                }
                let min_sep = (areas[i].size + areas[j].size) * 2.4 + 32.0;
                if dist >= min_sep {
                    continue;
                }
                let push = (min_sep - dist) * 0.5;
                let ux = dx / dist;
                let uy = dy / dist;
                areas[i].x -= ux * push;
                areas[i].y -= uy * push;
                areas[j].x += ux * push;
                areas[j].y += uy * push;
            }
        }
    }
    // Center the layout around the origin and keep an unbounded graph readable.
    let cx = areas.iter().map(|a| a.x).sum::<f32>() / n as f32;
    let cy = areas.iter().map(|a| a.y).sum::<f32>() / n as f32;
    let mut max_r = 0.0f32;
    for area in areas.iter_mut() {
        area.x -= cx;
        area.y -= cy;
        max_r = max_r.max(area.x.hypot(area.y));
    }
    if max_r > 4_000.0 {
        let s = 4_000.0 / max_r;
        for area in areas.iter_mut() {
            area.x *= s;
            area.y *= s;
        }
    }
}
