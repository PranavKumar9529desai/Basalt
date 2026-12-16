use futures::FutureExt;
use serde_json::Value;

/// Run one endpoint handler. Heavy bodies (manifest audit) execute on
/// tokio's blocking pool — polled to completion on a blocking thread —
/// never inline on an async worker; light handlers keep the catch-unwind
/// poll on the current task. `get_state()` is `&'static`, which is what
/// the blocking closure requires.
async fn run_handler(
    spec: &'static crate::ipc::contract::EndpointSpec,
    payload: Value,
) -> napi::Result<Value> {
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, payload))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(napi::Error::from_reason(panic_message(join.into_panic()))),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, payload))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(napi::Error::from_reason(panic_message(panic))),
    }
}

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    crate::ipc_stats::record_call(&payload, false);
    let spec = crate::ipc::manifest::find(cmd)
        .ok_or_else(|| napi::Error::from_reason(format!("Unknown command: {cmd}")))?;
    run_handler(spec, payload).await
}

/// Coded route for the direct transport (ADR-0140 decisions 9–10).
///
/// Endpoints with a coded twin answer their own `{ ok, value|error }`
/// envelope from the typed `AppError` variant; legacy endpoints fall back
/// to the ordinary route and their error string is mapped to a code here,
/// in Rust, so the transport still surfaces codes — never prefixes.
/// Never returns `Err`: unknown commands and panics become envelopes too.
pub async fn route_invoke_coded(cmd: &str, payload: Value) -> Value {
    use crate::ipc::contract::{err_envelope, ok_envelope};
    use crate::ipc::error_code::coded_error_of_message;
    if let Some(spec) = crate::ipc::manifest::find_coded(cmd) {
        crate::ipc_stats::record_call(&payload, false);
        return match run_handler(spec, payload).await {
            Ok(value) => value,
            Err(error) => err_envelope(&coded_error_of_message(&error.to_string())),
        };
    }
    match route_invoke(cmd, payload).await {
        Ok(value) => ok_envelope(value),
        Err(error) => err_envelope(&coded_error_of_message(&error.to_string())),
    }
}

