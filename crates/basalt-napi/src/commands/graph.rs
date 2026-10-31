use serde_json::Value;

use crate::state::get_state;

pub async fn handle_get_graph(_payload: Value) -> napi::Result<napi::bindgen_prelude::Buffer> {
    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let root_opt = state.vault_root.read().clone();

    let (Some(vault_arc), Some(root)) = (vault_opt, root_opt) else {
        return Ok(napi::bindgen_prelude::Buffer::from(vec![]));
    };

    tokio::task::spawn_blocking(move || {
        let vault = vault_arc.read();
        let tree = basalt_vault::build_flat_tree_warm(&vault, &root);
        let snapshot = basalt_vault::build_graph_snapshot(&vault, &root, &tree)
            .map_err(|e| napi::Error::from_reason(format!("Snapshot build failed: {e}")))?;
        let encoded = basalt_vault::encode_graph_snapshot_binary(&snapshot)
            .map_err(|e| napi::Error::from_reason(format!("Snapshot encode failed: {e}")))?;
        Ok(napi::bindgen_prelude::Buffer::from(encoded))
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("Graph snapshot task failed: {e}")))?
}
