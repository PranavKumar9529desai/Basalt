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
    let mut search_opt = state.search.read().clone();
    if search_opt.is_none() {
        for _ in 0..20 {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            search_opt = state.search.read().clone();
            if search_opt.is_some() {
                break;
            }
        }
    }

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
    let mut search_opt = state.search.read().clone();
    if search_opt.is_none() {
        for _ in 0..20 {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            search_opt = state.search.read().clone();
            if search_opt.is_some() {
                break;
            }
        }
    }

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

pub async fn handle_dql_query(payload: Value) -> napi::Result<Value> {
    let dql = payload.get("dql")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!({
            "columns": [],
            "rows": []
        }));
    };

    tokio::task::spawn_blocking(move || {
        let vault = vault_arc.read();
        match basalt_tables::execute_query(&vault, &dql) {
            Ok(result) => serde_json::to_value(&result)
                .map_err(|e| napi::Error::from_reason(format!("Serialization failed: {e}"))),
            Err(e) => Err(napi::Error::from_reason(format!("DQL query error: {e}"))),
        }
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("DQL query task failed: {e}")))?
}

pub fn handle_autocomplete_links(payload: Value) -> napi::Result<Value> {
    let prefix = payload.get("prefix")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!([]));
    };

    let suggestions = vault_arc.read().link_suggestions(prefix);
    let rows: Vec<serde_json::Value> = suggestions
        .into_iter()
        .map(|(path, title)| serde_json::json!({ "path": path, "title": title }))
        .collect();
    Ok(serde_json::json!(rows))
}

pub fn handle_autocomplete_tags(payload: Value) -> napi::Result<Value> {
    let prefix = payload.get("prefix")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();

    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!([]));
    };

    let tags: Vec<String> = vault_arc
        .read()
        .all_tags()
        .into_iter()
        .filter(|t| t.to_lowercase().starts_with(&prefix))
        .collect();
    Ok(serde_json::json!(tags))
}

pub async fn handle_get_tasks(payload: Value) -> napi::Result<Value> {
    let state = get_state();
    let vault_opt = state.vault.read().clone();
    let Some(vault_arc) = vault_opt else {
        return Ok(serde_json::json!({ "columns": [], "rows": [] }));
    };

    let query: Option<basalt_tables::TaskQuery> = payload.get("query")
        .and_then(|v| serde_json::from_value(v.clone()).ok());

    tokio::task::spawn_blocking(move || {
        let plan = basalt_tables::TaskPlan::from_query(query.as_ref())
            .map_err(|e| napi::Error::from_reason(format!("Task plan error: {e}")))?;
        let tasks = {
            let guard = vault_arc.read();
            basalt_tables::collect_matching_tasks(&guard, &plan)
        };
        let res = basalt_tables::execute_collected_tasks(tasks, &plan)
            .map_err(|e| napi::Error::from_reason(format!("Task execution error: {e}")))?;
        serde_json::to_value(&res)
            .map_err(|e| napi::Error::from_reason(format!("Task serialization error: {e}")))
    })
    .await
    .map_err(|e| napi::Error::from_reason(format!("Task query task failed: {e}")))?
}
