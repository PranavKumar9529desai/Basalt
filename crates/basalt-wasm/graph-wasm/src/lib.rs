//! Minimal WASM bridge for the graph force layout — runs the simulation off
//! the UI thread in a worker, posting flat position buffers back to WebGL.
//!
//! Exposes a C-ABI surface consumed by `GraphWorker.ts` via
//! vite-plugin-wasm `?init` (same path as `crates/graph-wasm-probe`). Build with
//! `cargo build --target wasm32-unknown-unknown --release` from this crate's
//! directory.
//!
//! Two build paths:
//! - `graph_seed` generates a *synthetic* graph in wasm (proof fallback).
//! - `graph_alloc_edges` + `graph_build` ingest a *real* graph (dense node count +
//!   flat edge pairs) produced on the Rust side by the `get_graph` command.
//!   The worker writes the edge bytes into wasm linear memory, so this path has
//!   zero JS-side graph construction.

use basalt_graph::{ForceGraph, GraphParams, LayoutGraph};
use std::cell::RefCell;

/// ABI return codes (ADR-0140 decision 33): entry points report errors
/// instead of trapping, and a rejected call never mutates the sim, so the
/// worker recovers by simply continuing to tick — no rebuild.
pub const GRAPH_OK: i32 = 0;
/// No graph has been seeded/built yet.
pub const GRAPH_ERR_NO_STATE: i32 = 1;
/// A non-finite (NaN/infinite) input was rejected; state untouched.
pub const GRAPH_ERR_NON_FINITE: i32 = 2;
/// Node index out of range; state untouched.
pub const GRAPH_ERR_INDEX: i32 = 3;
/// Edge-buffer problem (not allocated, offset mismatch, count overflow).
pub const GRAPH_ERR_BUILD: i32 = 4;

struct GraphState {
    graph: ForceGraph,
    /// Edge list as `(u, v)` pairs; laid out contiguously so `graph_edges_ptr`
    /// reads as a flat `u32` array of length `edge_count * 2`.
    edges: Vec<(u32, u32)>,
}

thread_local! {
    static STATE: RefCell<Option<GraphState>> = const { RefCell::new(None) };
    /// Flat `u32` buffer that holds edges written from JS via
    /// `graph_alloc_edges`. Held in a `thread_local!` (not a `static mut`) so the
    /// pointer returned to JS stays valid for the alloc→write→build sequence
    /// without risking data-race UB or leaking on re-alloc.
    static EDGE_BUF: RefCell<Option<Vec<u32>>> = const { RefCell::new(None) };
}

/// 1 when this artifact was built with wasm SIMD128 (`-C
/// target-feature=+simd128`, set for every build of this crate in
/// `.cargo/config.toml`). `verify.mjs` asserts this so a scalar rebuild can
/// never silently take the committed artifact's place.
#[no_mangle]
pub extern "C" fn graph_wasm_simd() -> u32 {
    u32::from(cfg!(target_feature = "simd128"))
}

/// Allocate a `u32` buffer for `capacity` edges (2 * capacity slots) and return
/// its linear-memory offset. The worker copies the flat edge array here, then
/// calls `graph_build` with this offset. Returns 0 when `capacity * 2`
/// overflows or allocation fails — a valid buffer never sits at offset 0.
#[no_mangle]
pub extern "C" fn graph_alloc_edges(capacity: u32) -> u32 {
    let Some(slots) = capacity.checked_mul(2).map(|s| s as usize) else {
        return 0;
    };
    EDGE_BUF.with(|b| {
        let buf = vec![0u32; slots];
        let ptr = buf.as_ptr() as u32;
        *b.borrow_mut() = Some(buf);
        ptr
    })
}

/// Build a synthetic random graph of `n` nodes, each linked to `degree` random
/// others, and create the simulator with default params (theta = 2.0).
#[no_mangle]
pub extern "C" fn graph_seed(n: u32, degree: u32, seed: u32) {
    let mut rng_state: u64 = if seed == 0 {
        0x9E37_79B9_7F4A_7C15
    } else {
        seed as u64
    };
    let mut rng = || {
        rng_state ^= rng_state << 13;
        rng_state ^= rng_state >> 7;
        rng_state ^= rng_state << 17;
        rng_state
    };

    let n_usize = n as usize;
    let mut edges: Vec<(u32, u32)> = Vec::with_capacity(n_usize * degree as usize);
    let mut degree_count = vec![0u32; n_usize];
    for i in 0..n {
        for _ in 0..degree {
            let j = (rng() % n as u64) as u32;
            if j != i {
                edges.push((i, j));
                degree_count[i as usize] += 1;
                degree_count[j as usize] += 1;
            }
        }
    }

    let layout = LayoutGraph::new(n_usize, edges.clone(), degree_count, vec![0u8; n_usize]);
    let graph = ForceGraph::new(&layout, GraphParams::default());
    STATE.with(|s| *s.borrow_mut() = Some(GraphState { graph, edges }));
}

