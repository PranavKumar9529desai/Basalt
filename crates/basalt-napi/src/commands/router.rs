use std::sync::Arc;

use basalt_types::{CodedError, ErrorCode};
use futures::FutureExt;
use serde_json::value::RawValue;
use serde_json::Value;

use crate::ipc::contract::{
    err_envelope, ok_envelope, BinaryBodyResponse, HandlerOutput, JsonPayload,
};
use crate::ipc::error_code::FRAME_ERROR_INVALID_FRAME;
use crate::ipc::frame::{
    decode_frame_with_limits, encode_binary_response_with_limits,
    encode_coded_error_frame_with_limits, encode_error_frame,
    encode_json_payload_frame_with_limits, parse_request_payload, FrameEncodeError, FrameIdentity,
    FrameLimits, DirectFrameKind, DIRECT_FRAME_HAS_BINARY,
};

/// Run one endpoint handler with panic isolation, returning a typed `CodedError`.
async fn run_handler(
    spec: &'static crate::ipc::contract::EndpointSpec,
    raw: Box<RawValue>,
) -> Result<HandlerOutput, CodedError> {
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, &raw))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(internal_panic(join.into_panic())),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, &raw))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(internal_panic(panic)),
    }
}

async fn run_bytes(
    spec: &'static crate::ipc::contract::ByteEndpointSpec,
    raw: Box<RawValue>,
    bytes: Vec<u8>,
) -> Result<HandlerOutput, CodedError> {
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, &raw, bytes))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(internal_panic(join.into_panic())),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, &raw, bytes))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(internal_panic(panic)),
    }
}

async fn run_bulk(
    spec: &'static crate::ipc::contract::BulkEndpointSpec,
    raw: Box<RawValue>,
) -> Result<Arc<[u8]>, CodedError> {
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, &raw))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(internal_panic(join.into_panic())),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, &raw))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(internal_panic(panic)),
    }
}

async fn run_binary_body(
    spec: &'static crate::ipc::contract::BinaryBodyEndpointSpec,
    raw: Box<RawValue>,
) -> Result<BinaryBodyResponse, CodedError> {
    let st: &'static crate::AppState = crate::get_state();
    if spec.heavy {
        let handler = spec.handler;
        return match tokio::task::spawn_blocking(move || {
            futures::executor::block_on(handler(st, &raw))
        })
        .await
        {
            Ok(result) => result,
            Err(join) => Err(internal_panic(join.into_panic())),
        };
    }
    let outcome = std::panic::AssertUnwindSafe((spec.handler)(st, &raw))
        .catch_unwind()
        .await;
    match outcome {
        Ok(result) => result,
        Err(panic) => Err(internal_panic(panic)),
    }
}

fn internal_panic(payload: Box<dyn std::any::Any + Send>) -> CodedError {
    CodedError {
        code: ErrorCode::Internal,
        message: panic_message(payload),
    }
}

fn unknown_command(cmd: &str) -> CodedError {
    CodedError {
        code: ErrorCode::UnknownCommand,
        message: format!("Unknown command: {cmd}"),
    }
}

fn json_payload_to_value(payload: JsonPayload) -> Result<Value, CodedError> {
    let mut bytes = Vec::with_capacity(payload.reserve().min(1 << 20));
    payload
        .write_into(&mut bytes)
        .map_err(|error| CodedError {
            code: ErrorCode::Internal,
            message: error.to_string(),
        })?;
    serde_json::from_slice(&bytes).map_err(|error| CodedError {
        code: ErrorCode::Internal,
        message: error.to_string(),
    })
}

fn output_to_value(output: HandlerOutput) -> Result<Value, CodedError> {
    match output {
        HandlerOutput::Json(payload) => json_payload_to_value(payload),
        HandlerOutput::Binary(_) | HandlerOutput::BinaryBody { .. } => Err(CodedError {
            code: ErrorCode::Internal,
            message: "endpoint returned a non-JSON response".to_string(),
        }),
    }
}

