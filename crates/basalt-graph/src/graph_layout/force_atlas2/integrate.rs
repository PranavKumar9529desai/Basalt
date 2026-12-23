//! ForceAtlas2 damped integration with bounded displacement.

use super::{PARALLEL_CHUNK_NODES, PARALLEL_THRESHOLD};
use super::forces::Fa2Coeffs;

#[allow(clippy::too_many_arguments)]
pub(crate) fn integrate_fa2(
    pos: &mut [f32],
    vel: &mut [f32],
    force: &[f32],
    prev: &[f32],
    speed_boost: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    drag_pin: Option<(usize, f32, f32)>,
    cooling: f32,
) -> (f32, f32) {
    let n = speed_boost.len();
    let (disp_sum, max_disp): (f32, f32) = {
        #[cfg(not(target_arch = "wasm32"))]
        if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            let chunk_totals: Vec<(f32, f32)> = pos[..n * 2]
                .par_chunks_mut(PARALLEL_CHUNK_NODES * 2)
                .zip(vel[..n * 2].par_chunks_mut(PARALLEL_CHUNK_NODES * 2))
                .zip(force[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
                .zip(prev[..n * 2].par_chunks(PARALLEL_CHUNK_NODES * 2))
                .zip(speed_boost.par_chunks(PARALLEL_CHUNK_NODES))
                .map(|((((pc, vc), fc), prc), bc)| {
                    let mut sum = 0.0f32;
                    let mut max = 0.0f32;
                    for (i, &boost) in bc.iter().enumerate() {
                        let ix = i * 2;
                        let iy = ix + 1;
                        let fx = fc[ix];
                        let fy = fc[iy];
                        let dfx = fx - prc[ix];
                        let dfy = fy - prc[iy];
                        let swing = (dfx * dfx + dfy * dfy).sqrt();
                        let eff_speed = (global_speed * boost * cooling)
                            / (1.0 + global_speed * swing.sqrt());
                        let (dx, dy) = clamp_displacement(
                            fx * eff_speed * coeffs.dt,
                            fy * eff_speed * coeffs.dt,
                            coeffs.max_disp_base * boost.min(2.0),
                        );
                        pc[ix] += dx;
                        pc[iy] += dy;
                        vc[ix] = dx;
                        vc[iy] = dy;
                        let d = (dx * dx + dy * dy).sqrt();
                        sum += d;
                        max = max.max(d);
                    }
                    (sum, max)
                })
                .collect();
            let mut sum = 0.0f32;
            let mut max = 0.0f32;
            for (s, m) in chunk_totals {
                sum += s;
                max = max.max(m);
            }
            (sum, max)
        } else {
            integrate_fa2_serial(
                pos, vel, force, prev, speed_boost, global_speed, coeffs, cooling,
            )
        }
        #[cfg(target_arch = "wasm32")]
        {
            integrate_fa2_serial(
                pos, vel, force, prev, speed_boost, global_speed, coeffs, cooling,
            )
        }
    };
    if let Some((pin, px, py)) = drag_pin {
        if pin < n {
            pos[pin * 2] = px;
            pos[pin * 2 + 1] = py;
            vel[pin * 2] = 0.0;
            vel[pin * 2 + 1] = 0.0;
        }
    }
    (disp_sum / n as f32, max_disp)
}

#[allow(clippy::too_many_arguments)]
fn integrate_fa2_serial(
    pos: &mut [f32],
    vel: &mut [f32],
    force: &[f32],
    prev: &[f32],
    speed_boost: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    cooling: f32,
) -> (f32, f32) {
    let mut disp_sum = 0.0f32;
    let mut max_disp = 0.0f32;
    for (i, &boost) in speed_boost.iter().enumerate() {
        let ix = i * 2;
        let iy = ix + 1;
        let fx = force[ix];
        let fy = force[iy];
        let dfx = fx - prev[ix];
        let dfy = fy - prev[iy];
        let swing = (dfx * dfx + dfy * dfy).sqrt();
        let eff_speed = (global_speed * boost * cooling) / (1.0 + global_speed * swing.sqrt());
        let (dx, dy) = clamp_displacement(
            fx * eff_speed * coeffs.dt,
            fy * eff_speed * coeffs.dt,
            coeffs.max_disp_base * boost.min(2.0),
        );
        pos[ix] += dx;
        pos[iy] += dy;
        vel[ix] = dx;
        vel[iy] = dy;
        let d = (dx * dx + dy * dy).sqrt();
        disp_sum += d;
        max_disp = max_disp.max(d);
    }
    (disp_sum, max_disp)
}

#[inline]
fn clamp_displacement(dx: f32, dy: f32, max_disp: f32) -> (f32, f32) {
    if !dx.is_finite() || !dy.is_finite() {
        return (0.0, 0.0);
    }
    let d = (dx * dx + dy * dy).sqrt();
    if d > max_disp && d > 1e-6 {
        let c = max_disp / d;
        (dx * c, dy * c)
    } else {
        (dx, dy)
    }
}
