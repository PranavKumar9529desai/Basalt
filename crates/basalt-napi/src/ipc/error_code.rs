//! Coded wire errors (ADR-0140 decisions 10 and 40, ADR-0153): the typed
//! `AppError` → `CodedError` mapping, exhaustive `ErrorCode` metadata for
//! generated TS tables, and the `{ ok, value|error }` envelope helpers.

use serde::Serialize;
use serde_json::Value;

use basalt_types::{CodedError, ErrorCode};

use crate::error::AppError;

/// Wire code emitted by v5 framing for malformed/undecodable frames.
/// Kept disjoint from `ErrorCode` (command failures) and matches the
/// transport-local `invalid_frame` code.
pub const FRAME_ERROR_INVALID_FRAME: &str = "invalid_frame";

/// Canonical list of every `ErrorCode` variant, used to generate
/// `packages/platform/src/generated/error-codes.ts`.
pub const ALL_ERROR_CODES: &[ErrorCode] = &[
    ErrorCode::Conflict,
    ErrorCode::NoVault,
    ErrorCode::LockPoisoned,
    ErrorCode::Validation,
    ErrorCode::Query,
    ErrorCode::Search,
    ErrorCode::Plugins,
    ErrorCode::Io,
    ErrorCode::Workspace,
    ErrorCode::Internal,
    ErrorCode::UnknownCommand,
    ErrorCode::Superseded,
];

/// Exhaustive wire string for each `ErrorCode` variant (snake_case).
pub const fn error_code_str(code: ErrorCode) -> &'static str {
    match code {
        ErrorCode::Conflict => "conflict",
        ErrorCode::NoVault => "no_vault",
        ErrorCode::LockPoisoned => "lock_poisoned",
        ErrorCode::Validation => "validation",
        ErrorCode::Query => "query",
        ErrorCode::Search => "search",
        ErrorCode::Plugins => "plugins",
        ErrorCode::Io => "io",
        ErrorCode::Workspace => "workspace",
        ErrorCode::Internal => "internal",
        ErrorCode::UnknownCommand => "unknown_command",
        ErrorCode::Superseded => "superseded",
    }
}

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

impl From<AppError> for CodedError {
    fn from(error: AppError) -> Self {
        coded_error_of(&error)
    }
}

fn plain(code: ErrorCode, err: &AppError) -> CodedError {
    CodedError {
        code,
        message: err.to_string(),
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
    fn all_error_codes_match_serde_names_and_are_unique() {
        let mut seen = std::collections::HashSet::new();
        for &code in ALL_ERROR_CODES {
            let wire = error_code_str(code);
            assert!(seen.insert(wire), "duplicate error code {wire}");
            assert_eq!(serde_json::to_value(code).unwrap(), serde_json::json!(wire));
        }
    }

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
    fn superseded_survives_the_coded_envelope() {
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
