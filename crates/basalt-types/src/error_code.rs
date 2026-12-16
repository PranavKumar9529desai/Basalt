//! Coded wire errors (ADR-0140 decisions 10 and 40): the shared
//! `ErrorCode`/`CodedError` taxonomy both sides of the transport seam
//! speak. Defined once here in the contract crate and generated to TS
//! (`ErrorCode.ts`/`CodedError.ts`), so the direct transport carries the
//! code in its envelope instead of matching on the human-readable message.

use serde::Serialize;

/// Stable wire codes for command failures (ADR-0140 decision 10).
///
/// `Superseded` is the dedicated code for ticket-based search
/// cancellation (decision 40). The transport-local `stale_generation`
/// frame-fence code is deliberately not a core code: it names a reply
/// fenced by generation in the transport, never a command failure.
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
    Superseded,
}

/// One coded command failure: machine code plus human message.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct CodedError {
    pub code: ErrorCode,
    pub message: String,
}

impl CodedError {
    /// Fallback for legacy handlers that only surface an error string:
    /// recover the code without the TS side ever matching on prefixes.
    pub fn of_message(message: &str) -> Self {
        // napi error strings arrive prefixed (`GenericFailure, …`); the
        // returned message is cleaned of that prefix.
        let message = message.strip_prefix("GenericFailure, ").unwrap_or(message);
        let code = if message.starts_with("superseded") {
            ErrorCode::Superseded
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn superseded_error_message_maps_to_superseded_code() {
        let coded = CodedError::of_message("superseded search_content query");
        assert_eq!(coded.code, ErrorCode::Superseded);
        let prefixed = CodedError::of_message("GenericFailure, superseded query");
        assert_eq!(prefixed.code, ErrorCode::Superseded);
        assert_eq!(prefixed.message, "superseded query");
    }

    #[test]
    fn stale_generation_message_never_maps_to_a_core_code() {
        // `stale_generation:` is the transport-local frame fence, not a
        // command failure: the core fallback must not revive it as
        // supersession (or any other core code).
        let coded = CodedError::of_message("stale_generation: superseded query");
        assert_eq!(coded.code, ErrorCode::Internal);
    }

    #[test]
    fn legacy_messages_map_to_their_codes() {
        assert_eq!(
            CodedError::of_message("Unknown command: boot").code,
            ErrorCode::UnknownCommand
        );
        assert_eq!(
            CodedError::of_message("no vault configured").code,
            ErrorCode::NoVault
        );
        assert_eq!(
            CodedError::of_message("index lock poisoned").code,
            ErrorCode::LockPoisoned
        );
        assert_eq!(CodedError::of_message("boom").code, ErrorCode::Internal);
    }

    #[test]
    fn superseded_serializes_to_the_superseded_wire_code() {
        assert_eq!(
            serde_json::to_value(ErrorCode::Superseded).unwrap(),
            serde_json::json!("superseded")
        );
    }
}