pub async fn route_invoke(cmd: &str, payload: Value) -> napi::Result<Value> {
    crate::ipc_stats::record_call(&payload, false);
    let spec = crate::ipc::manifest::find(cmd)
        .ok_or_else(|| napi::Error::from_reason(format!("Unknown command: {cmd}")))?;
    let raw = serde_json::value::to_raw_value(&payload)
        .map_err(|error| napi::Error::from_reason(error.to_string()))?;
    let output = run_handler(spec, raw)
        .await
        .map_err(|error| napi::Error::from_reason(error.message))?;
    output_to_value(output).map_err(|error| napi::Error::from_reason(error.message))
}

/// Coded route: every endpoint in the unified `ENDPOINTS` manifest answers
/// its typed `CodedError` directly — no twin table, no string fallback.
pub async fn route_invoke_coded(cmd: &str, payload: Value) -> Value {
    crate::ipc_stats::record_call(&payload, false);
    let Some(spec) = crate::ipc::manifest::find(cmd) else {
        return err_envelope(&unknown_command(cmd));
    };
    let raw = match serde_json::value::to_raw_value(&payload) {
        Ok(raw) => raw,
        Err(error) => {
            return err_envelope(&CodedError {
                code: ErrorCode::Internal,
                message: error.to_string(),
            })
        }
    };
    match run_handler(spec, raw).await.and_then(output_to_value) {
        Ok(value) => ok_envelope(value),
        Err(error) => err_envelope(&error),
    }
}