/// Build the simulator from a real graph: `edges_offset` is the linear-memory
/// byte offset returned by `graph_alloc_edges`. The edge data is read from the
/// owned `EDGE_BUF`, not from a caller-supplied raw pointer. Returns
/// `GRAPH_OK` on success or `GRAPH_ERR_BUILD` without touching existing
/// state — entry points never trap on caller error (ADR-0140 §33).
#[no_mangle]
pub extern "C" fn graph_build(node_count: u32, edges_offset: u32, edge_count: u32) -> i32 {
    EDGE_BUF.with(|b| {
        let edge_buf = b.borrow();
        let Some(buf) = edge_buf.as_ref() else {
            return GRAPH_ERR_BUILD;
        };

        // SAFETY: `edges_offset` must equal `buf.as_ptr() as u32` (the linear-memory
        // byte address of the buffer we own). We verify this and derive the slice from
        // our Vec — no raw pointer from the caller is ever dereferenced.
        if edges_offset != buf.as_ptr() as u32 {
            return GRAPH_ERR_BUILD;
        }

        let Some(slots) = (edge_count as usize).checked_mul(2) else {
            return GRAPH_ERR_BUILD;
        };
        if slots > buf.len() {
            return GRAPH_ERR_BUILD;
        }
        let slice = &buf[..slots];
        let mut edges: Vec<(u32, u32)> = Vec::with_capacity(slots / 2);
        let mut degree = vec![0u32; node_count as usize];
        let mut i = 0;
        while i + 1 < slice.len() {
            let u = slice[i];
            let v = slice[i + 1];
            if (u as usize) < (node_count as usize) && (v as usize) < (node_count as usize) {
                edges.push((u, v));
                degree[u as usize] += 1;
                degree[v as usize] += 1;
            }
            i += 2;
        }
        let layout = LayoutGraph::new(
            node_count as usize,
            edges.clone(),
            degree,
            vec![0u8; node_count as usize],
        );
        let graph = ForceGraph::new(&layout, GraphParams::default());
        STATE.with(|s| *s.borrow_mut() = Some(GraphState { graph, edges }));
        GRAPH_OK
    })
}

/// Advance the layout one fixed timestep (forces scaled by the cooling alpha).
#[no_mangle]
pub extern "C" fn graph_step() {
    STATE.with(|s| {
        if let Some(st) = s.borrow_mut().as_mut() {
            st.graph.step();
        }
    });
}

/// Advance one timestep by at most `budget` work items (tree insertions +
/// repulsion bodies + link edges); un-splittable chunks may overshoot by
/// one chunk (ADR-0140 §30). Returns 1 when the step completed (or no
/// graph exists — a no-op), 0 when more ticks are needed. Alpha decays
/// once per completed step regardless of tick count, so ticked physics is
/// identical to `graph_step`. The worker converts a millisecond frame
/// budget into a work-item budget from measured tick times.
#[no_mangle]
pub extern "C" fn graph_step_budgeted(budget: u32) -> u32 {
    STATE.with(|s| match s.borrow_mut().as_mut() {
        Some(st) => u32::from(st.graph.step_budgeted(budget as usize)),
        None => 1,
    })
}

/// Cumulative Barnes-Hut subtrees dropped at the 256-entry traversal stack
/// bound since the last `graph_reset_drops` (ADR-0140 §33). The verify
/// harness asserts this stays 0 at 25k nodes.
#[no_mangle]
pub extern "C" fn graph_bh_drops() -> u32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.graph.bh_drops().min(u32::MAX as u64) as u32)
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn graph_reset_drops() {
    STATE.with(|s| {
        if let Some(st) = s.borrow().as_ref() {
            st.graph.reset_bh_drops();
        }
    });
}

#[no_mangle]
pub extern "C" fn graph_node_count() -> u32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.graph.node_count() as u32)
            .unwrap_or(0)
    })
}

#[no_mangle]
pub extern "C" fn graph_edge_count() -> u32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.edges.len() as u32)
            .unwrap_or(0)
    })
}

/// Pointer (wasm linear-memory offset) to the flat `f32` position buffer
/// `[x0, y0, x1, y1, ...]`; length = `graph_node_count() * 2`.
#[no_mangle]
pub extern "C" fn graph_positions_ptr() -> *const f32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.graph.positions().as_ptr())
            .unwrap_or(std::ptr::null())
    })
}

/// Pointer to the flat `u32` edge buffer `[u0, v0, u1, v1, ...]`;
/// length = `graph_edge_count() * 2`.
#[no_mangle]
pub extern "C" fn graph_edges_ptr() -> *const u32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.edges.as_ptr() as *const u32)
            .unwrap_or(std::ptr::null())
    })
}

/// Current cooling factor: 1.0 = full force, decays toward ALPHA_MIN as the
/// layout settles. The worker stops ticking once this drops below ~0.03.
#[no_mangle]
pub extern "C" fn graph_alpha() -> f32 {
    STATE.with(|s| {
        s.borrow()
            .as_ref()
            .map(|st| st.graph.alpha())
            .unwrap_or(0.0)
    })
}

