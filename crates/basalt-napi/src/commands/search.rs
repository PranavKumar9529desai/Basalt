use serde_json::Value;

use crate::state::get_state;

pub async fn handle_content_search(payload: Value) -> napi::Result<Value> {
    let query = payload.get("query")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if query.is_empty() {
        return Ok(serde_json::json!({
            "totalHits": 0,
            "files": []
        }));
    }

    let limit = payload.get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(20) as usize;

    let state = get_state();
    let search_opt = state.search.read().clone();
    let Some(search_arc) = search_opt else {
        return Ok(serde_json::json!({
            "totalHits": 0,
            "files": []
        }));
    };

    tokio::task::spawn_blocking(move || {
        let search = search_arc.read();
        let hits = search.search_content_with_options_and_predicate(
            &query,
            limit,
            basalt_types::SearchOptions::default(),
            || false,
        );
        serde_json::to_value(&hits)
            .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}")))
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("Content search task failed: {e}")))?
}

pub async fn handle_file_search(payload: Value) -> napi::Result<Value> {
    let query = payload.get("query")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let limit = payload.get("limit")
        .and_then(|v| v.as_u64())
        .unwrap_or(10) as usize;

    let state = get_state();
    let search_opt = state.search.read().clone();
    let Some(search_arc) = search_opt else {
        return Ok(serde_json::json!([]));
    };

    tokio::task::spawn_blocking(move || {
        let search = search_arc.read();
        let results = search.search_files(&query, limit);
        serde_json::to_value(&results)
            .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}")))
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("File search task failed: {e}")))?
}

pub fn handle_tags(_payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!([]));
    };

    let counts: Vec<serde_json::Value> = vault_arc
        .read()
        .tag_counts()
        .into_iter()
        .map(|(tag, count)| serde_json::json!({ "tag": tag, "count": count }))
        .collect();
    Ok(serde_json::json!(counts))
}