/// Coded byte-input route: JSON args plus one raw blob, envelope out.
pub async fn route_invoke_bytes_coded(cmd: &str, payload: Value, bytes: Vec<u8>) -> Value {
    crate::ipc_stats::record_call(&payload, false);
    let Some(spec) = crate::ipc::manifest::find_bytes(cmd) else {
        return err_envelope(&unknown_command(cmd));
    };
    let raw = match serde_json::value::to_raw_value(&payload) {
        Ok(raw) => raw,
        Err(error) => {
            return err_envelope(&CodedError {
                code: ErrorCode::Internal,
                message: error.to_string(),
            })
        }
    };
    match run_bytes(spec, raw, bytes).await.and_then(output_to_value) {
        Ok(value) => ok_envelope(value),
        Err(error) => err_envelope(&error),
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

pub async fn route_invoke_binary(cmd: &str, payload: Value) -> napi::Result<Arc<[u8]>> {
    crate::ipc_stats::record_call(&payload, true);
    let spec = crate::ipc::manifest::find_bulk(cmd)
        .ok_or_else(|| napi::Error::from_reason(format!("Unknown binary command: {cmd}")))?;
    let raw = serde_json::value::to_raw_value(&payload)
        .map_err(|error| napi::Error::from_reason(error.to_string()))?;
    run_bulk(spec, raw)
        .await
        .map_err(|error| napi::Error::from_reason(error.message))
}

/// Dispatch result produced by a framed handler before wire encoding.
pub type FramedDispatchResult = HandlerOutput;

/// Decode, validate, dispatch, panic-isolate, and encode one v5 direct frame.
pub async fn route_framed(input: &[u8]) -> Vec<u8> {
    route_framed_with_options(input, FrameLimits::DEFAULT, None).await
}

const STALE_GENERATION: &str = "stale_generation";

fn is_handshake_command(cmd: &str) -> bool {
    matches!(
        cmd,
        "boot" | "set_vault" | "open_vault" | "create_new_vault" | "clear_vault"
    )
}

fn current_wire_identity(identity_override: Option<(u32, u32)>) -> (u32, u32) {
    identity_override.unwrap_or_else(|| {
        let epoch = crate::get_state().session_epoch();
        (epoch.core_instance_id, epoch.vault_epoch)
    })
}

/// Same as [`route_framed`] with injectable payload limits and optional
/// response identity override (used by epoch fencing and parity tests).
pub async fn route_framed_with_options(
    input: &[u8],
    limits: FrameLimits,
    identity_override: Option<(u32, u32)>,
) -> Vec<u8> {
    route_framed_inner(input, limits, identity_override, dispatch_manifest).await
}

async fn route_framed_inner<F, Fut>(
    input: &[u8],
    limits: FrameLimits,
    identity_override: Option<(u32, u32)>,
    dispatch: F,
) -> Vec<u8>
where
    F: FnOnce(String, Box<RawValue>, Option<Vec<u8>>) -> Fut,
    Fut: std::future::Future<Output = Result<FramedDispatchResult, CodedError>>,
{
    let frame = match decode_frame_with_limits(input, limits) {
        Ok(frame) => frame,
        Err(error) => {
            return encode_error_frame(error.identity, FRAME_ERROR_INVALID_FRAME, &error.message);
        }
    };
    let malformed_identity = match identity_override {
        Some((core_instance_id, vault_epoch)) => FrameIdentity {
            request_id: frame.identity.request_id,
            core_instance_id,
            vault_epoch,
        },
        None => frame.identity,
    };
    let request = match parse_request_payload(&frame) {
        Ok(req) => req,
        Err(error) => {
            return encode_error_frame(
                malformed_identity,
                FRAME_ERROR_INVALID_FRAME,
                &error.message,
            );
        }
    };
    let (current_core, current_epoch) = current_wire_identity(identity_override);
    let request_zero =
        frame.identity.core_instance_id == 0 && frame.identity.vault_epoch == 0;
    let current_matches = frame.identity.core_instance_id == current_core
        && frame.identity.vault_epoch == current_epoch;
    // Bootstrap (`0,0`) and activation handshakes establish/cross epochs; an
    // ordinary request carrying any other stale pair is fenced before dispatch.
    if !is_handshake_command(&request.command) && !request_zero && !current_matches {
        let reply_identity = FrameIdentity {
            request_id: frame.identity.request_id,
            core_instance_id: current_core,
            vault_epoch: current_epoch,
        };
        return encode_error_frame(
            reply_identity,
            STALE_GENERATION,
            &format!(
                "stale generation: expected ({current_core}, {current_epoch}), received ({}, {})",
                frame.identity.core_instance_id, frame.identity.vault_epoch
            ),
        );
    }
    let has_binary = (frame.flags & DIRECT_FRAME_HAS_BINARY) != 0;
    let binary_input = has_binary.then(|| frame.binary.to_vec());
    let outcome =
        std::panic::AssertUnwindSafe(dispatch(request.command, request.args, binary_input))
            .catch_unwind()
            .await;
    // Responses always carry the current Rust identity; `set_vault` crosses
    // vault epochs inside the handler, so read it after dispatch.
    let (reply_core, reply_epoch) = current_wire_identity(identity_override);
    let reply_identity = FrameIdentity {
        request_id: frame.identity.request_id,
        core_instance_id: reply_core,
        vault_epoch: reply_epoch,
    };
    let encoded: Result<Vec<u8>, FrameEncodeError> = match outcome {
        Ok(Ok(HandlerOutput::Json(payload))) => encode_json_payload_frame_with_limits(
            DirectFrameKind::Response,
            reply_identity,
            payload,
            None,
            limits,
        ),
        Ok(Ok(HandlerOutput::Binary(bytes))) => {
            encode_binary_response_with_limits(reply_identity, &bytes, limits)
        }
        Ok(Ok(HandlerOutput::BinaryBody { metadata, body })) => {
            encode_json_payload_frame_with_limits(
                DirectFrameKind::Response,
                reply_identity,
                metadata,
                Some(body.as_bytes()),
                limits,
            )
        }
        Ok(Err(error)) => encode_coded_error_frame_with_limits(reply_identity, &error, limits),
        Err(panic) => {
            encode_coded_error_frame_with_limits(reply_identity, &internal_panic(panic), limits)
        }
    };
    match encoded {
        Ok(frame) => frame,
        Err(error) => encode_limit_error_frame(reply_identity, &error),
    }
}

fn encode_limit_error_frame(identity: FrameIdentity, error: &FrameEncodeError) -> Vec<u8> {
    // The error envelope is small; encode under default limits so the
    // renderer can decode the invalid_frame reply even when the failing
    // response tripped a tighter injected limit.
    encode_error_frame(identity, FRAME_ERROR_INVALID_FRAME, &error.message)
}

async fn dispatch_manifest(
    command: String,
    args: Box<RawValue>,
    binary_input: Option<Vec<u8>>,
) -> Result<FramedDispatchResult, CodedError> {
    if let Some(bytes) = binary_input {
        crate::ipc_stats::record_call_raw(args.get().len(), false);
        let Some(spec) = crate::ipc::manifest::find_bytes(&command) else {
            return Err(unknown_command(&command));
        };
        return run_bytes(spec, args, bytes).await;
    }

    if let Some(spec) = crate::ipc::manifest::find_binary_body(&command) {
        crate::ipc_stats::record_call_raw(args.get().len(), true);
        let (metadata, body) = run_binary_body(spec, args).await?;
        return Ok(HandlerOutput::BinaryBody { metadata, body });
    }

    if let Some(spec) = crate::ipc::manifest::find_bulk(&command) {
        crate::ipc_stats::record_call_raw(args.get().len(), true);
        let parameterless =
            serde_json::from_str::<crate::commands::args::EmptyArgs>(args.get()).is_ok();
        if parameterless {
            if let Ok(Some(bytes)) = cached_binary(&command) {
                ipc_stats_cache_clone(bytes.len());
                return Ok(HandlerOutput::Binary(bytes));
            }
        }
        let bytes = run_bulk(spec, args).await?;
        ipc_stats_cache_clone(bytes.len());
        return Ok(HandlerOutput::Binary(bytes));
    }

    if let Some(spec) = crate::ipc::manifest::find(&command) {
        crate::ipc_stats::record_call_raw(args.get().len(), false);
        return run_handler(spec, args).await;
    }

    Err(unknown_command(&command))
}

fn ipc_stats_cache_clone(len: usize) {
    crate::ipc_stats::record_cache_clone(len);
}

/// Serve a cached snapshot without touching the builder.
///
/// The data-plane fast path: a hit hands V8 an external view over the cached
/// `Arc<[u8]>` (zero copies) instead of cloning it into a fresh `Buffer`.
/// `None` means "miss — call `invoke_binary`", which is allowed to copy.
pub fn cached_binary(cmd: &str) -> napi::Result<Option<Arc<[u8]>>> {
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
    use crate::ipc::contract::BinaryBodyBytes;
    use crate::ipc::frame::{
        decode_frame, encode_frame, DirectFrameKind, DIRECT_FRAME_HAS_BINARY, DIRECT_FRAME_HAS_JSON,
    };

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
    }

    fn req_frame(id: FrameIdentity, cmd: &str, args: Value, binary: Option<&[u8]>) -> Vec<u8> {
        let json =
            serde_json::to_vec(&serde_json::json!({ "command": cmd, "args": args })).unwrap();
        encode_frame(DirectFrameKind::Request, id, Some(&json), binary)
    }

    fn decode_json(bytes: &[u8]) -> Value {
        serde_json::from_slice(bytes).unwrap()
    }

    fn current_id(request_id: u32) -> FrameIdentity {
        let epoch = crate::get_state().session_epoch();
        FrameIdentity {
            request_id,
            core_instance_id: epoch.core_instance_id,
            vault_epoch: epoch.vault_epoch,
        }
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
        let envelope = rt.block_on(route_invoke_bytes_coded(
            "save_note_with_rev",
            serde_json::json!({
                "path": "a.md",
                "expected_rev": "00000000000000000000000000000000"
            }),
            b"stale writer\n".to_vec(),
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

    #[test]
    fn route_invoke_coded_returns_typed_validation_and_no_vault_errors() {
        let rt = runtime();
        let validation = rt.block_on(route_invoke_coded(
            "boot",
            serde_json::json!({ "unexpected": true }),
        ));
        assert_eq!(validation["ok"], serde_json::json!(false));
        assert_eq!(validation["error"]["code"], serde_json::json!("validation"));

        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        *crate::get_state().session.write() = None;
        let no_vault = rt.block_on(route_invoke_coded("get_assets", serde_json::json!({})));
        assert_eq!(no_vault["ok"], serde_json::json!(false));
        assert_eq!(no_vault["error"]["code"], serde_json::json!("no_vault"));
    }

    #[test]
    fn route_framed_echoes_identity_and_handles_success_error_validation_unknown() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let rt = runtime();
        let id = current_id(77);

        // Success
        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "get_clock_anchor",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity, id);
        assert_eq!(decoded.flags, DIRECT_FRAME_HAS_JSON);

        // Validation error
        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "boot",
            serde_json::json!({ "bad": 1 }),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "validation");

        // Unknown command
        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "no_such_command",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(
            decode_json(decoded.json.unwrap())["code"],
            "unknown_command"
        );

        // Unknown byte command
        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "no_such_byte_command",
            serde_json::json!({}),
            Some(&[1, 2, 3]),
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(
            decode_json(decoded.json.unwrap())["code"],
            "unknown_command"
        );
    }

    #[test]
    fn route_framed_rejects_v4_malformed_and_over_limit_frames() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let rt = runtime();
        let id = current_id(19);

        // Junk with unsalvageable header
        let reply = rt.block_on(route_framed(&[1, 2, 3]));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, FrameIdentity::default());
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");

        // v4 rejected
        let mut v4 = req_frame(id, "boot", serde_json::json!({}), None);
        v4[4] = 4;
        let reply = rt.block_on(route_framed(&v4));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");

        // Malformed payloads: invalid JSON, missing command, non-object args.
        let bad_json = encode_frame(DirectFrameKind::Request, id, Some(b"{not json"), None);
        let reply = rt.block_on(route_framed(&bad_json));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");

        let missing_command =
            encode_frame(DirectFrameKind::Request, id, Some(br#"{"args":{}}"#), None);
        let reply = rt.block_on(route_framed(&missing_command));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");

        let bad_args = encode_frame(
            DirectFrameKind::Request,
            id,
            Some(br#"{"command":"boot","args":[1,2]}"#),
            None,
        );
        let reply = rt.block_on(route_framed(&bad_args));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");

        // Over limit
        let big = req_frame(
            id,
            "save_attachment_bytes",
            serde_json::json!({}),
            Some(&[0u8; 64]),
        );
        let reply = rt.block_on(route_framed_with_options(
            &big,
            FrameLimits {
                max_json_bytes: 1024,
                max_binary_bytes: 32,
            },
            None,
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "invalid_frame");
    }

    #[test]
    fn route_framed_replaces_oversized_response_frames_with_invalid_frame() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let rt = runtime();
        let id = current_id(24);
        let limits = FrameLimits {
            max_json_bytes: 64,
            max_binary_bytes: 8,
        };

        let reply = rt.block_on(route_framed_inner(
            &req_frame(id, "boom", serde_json::json!({}), None),
            limits,
            None,
            |_cmd, _args, _bin| async move {
                Ok(FramedDispatchResult::Json(JsonPayload::new(serde_json::json!({
                    "payload": "x".repeat(256)
                }))))
            },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        let error = decode_json(decoded.json.unwrap());
        assert_eq!(error["code"], "invalid_frame");
        assert!(error["message"]
            .as_str()
            .is_some_and(|m| m.contains("JSON payload exceeds limit")));

        let reply = rt.block_on(route_framed_inner(
            &req_frame(id, "boom", serde_json::json!({}), None),
            limits,
            None,
            |_cmd, _args, _bin| async move {
                Ok(FramedDispatchResult::Binary(Arc::from([0u8; 16].as_slice())))
            },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        let error = decode_json(decoded.json.unwrap());
        assert_eq!(error["code"], "invalid_frame");
        assert!(error["message"]
            .as_str()
            .is_some_and(|m| m.contains("binary payload exceeds limit")));

        let reply = rt.block_on(route_framed_inner(
            &req_frame(id, "boom", serde_json::json!({}), None),
            limits,
            None,
            |_cmd, _args, _bin| async move {
                Ok(FramedDispatchResult::BinaryBody {
                    metadata: JsonPayload::new(serde_json::json!({ "rev": "r1" })),
                    body: BinaryBodyBytes::Owned(vec![0u8; 16]),
                })
            },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        let error = decode_json(decoded.json.unwrap());
        assert_eq!(error["code"], "invalid_frame");
        assert!(error["message"]
            .as_str()
            .is_some_and(|m| m.contains("binary payload exceeds limit")));
    }

    #[test]
    fn route_framed_encodes_typed_conflict_and_no_vault_errors() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (_root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = runtime();
        let id = current_id(61);

        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "save_note_with_rev",
            serde_json::json!({
                "path": "a.md",
                "expected_rev": "00000000000000000000000000000000"
            }),
            Some(b"stale writer\n"),
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        let conflict = decode_json(decoded.json.unwrap());
        assert_eq!(conflict["code"], "conflict");
        assert!(
            !conflict["message"]
                .as_str()
                .is_some_and(|message| message.starts_with("CONFLICT:")),
            "{conflict}"
        );

        *crate::get_state().session.write() = None;
        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "get_assets",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "no_vault");
    }

    #[test]
    fn route_framed_round_trips_byte_document_save_and_binary_body_read() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = runtime();
        let content = r#"{"nodes":[],"edges":[]}"#;

        let reply = rt.block_on(route_framed(&req_frame(
            current_id(62),
            "save_canvas",
            serde_json::json!({
                "path": "board.canvas",
                "expected_rev": null,
                "force": false
            }),
            Some(content.as_bytes()),
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        let rev = decode_json(decoded.json.unwrap());
        assert!(rev.as_str().is_some_and(|rev| rev.len() == 32), "{rev}");
        assert_eq!(
            std::fs::read_to_string(root.join("board.canvas")).unwrap(),
            content
        );

        let reply = rt.block_on(route_framed(&req_frame(
            current_id(63),
            "open_canvas_with_rev",
            serde_json::json!({ "path": "board.canvas" }),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        let metadata = decode_json(decoded.json.unwrap());
        assert_eq!(metadata, serde_json::json!({ "rev": rev }));
        assert_eq!(decoded.binary, content.as_bytes());
    }

    #[test]
    fn route_framed_clear_vault_advances_epoch_announces_null_and_fences_stale_requests() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let _epoch_reset = EpochReset::new();
        let (_root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let _ = crate::events::take_lifecycle_notices();
        let rt = runtime();
        let before = crate::get_state().session_epoch();
        let id = FrameIdentity {
            request_id: 101,
            core_instance_id: before.core_instance_id,
            vault_epoch: before.vault_epoch,
        };

        let reply = rt.block_on(route_framed(&req_frame(
            id,
            "clear_vault",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity.request_id, id.request_id);
        assert_eq!(decoded.identity.core_instance_id, before.core_instance_id);
        assert_eq!(decoded.identity.vault_epoch, before.vault_epoch + 1);
        assert_eq!(
            decode_json(decoded.json.unwrap()),
            serde_json::json!({ "success": true })
        );
        assert!(crate::get_state().session().is_err(), "vault session dropped");

        let notices = crate::events::take_lifecycle_notices();
        assert!(
            notices
                .iter()
                .any(|notice| notice["kind"] == "active-vault" && notice["path"].is_null()),
            "clear_vault must emit lifecycle::active-vault(null): {notices:?}"
        );

        // Old-epoch ordinary requests are rejected with the post-clear identity.
        let stale = FrameIdentity {
            request_id: 102,
            core_instance_id: before.core_instance_id,
            vault_epoch: before.vault_epoch,
        };
        let reply = rt.block_on(route_framed(&req_frame(
            stale,
            "get_clock_anchor",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity.vault_epoch, before.vault_epoch + 1);
        assert_eq!(
            decode_json(decoded.json.unwrap())["code"],
            "stale_generation"
        );
    }

    #[test]
    fn route_framed_fences_stale_requests_and_stamps_current_identity() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let state = crate::get_state();
        let before = state.session_epoch();
        struct EpochReset {
            before: crate::core::app_state::SessionEpoch,
        }
        impl Drop for EpochReset {
            fn drop(&mut self) {
                crate::get_state().restore_session_epoch(self.before);
            }
        }
        let _reset = EpochReset { before };
        // Force a known identity, then advance the epoch inside a handshake.
        let mut seeded = before;
        seeded.core_instance_id = 41;
        seeded.vault_epoch = 2;
        state.restore_session_epoch(seeded);
        let rt = runtime();

        // Ordinary request with stale epoch is rejected before dispatch.
        let stale = FrameIdentity {
            request_id: 91,
            core_instance_id: 41,
            vault_epoch: 1,
        };
        let reply = rt.block_on(route_framed_inner(
            &req_frame(stale, "get_clock_anchor", serde_json::json!({}), None),
            FrameLimits::DEFAULT,
            None,
            |_cmd, _args, _bin| async move { Ok(FramedDispatchResult::Json(JsonPayload::new(serde_json::json!({})))) },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity.core_instance_id, 41);
        assert_eq!(decoded.identity.vault_epoch, 2);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "stale_generation");

        // Bootstrap (0,0) ordinary request is accepted and answered with current identity.
        let bootstrap = FrameIdentity {
            request_id: 92,
            core_instance_id: 0,
            vault_epoch: 0,
        };
        let reply = rt.block_on(route_framed_inner(
            &req_frame(bootstrap, "get_clock_anchor", serde_json::json!({}), None),
            FrameLimits::DEFAULT,
            None,
            |_cmd, _args, _bin| async move { Ok(FramedDispatchResult::Json(JsonPayload::new(serde_json::json!({ "ok": 1 })))) },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity.core_instance_id, 41);
        assert_eq!(decoded.identity.vault_epoch, 2);

        // `set_vault` crosses the epoch during dispatch; one response carries
        // the new current pair and old-epoch ordinary requests are rejected.
        let reply = rt.block_on(route_framed_inner(
            &req_frame(stale, "set_vault", serde_json::json!({}), None),
            FrameLimits::DEFAULT,
            None,
            |_cmd, _args, _bin| async move {
                let next = crate::get_state().bump_vault_epoch();
                assert_eq!(next.vault_epoch, 3);
                Ok(FramedDispatchResult::Json(JsonPayload::new(serde_json::json!({ "vault_path": "/v" }))))
            },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity.core_instance_id, 41);
        assert_eq!(decoded.identity.vault_epoch, 3);

        let reply = rt.block_on(route_framed_inner(
            &req_frame(stale, "get_clock_anchor", serde_json::json!({}), None),
            FrameLimits::DEFAULT,
            None,
            |_cmd, _args, _bin| async move { Ok(FramedDispatchResult::Json(JsonPayload::new(serde_json::json!({})))) },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity.vault_epoch, 3);
        assert_eq!(decode_json(decoded.json.unwrap())["code"], "stale_generation");
    }

    #[test]
    fn route_framed_catches_panics_and_encodes_binary_body_and_identity_override() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let rt = runtime();
        let id = current_id(55);

        // Panic isolation
        let req = req_frame(id, "boom", serde_json::json!({}), None);
        let reply = rt.block_on(route_framed_inner(
            &req,
            FrameLimits::DEFAULT,
            None,
            |_cmd, _args, _bin| async move { panic!("kaboom from handler") },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Error);
        assert_eq!(decoded.identity, id);
        assert_eq!(
            decode_json(decoded.json.unwrap()),
            serde_json::json!({ "code": "internal", "message": "kaboom from handler" })
        );

        // Binary-body response kind with identity override
        let override_id = FrameIdentity {
            request_id: 55,
            core_instance_id: 99,
            vault_epoch: 7,
        };
        let override_req = req_frame(override_id, "boom", serde_json::json!({}), None);
        let reply = rt.block_on(route_framed_inner(
            &override_req,
            FrameLimits::DEFAULT,
            Some((99, 7)),
            |_cmd, _args, _bin| async move {
                Ok(FramedDispatchResult::BinaryBody {
                    metadata: JsonPayload::new(serde_json::json!({ "rev": "r42" })),
                    body: BinaryBodyBytes::from(Arc::<[u8]>::from(b"# Body\n".as_slice())),
                })
            },
        ));
        let decoded = decode_frame(&reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(
            decoded.identity,
            FrameIdentity {
                request_id: 55,
                core_instance_id: 99,
                vault_epoch: 7,
            }
        );
        assert_eq!(
            decoded.flags,
            DIRECT_FRAME_HAS_JSON | DIRECT_FRAME_HAS_BINARY
        );
        assert_eq!(
            decode_json(decoded.json.unwrap()),
            serde_json::json!({ "rev": "r42" })
        );
        assert_eq!(decoded.binary, b"# Body\n");
    }

    #[test]
    fn route_framed_serves_bulk_binary_without_json_and_byte_inputs() {
        let _guard = crate::commands::GLOBAL_SESSION_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _reset = SessionReset::new();
        let (_root, state) = crate::commands::common::tests::temp_vault();
        *crate::get_state().session.write() = state.session.read().clone();
        let rt = runtime();
        let id = current_id(12);

        // Bulk binary response carries zero JSON bytes (no `"null"` prefix).
        let tree_reply = rt.block_on(route_framed(&req_frame(
            id,
            "get_vault_tree",
            serde_json::json!({}),
            None,
        )));
        let decoded = decode_frame(&tree_reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity, id);
        assert_eq!(decoded.flags, DIRECT_FRAME_HAS_BINARY);
        assert_eq!(decoded.json, None);
        assert!(!decoded.binary.is_empty());

        // Byte input endpoint round-trip (non-empty)
        let bytes = [0u8, 1, 2, 255, 10];
        let byte_reply = rt.block_on(route_framed(&req_frame(
            id,
            "save_attachment_bytes",
            serde_json::json!({ "name": "probe.bin" }),
            Some(&bytes),
        )));
        let decoded = decode_frame(&byte_reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity, id);
        let payload = decode_json(decoded.json.unwrap());
        assert!(payload["path"].as_str().is_some(), "{payload}");

        // Byte input endpoint round-trip (empty blob)
        let empty_reply = rt.block_on(route_framed(&req_frame(
            id,
            "save_attachment_bytes",
            serde_json::json!({ "name": "empty.bin" }),
            Some(&[]),
        )));
        let decoded = decode_frame(&empty_reply).unwrap();
        assert_eq!(decoded.kind, DirectFrameKind::Response);
        assert_eq!(decoded.identity, id);
    }

    struct SessionReset(Option<Arc<crate::core::session::VaultSession>>);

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

    struct EpochReset(crate::core::app_state::SessionEpoch);

    impl EpochReset {
        fn new() -> Self {
            Self(crate::get_state().session_epoch())
        }
    }

    impl Drop for EpochReset {
        fn drop(&mut self) {
            crate::get_state().restore_session_epoch(self.0);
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

        let session = Arc::new(crate::core::session::VaultSession::new(
            vault,
            basalt_types::GenerationSource::new(0).token(),
        ));
        session
            .vault
            .write()
            .add_note("held.md", "# Held\n\nheldterm needle\n");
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
