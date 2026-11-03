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
        let res = get_graph(st).await?;
        Ok(res.0)
    })
}

pub fn h_tree<'a>(
    st: State<'a, crate::AppState>,
    _payload: Value,
) -> BoxFuture<'a, napi::Result<Arc<[u8]>>> {
    Box::pin(async move {
        let res = get_vault_tree(st)?;
        Ok(res.0)
    })
}
