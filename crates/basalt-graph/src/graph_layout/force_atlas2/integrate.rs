//! ForceAtlas2 damped integration with bounded displacement over SoA state.

use super::forces::Fa2Coeffs;
use super::{PARALLEL_CHUNK_NODES, PARALLEL_THRESHOLD};

const INTEGRATE_CHUNK_NODES: usize = PARALLEL_CHUNK_NODES / 2;

#[inline]
#[allow(clippy::too_many_arguments)]
fn displace_chunk(
    pcx: &mut [f32],
    pcy: &mut [f32],
    vcx: &mut [f32],
    vcy: &mut [f32],
    fcx: &[f32],
    fcy: &[f32],
    prx: &[f32],
    pry: &[f32],
    bc: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    cooling: f32,
) -> f32 {
    let mut max_disp = 0.0f32;
    for i in 0..pcx.len() {
        let fx = fcx[i];
        let fy = fcy[i];
        let dfx = fx - prx[i];
        let dfy = fy - pry[i];
        let swing = (dfx * dfx + dfy * dfy).sqrt();
        let boost = bc[i];
        let eff_speed = (global_speed * boost * cooling) / (1.0 + global_speed * swing.sqrt());
        let (dx, dy) = clamp_displacement(
            fx * eff_speed * coeffs.dt,
            fy * eff_speed * coeffs.dt,
            coeffs.max_disp_base * boost.min(2.0),
        );
        pcx[i] += dx;
        pcy[i] += dy;
        vcx[i] = dx;
        vcy[i] = dy;
        max_disp = max_disp.max((dx * dx + dy * dy).sqrt());
    }
    max_disp
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn integrate_fa2(
    px: &mut [f32],
    py: &mut [f32],
    vx: &mut [f32],
    vy: &mut [f32],
    fx: &[f32],
    fy: &[f32],
    prev_fx: &[f32],
    prev_fy: &[f32],
    speed_boost: &[f32],
    global_speed: f32,
    coeffs: Fa2Coeffs,
    drag_pin: Option<(usize, f32, f32)>,
    cooling: f32,
) -> f32 {
    let n = speed_boost.len();
    let max_disp: f32 = {
        #[cfg(not(target_arch = "wasm32"))]
        let value = if n >= PARALLEL_THRESHOLD {
            use rayon::prelude::*;
            px[..n]
                .par_chunks_mut(INTEGRATE_CHUNK_NODES)
                .zip(py[..n].par_chunks_mut(INTEGRATE_CHUNK_NODES))
                .zip(vx[..n].par_chunks_mut(INTEGRATE_CHUNK_NODES))
                .zip(vy[..n].par_chunks_mut(INTEGRATE_CHUNK_NODES))
                .zip(fx[..n].par_chunks(INTEGRATE_CHUNK_NODES))
                .zip(fy[..n].par_chunks(INTEGRATE_CHUNK_NODES))
                .zip(prev_fx[..n].par_chunks(INTEGRATE_CHUNK_NODES))
                .zip(prev_fy[..n].par_chunks(INTEGRATE_CHUNK_NODES))
                .zip(speed_boost[..n].par_chunks(INTEGRATE_CHUNK_NODES))
                .map(
                    |((((((((pcx, pcy), vcx), vcy), fcx), fcy), prx), pry), bc)| {
                        displace_chunk(
                            pcx,
                            pcy,
                            vcx,
                            vcy,
                            fcx,
                            fcy,
                            prx,
                            pry,
                            bc,
                            global_speed,
                            coeffs,
                            cooling,
                        )
                    },
                )
                .reduce(|| 0.0f32, f32::max)
        } else {
            displace_chunk(
                &mut px[..n],
                &mut py[..n],
                &mut vx[..n],
                &mut vy[..n],
                &fx[..n],
                &fy[..n],
                &prev_fx[..n],
                &prev_fy[..n],
                &speed_boost[..n],
                global_speed,
                coeffs,
                cooling,
            )
        };
        #[cfg(target_arch = "wasm32")]
        let value = displace_chunk(
            &mut px[..n],
            &mut py[..n],
            &mut vx[..n],
            &mut vy[..n],
            &fx[..n],
            &fy[..n],
            &prev_fx[..n],
            &prev_fy[..n],
            &speed_boost[..n],
            global_speed,
            coeffs,
            cooling,
        );
        value
    };
    if let Some((pin, pin_x, pin_y)) = drag_pin {
        if pin < n {
            px[pin] = pin_x;
            py[pin] = pin_y;
            vx[pin] = 0.0;
            vy[pin] = 0.0;
        }
    }
    max_disp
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
