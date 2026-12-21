//! Coded wire errors (ADR-0140 decisions 10 and 40): the typed
//! `AppError` → `CodedError` mapping and the `{ ok, value|error }`
//! envelope helpers for the coded routes. The `ErrorCode`/`CodedError`
//! taxonomy itself lives in `basalt-types` (the shared contract crate);
//! this module only translates this host's error type into it.

use serde::Serialize;
use serde_json::Value;

use basalt_types::{CodedError, ErrorCode};

use crate::error::AppError;

/// Map a typed `AppError` variant to its wire code. The conflict
/// message is the human text; the code carries the classification.
pub fn coded_error_of(err: &AppError) -> CodedError {
    match err {
        AppError::Conflict(inner) => CodedError {
            code: ErrorCode::Conflict,
            message: inner.clone(),
        },
        AppError::NoVault => plain(ErrorCode::NoVault, err),
        AppError::LockPoisoned(_) => plain(ErrorCode::LockPoisoned, err),
        AppError::InvalidVaultPath(_) => plain(ErrorCode::Io, err),
        AppError::Validation(_) => plain(ErrorCode::Validation, err),
        AppError::Query(_) => plain(ErrorCode::Query, err),
        AppError::Search(_) => plain(ErrorCode::Search, err),
        AppError::Plugins(_) => plain(ErrorCode::Plugins, err),
        AppError::Io(_) => plain(ErrorCode::Io, err),
        AppError::Workspace(_) => plain(ErrorCode::Workspace, err),
        AppError::Superseded(inner) => CodedError {
            code: ErrorCode::Superseded,
            message: inner.clone(),
        },
        AppError::Other(_) => plain(ErrorCode::Internal, err),
    }
}

fn plain(code: ErrorCode, err: &AppError) -> CodedError {
    CodedError {
        code,
        message: err.to_string(),
    }
}

/// Fallback for legacy handlers that only surface an error string.
///
/// Only structural routing failures are recoverable from text. A message
/// prefix does not decide `superseded`/`aborted`: a real failure could be
/// dropped as cancelled. Everything else falls back to `Internal`.
pub fn coded_error_of_message(message: &str) -> CodedError {
    // napi error strings arrive prefixed (`GenericFailure, …`).
    let message = message.strip_prefix("GenericFailure, ").unwrap_or(message);
    let code = if message.starts_with("Unknown command") {
        ErrorCode::UnknownCommand
    } else if message.starts_with("no vault configured") {
        ErrorCode::NoVault
    } else {
        ErrorCode::Internal
    };
    CodedError {
        code,
        message: message.to_string(),
    }
}

/// Success envelope for the coded routes: `{ ok: true, value }`.
pub fn ok_envelope(value: Value) -> Value {
    serde_json::json!({ "ok": true, "value": value })
}

/// Failure envelope for the coded routes: `{ ok: false, error }`.
pub fn err_envelope(error: &CodedError) -> Value {
    serde_json::json!({ "ok": false, "error": error })
}

/// Parse-failure envelope (bad wire args are a validation failure).
pub fn validation_envelope(message: &str) -> Value {
    err_envelope(&CodedError {
        code: ErrorCode::Validation,
        message: message.to_string(),
    })
}

/// Wrap a command result as a coded envelope in one place.
pub fn envelope_for<T: Serialize>(result: Result<T, AppError>) -> Value {
    match result {
        Ok(value) => match serde_json::to_value(value) {
            Ok(value) => ok_envelope(value),
            Err(error) => err_envelope(&CodedError {
                code: ErrorCode::Internal,
                message: error.to_string(),
            }),
        },
        Err(error) => err_envelope(&coded_error_of(&error)),
    }
}

#[cfg(test)]
mod coded_error_tests {
    use super::*;

    #[test]
    fn conflict_variant_maps_to_code_not_prefix() {
        let coded = coded_error_of(&AppError::Conflict("note changed on disk".into()));
        assert_eq!(coded.code, ErrorCode::Conflict);
        assert_eq!(coded.message, "note changed on disk");
        assert!(!coded.message.starts_with("CONFLICT:"));
    }

    #[test]
    fn variants_map_to_their_codes() {
        assert_eq!(coded_error_of(&AppError::NoVault).code, ErrorCode::NoVault);
        assert_eq!(
            coded_error_of(&AppError::Validation("bad path".into())).code,
            ErrorCode::Validation
        );
        assert_eq!(
            coded_error_of(&AppError::Other("boom".into())).code,
            ErrorCode::Internal
        );
    }

    #[test]
    fn superseded_maps_to_superseded_code_from_the_typed_variant() {
        let coded = coded_error_of(&AppError::Superseded("superseded query".into()));
        assert_eq!(coded.code, ErrorCode::Superseded);
        assert_eq!(coded.message, "superseded query");
    }

    #[test]
    fn message_fallback_never_recovers_superseded() {
        // Text cannot prove cancellation: a real failure must not be dropped.
        assert_eq!(
            coded_error_of_message("superseded query").code,
            ErrorCode::Internal
        );
        assert_eq!(
            coded_error_of_message("GenericFailure, superseded query").code,
            ErrorCode::Internal
        );
        assert_eq!(
            coded_error_of_message("stale_generation: superseded query").code,
            ErrorCode::Internal
        );
    }

    #[test]
    fn message_fallback_recovers_only_structural_failures() {
        assert_eq!(
            coded_error_of_message("Unknown command: boot").code,
            ErrorCode::UnknownCommand
        );
        assert_eq!(
            coded_error_of_message("no vault configured").code,
            ErrorCode::NoVault
        );
        assert_eq!(
            coded_error_of_message("index lock poisoned").code,
            ErrorCode::Internal
        );
        assert_eq!(coded_error_of_message("boom").code, ErrorCode::Internal);
    }

    #[test]
    fn superseded_survives_the_coded_envelope() {
        // The exact envelope path `coded_async_ep!` uses for search queries.
        let value = envelope_for::<()>(Err(AppError::Superseded(
            "superseded search_content query".into(),
        )));
        assert_eq!(value["ok"], serde_json::json!(false));
        assert_eq!(value["error"]["code"], serde_json::json!("superseded"));
        assert_eq!(
            value["error"]["message"],
            serde_json::json!("superseded search_content query")
        );
    }

    #[test]
    fn envelope_carries_code_and_message() {
        let value = err_envelope(&coded_error_of(&AppError::Conflict("stale".into())));
        assert_eq!(value["ok"], serde_json::json!(false));
        assert_eq!(value["error"]["code"], serde_json::json!("conflict"));
        assert_eq!(value["error"]["message"], serde_json::json!("stale"));
    }
}
