//! Coded wire errors (ADR-0140 decision 10): `ErrorCode`/`CodedError`
//! and the `{ ok, value|error }` envelope helpers for the coded routes.

use serde::Serialize;
use serde_json::Value;

use crate::error::AppError;

/// Stable wire codes for command failures (ADR-0140 decision 10).
///
/// Defined once here and generated to TS (`ErrorCode.ts`); the direct
/// transport carries the code in its envelope instead of matching on the
/// human-readable message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Conflict,
    NoVault,
    LockPoisoned,
    Validation,
    Query,
    Search,
    Plugins,
    Io,
    Workspace,
    Internal,
    UnknownCommand,
    StaleGeneration,
}

/// One coded command failure: machine code plus human message.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct CodedError {
    pub code: ErrorCode,
    pub message: String,
}

impl CodedError {
    /// Map a typed `AppError` variant to its wire code. The conflict
    /// message is the human text; the code carries the classification.
    pub fn of(err: &AppError) -> Self {
        match err {
            AppError::Conflict(inner) => Self {
                code: ErrorCode::Conflict,
                message: inner.clone(),
            },
            AppError::NoVault => Self::plain(ErrorCode::NoVault, err),
            AppError::LockPoisoned(_) => Self::plain(ErrorCode::LockPoisoned, err),
            AppError::InvalidVaultPath(_) => Self::plain(ErrorCode::Io, err),
            AppError::Validation(_) => Self::plain(ErrorCode::Validation, err),
            AppError::Query(_) => Self::plain(ErrorCode::Query, err),
            AppError::Search(_) => Self::plain(ErrorCode::Search, err),
            AppError::Plugins(_) => Self::plain(ErrorCode::Plugins, err),
            AppError::Io(_) => Self::plain(ErrorCode::Io, err),
            AppError::Workspace(_) => Self::plain(ErrorCode::Workspace, err),
            AppError::Superseded(inner) => Self {
                code: ErrorCode::StaleGeneration,
                message: inner.clone(),
            },
            AppError::Other(_) => Self::plain(ErrorCode::Internal, err),
        }
    }

    /// Fallback for legacy handlers that only surface an error string:
    /// recover the code without the TS side ever matching on prefixes.
    pub fn of_message(message: &str) -> Self {
        // napi error strings arrive prefixed (`GenericFailure, …`); the
        // returned message is cleaned of that prefix.
        let message = message.strip_prefix("GenericFailure, ").unwrap_or(message);
        let code = if message.starts_with("stale_generation") {
            ErrorCode::StaleGeneration
        } else if message.starts_with("Unknown command") {
            ErrorCode::UnknownCommand
        } else if message.starts_with("no vault configured") {
            ErrorCode::NoVault
        } else if message.contains("lock poisoned") {
            ErrorCode::LockPoisoned
        } else {
            ErrorCode::Internal
        };
        Self {
            code,
            message: message.to_string(),
        }
    }

    fn plain(code: ErrorCode, err: &AppError) -> Self {
        Self {
            code,
            message: err.to_string(),
        }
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
        Err(error) => err_envelope(&CodedError::of(&error)),
    }
}

mod coded_error_tests {
    use super::*;

    #[test]
    fn conflict_variant_maps_to_code_not_prefix() {
        let coded = CodedError::of(&AppError::Conflict("note changed on disk".into()));
        assert_eq!(coded.code, ErrorCode::Conflict);
        assert_eq!(coded.message, "note changed on disk");
        assert!(!coded.message.starts_with("CONFLICT:"));
    }

    #[test]
    fn variants_map_to_their_codes() {
        assert_eq!(CodedError::of(&AppError::NoVault).code, ErrorCode::NoVault);
        assert_eq!(
            CodedError::of(&AppError::Validation("bad path".into())).code,
            ErrorCode::Validation
        );
        assert_eq!(
            CodedError::of(&AppError::Other("boom".into())).code,
            ErrorCode::Internal
        );
    }

    #[test]
    fn superseded_maps_to_stale_generation_in_both_routes() {
        let coded = CodedError::of(&AppError::Superseded("superseded query".into()));
        assert_eq!(coded.code, ErrorCode::StaleGeneration);
        let legacy = CodedError::of_message("stale_generation: superseded query");
        assert_eq!(legacy.code, ErrorCode::StaleGeneration);
    }

    #[test]
    fn envelope_carries_code_and_message() {
        let value = err_envelope(&CodedError::of(&AppError::Conflict("stale".into())));
        assert_eq!(value["ok"], serde_json::json!(false));
        assert_eq!(value["error"]["code"], serde_json::json!("conflict"));
        assert_eq!(value["error"]["message"], serde_json::json!("stale"));
    }
}
