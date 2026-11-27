use futures::FutureExt;
use serde_json::Value;

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    crate::ipc_stats::record_call(&payload, false);
    let spec = crate::ipc::manifest::find(cmd)
        .ok_or_else(|| napi::Error::from_reason(format!("Unknown command: {cmd}")))?;
    let st = crate::get_state();
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, payload))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(napi::Error::from_reason(panic_message(panic))),
    }
}

fn panic_message(payload: Box<dyn std::any::Any + Send>) -> String {
    if let Some(message) = payload.downcast_ref::<&str>() {
        (*message).to_string()
    } else if let Some(message) = payload.downcast_ref::<String>() {
        message.clone()
    } else {
        "native handler panicked".to_string()
    }
}

pub async fn route_invoke_binary(cmd: &str, payload: Value) -> napi::Result<std::sync::Arc<[u8]>> {
    crate::ipc_stats::record_call(&payload, true);
    let spec = crate::ipc::manifest::find_bulk(cmd)
        .ok_or_else(|| napi::Error::from_reason(format!("Unknown binary command: {cmd}")))?;
    let st = crate::get_state();
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, payload))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(napi::Error::from_reason(panic_message(panic))),
    }
}

/// Serve a cached snapshot without touching the builder.
///
/// The data-plane fast path: a hit hands V8 an external view over the cached
/// `Arc<[u8]>` (zero copies) instead of cloning it into a fresh `Buffer`.
/// `None` means "miss — call `invoke_binary`", which is allowed to copy.
pub fn cached_binary(cmd: &str) -> napi::Result<Option<std::sync::Arc<[u8]>>> {
    let tracing = crate::ipc::trace::is_enabled();
    let t0 = tracing.then(std::time::Instant::now);
    let state = crate::get_state();
    let session = state
        .session()
        .map_err(|e| napi::Error::from_reason(e.to_string()))?;
    let (static_cmd, out) = match cmd {
        "get_vault_tree" => {
            let vault = session.vault.read();
            (
                "get_vault_tree",
                session
                    .cached_tree(&state.cached_tree, &vault)
                    .map(|(_, bytes)| bytes),
            )
        }
        "get_graph" => ("get_graph", session.current_cached_graph_snapshot()),
        _ => ("", None),
    };
    if let (Some(start), Some(bytes)) = (t0, out.as_ref()) {
        crate::ipc::trace::push(crate::ipc::trace::RustIpcSpan {
            cmd: static_cmd,
            payload_format: "cached-binary",
            payload_bytes: bytes.len(),
            lock_wait_us: 0,
            disk_io_us: 0,
            parse_us: 0,
            serialize_us: 0,
            rust_total_us: start.elapsed().as_micros() as u64,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod seam_tests {
    use super::*;

    #[test]
    fn route_invoke_rejects_unknown_fields_on_strict_endpoints() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let err = rt
            .block_on(route_invoke(
                "boot",
                serde_json::json!({ "unexpected": true }),
            ))
            .unwrap_err();
        assert!(err.to_string().contains("unexpected"), "{err}");
    }

    #[test]
    fn route_invoke_rejects_snake_vs_camel_drift_on_create_new_vault() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let err = rt
            .block_on(route_invoke(
                "create_new_vault",
                serde_json::json!({ "parentPath": "/tmp", "name": "v" }),
            ))
            .unwrap_err();
        assert!(err.to_string().contains("parentPath"), "{err}");
    }

    #[test]
    fn route_invoke_diff_recovery_uses_wire_u64_strictly() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let err = rt
            .block_on(route_invoke(
                "diff_recovery_versions",
                serde_json::json!({ "path": "a.md", "newer_timestamp": "not-a-number" }),
            ))
            .unwrap_err();
        assert!(err.to_string().contains("u64"), "{err}");
    }

    #[test]
    fn route_invoke_save_note_requires_content() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let err = rt
            .block_on(route_invoke(
                "save_note",
                serde_json::json!({ "path": "a.md" }),
            ))
            .unwrap_err();
        assert!(err.to_string().contains("content"), "{err}");
    }
}
