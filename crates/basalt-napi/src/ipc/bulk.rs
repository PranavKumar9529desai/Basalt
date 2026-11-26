//! Bulk (snapshot) endpoints.
//!
//! These return raw snapshot bytes rather than JSON, so they have their own
//! handler type and table. A `Value`-returning dispatcher would force them to
//! encode through JSON just to be re-encoded.

use crate::commands::{get_graph, get_vault_tree};
use crate::State;
use futures::future::BoxFuture;
use serde_json::Value;
use std::sync::Arc;

pub fn h_graph<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Arc<[u8]>>> {
    Box::pin(async move {
        let t0 = crate::ipc::trace::is_enabled().then(std::time::Instant::now);
        let res = get_graph(st).await?;
        if let Some(start) = t0 {
            let elapsed_us = start.elapsed().as_micros() as u64;
            crate::ipc::trace::push(crate::ipc::trace::RustIpcSpan {
                cmd: "get_graph",
                payload_format: "binary",
                payload_bytes: res.0.len(),
                lock_wait_us: 0,
                disk_io_us: 0,
                parse_us: elapsed_us,
                serialize_us: 0,
                rust_total_us: elapsed_us,
            });
        }
        Ok(res.0)
    })
}

pub fn h_tree<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Arc<[u8]>>> {
    Box::pin(async move {
        let t0 = crate::ipc::trace::is_enabled().then(std::time::Instant::now);
        let res = get_vault_tree(st)?;
        if let Some(start) = t0 {
            let elapsed_us = start.elapsed().as_micros() as u64;
            crate::ipc::trace::push(crate::ipc::trace::RustIpcSpan {
                cmd: "get_vault_tree",
                payload_format: "binary",
                payload_bytes: res.0.len(),
                lock_wait_us: 0,
                disk_io_us: 0,
                parse_us: elapsed_us,
                serialize_us: 0,
                rust_total_us: elapsed_us,
            });
        }
        Ok(res.0)
    })
}