/// Coded byte-input route: JSON args plus one raw blob, envelope out.
pub async fn route_invoke_bytes_coded(cmd: &str, payload: Value, bytes: Vec<u8>) -> Value {
    use basalt_types::{CodedError, ErrorCode};

    use crate::ipc::contract::err_envelope;
    crate::ipc_stats::record_call(&payload, false);
    let Some(spec) = crate::ipc::manifest::find_bytes(cmd) else {
        return err_envelope(&CodedError {
            code: ErrorCode::UnknownCommand,
            message: format!("Unknown command: {cmd}"),
        });
    };
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, payload, bytes))
        })
        .await
        {
            Ok(value) => value,
            Err(join) => err_envelope(&CodedError {
                code: ErrorCode::Internal,
                message: panic_message(join.into_panic()),
            }),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, payload, bytes))
        .catch_unwind()
        .await;
    match outcome {
        Ok(value) => value,
        Err(panic) => err_envelope(&CodedError {
            code: ErrorCode::Internal,
            message: panic_message(panic),
        }),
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
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, payload))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(napi::Error::from_reason(panic_message(join.into_panic()))),
        };
    }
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
            let sort_order = state.effective_file_sort_order();
            (
                "get_vault_tree",
                session
                    .cached_tree(&state.cached_tree, &vault, Some(sort_order))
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

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
    }

    #[test]
    fn route_invoke_rejects_unknown_fields_on_strict_endpoints() {
        let rt = runtime();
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
        let rt = runtime();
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
        let rt = runtime();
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
        let rt = runtime();
        let err = rt
            .block_on(route_invoke(
                "save_note",
                serde_json::json!({ "path": "a.md" }),
            ))
            .unwrap_err();
        assert!(err.to_string().contains("content"), "{err}");
    }

    #[test]
    fn route_invoke_coded_surfaces_conflict_as_a_code() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (_root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = runtime();
        let envelope = rt.block_on(route_invoke_coded(
            "save_note_with_rev",
            serde_json::json!({
                "path": "a.md",
                "content": "stale writer\n",
                "expected_rev": "00000000000000000000000000000000"
            }),
        ));
        assert_eq!(envelope["ok"], serde_json::json!(false), "{envelope}");
        assert_eq!(
            envelope["error"]["code"],
            serde_json::json!("conflict"),
            "{envelope}"
        );
        let message = envelope["error"]["message"].as_str().unwrap();
        assert!(!message.starts_with("CONFLICT:"), "{message}");
    }

    #[test]
    fn route_invoke_coded_unknown_command_is_an_envelope_not_a_throw() {
        let rt = runtime();
        let envelope = rt.block_on(route_invoke_coded("no_such_command", serde_json::json!({})));
        assert_eq!(envelope["ok"], serde_json::json!(false), "{envelope}");
        assert_eq!(
            envelope["error"]["code"],
            serde_json::json!("unknown_command"),
            "{envelope}"
        );
    }

    #[test]
    fn route_invoke_coded_serves_the_metadata_bundle() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (_root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = runtime();
        let envelope = rt.block_on(route_invoke_coded(
            "get_metadata_bundle",
            serde_json::json!({ "path": "b.md" }),
        ));
        assert_eq!(envelope["ok"], serde_json::json!(true), "{envelope}");
        let backlinks = envelope["value"]["backlinks"]
            .as_array()
            .expect("backlinks");
        assert!(
            backlinks
                .iter()
                .any(|row| row["path"].as_str().is_some_and(|p| p.ends_with("a.md"))),
            "a.md links [[b]] so it must backlink b.md: {envelope}"
        );
        assert!(envelope["value"]["rev"]
            .as_str()
            .is_some_and(|r| !r.is_empty()));
    }

    struct SessionReset(Option<std::sync::Arc<crate::core::session::VaultSession>>);

    impl SessionReset {
        fn new() -> Self {
            Self(crate::get_state().session.read().clone())
        }
    }

    impl Drop for SessionReset {
        fn drop(&mut self) {
            *crate::get_state().session.write() = self.0.clone();
        }
    }

    #[test]
    fn route_invoke_keeps_a_held_index_when_a_second_handle_opens_it() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let dir = tempfile::tempdir().unwrap();
        let vault = dir.path().join("vault");
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::write(vault.join("held.md"), "# Held\n\nheldterm needle\n").unwrap();
        let index_dir = dir.path().join("index");
        {
            let first =
                basalt_search::tantivy::index::TantivyIndex::open_or_create(&index_dir).unwrap();
            first
                .update_document(
                    "held.md",
                    "held",
                    "heldterm needle",
                    "",
                    Some(basalt_types::DocumentKind::Markdown),
                )
                .unwrap();
            first.commit().unwrap();
        }
        let search =
            basalt_search::SearchState::open_fast(&index_dir, &vault, vec!["held.md".into()])
                .unwrap();

        let meta_before = std::fs::read(index_dir.join("meta.json")).unwrap();
        let Err(error) = basalt_search::tantivy::index::TantivyIndex::open_or_create(&index_dir)
        else {
            panic!("a second open must fail while the first instance holds the writer");
        };
        assert!(
            error.to_string().to_lowercase().contains("lock"),
            "the busy writer must be reported as a lock error: {error}"
        );
        assert_eq!(
            std::fs::read(index_dir.join("meta.json")).unwrap(),
            meta_before,
            "the first instance's index bytes must survive"
        );
        assert!(index_dir.join(".tantivy-writer.lock").exists());

        let session = std::sync::Arc::new(crate::core::session::VaultSession::new(
            vault,
            basalt_types::GenerationSource::new(0).token(),
        ));
        *session.search.write() = Some(search);
        *crate::get_state().session.write() = Some(session);

        let rt = runtime();
        let payload = rt
            .block_on(route_invoke(
                "search_content",
                serde_json::json!({ "query": "heldterm", "limit": 10 }),
            ))
            .unwrap();
        assert_eq!(payload["totalHits"].as_u64(), Some(1), "{payload}");
        assert!(
            payload["files"]
                .as_array()
                .is_some_and(|rows| rows.iter().any(|f| f["path"] == "held.md")),
            "the held index must still answer search_content: {payload}"
        );
        let observed = rt
            .block_on(route_invoke(
                "search_files",
                serde_json::json!({ "query": "held", "limit": 10 }),
            ))
            .unwrap();
        assert!(
            observed
                .as_array()
                .is_some_and(|rows| rows.iter().any(|f| f["path"] == "held.md")),
            "the follow-up observe call must see the note: {observed}"
        );
    }
}