/// Restart the layout (e.g. after a node drag) so it re-settles.
#[no_mangle]
pub extern "C" fn graph_reheat() {
    STATE.with(|s| {
        if let Some(st) = s.borrow_mut().as_mut() {
            st.graph.reheat();
        }
    });
}

/// Pin a node to a world position (used while dragging) and zero its velocity.
/// Returns `GRAPH_ERR_NON_FINITE` for NaN/infinite coordinates and
/// `GRAPH_ERR_INDEX` for an out-of-range node — either way the sim state is
/// untouched and the next tick recovers without a rebuild (ADR-0140 §33).
#[no_mangle]
pub extern "C" fn graph_set_position(index: u32, x: f32, y: f32) -> i32 {
    if !x.is_finite() || !y.is_finite() {
        return GRAPH_ERR_NON_FINITE;
    }
    STATE.with(|s| {
        let mut state = s.borrow_mut();
        let Some(st) = state.as_mut() else {
            return GRAPH_ERR_NO_STATE;
        };
        if index as usize >= st.graph.node_count() {
            return GRAPH_ERR_INDEX;
        }
        st.graph.set_position(index as usize, x, y);
        GRAPH_OK
    })
}

/// Unpin any active node drag pin and let the graph settle naturally.
#[no_mangle]
pub extern "C" fn graph_unpin() {
    STATE.with(|s| {
        if let Some(st) = s.borrow_mut().as_mut() {
            st.graph.unpin();
        }
    });
}

/// Dynamically update physics parameters (repel, spring distance, link strength, gravity).
/// Any non-finite component rejects the whole update with
/// `GRAPH_ERR_NON_FINITE` and leaves the previous params in place.
#[no_mangle]
pub extern "C" fn graph_set_params(
    repulsion: f32,
    spring_length: f32,
    spring_strength: f32,
    gravity: f32,
) -> i32 {
    if !repulsion.is_finite()
        || !spring_length.is_finite()
        || !spring_strength.is_finite()
        || !gravity.is_finite()
    {
        return GRAPH_ERR_NON_FINITE;
    }
    STATE.with(|s| {
        let mut state = s.borrow_mut();
        let Some(st) = state.as_mut() else {
            return GRAPH_ERR_NO_STATE;
        };
        st.graph
            .update_params(repulsion, spring_length, spring_strength, gravity);
        GRAPH_OK
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node0() -> (f32, f32) {
        STATE.with(|s| {
            let st = s.borrow();
            let st = st.as_ref().expect("state seeded");
            (st.graph.positions()[0], st.graph.positions()[1])
        })
    }

    #[test]
    fn non_finite_inputs_rejected_without_mutating_state() {
        graph_seed(8, 2, 1);
        let before = node0();
        assert_eq!(graph_set_position(0, f32::NAN, 0.0), GRAPH_ERR_NON_FINITE);
        assert_eq!(
            graph_set_position(0, 0.0, f32::INFINITY),
            GRAPH_ERR_NON_FINITE
        );
        assert_eq!(node0(), before, "rejected pin must not move the node");
        assert_eq!(
            graph_set_params(f32::NAN, 250.0, 1.0, 0.1),
            GRAPH_ERR_NON_FINITE
        );
        assert_eq!(
            graph_set_params(1000.0, 250.0, 1.0, f32::NEG_INFINITY),
            GRAPH_ERR_NON_FINITE
        );
        // Sim recovers without rebuild: valid calls and ticks still work.
        assert_eq!(graph_set_position(0, 5.0, 6.0), GRAPH_OK);
        assert_eq!(node0(), (5.0, 6.0));
        assert_eq!(graph_set_params(1000.0, 250.0, 1.0, 0.1), GRAPH_OK);
        graph_step();
        STATE.with(|s| {
            let st = s.borrow();
            let pos = st.as_ref().expect("state").graph.positions();
            assert!(pos.iter().all(|p| p.is_finite()));
        });
    }

    #[test]
    fn out_of_range_index_rejected() {
        graph_seed(4, 1, 1);
        assert_eq!(graph_set_position(4, 0.0, 0.0), GRAPH_ERR_INDEX);
        assert_eq!(graph_set_position(3, 0.0, 0.0), GRAPH_OK);
    }

    #[test]
    fn build_without_alloc_is_error_not_trap() {
        STATE.with(|s| *s.borrow_mut() = None);
        EDGE_BUF.with(|b| *b.borrow_mut() = None);
        assert_eq!(graph_build(1, 1234, 0), GRAPH_ERR_BUILD);
        assert_eq!(
            graph_alloc_edges(u32::MAX),
            0,
            "overflow capacity must fail cleanly"
        );
    }

    #[test]
    fn budgeted_step_completes_and_reports_drops() {
        graph_seed(64, 2, 1);
        graph_reset_drops();
        let mut ticks = 0u32;
        while graph_step_budgeted(4) == 0 {
            ticks += 1;
            assert!(ticks < 100_000, "budgeted step never completed");
        }
        assert!(ticks > 0, "tiny budget should need multiple ticks");
        assert_eq!(graph_bh_drops(), 0);
        assert_eq!(graph_step_budgeted(u32::MAX), 1);
    }
}
