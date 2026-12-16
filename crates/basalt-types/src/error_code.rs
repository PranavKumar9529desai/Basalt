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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn superseded_serializes_to_the_superseded_wire_code() {
        assert_eq!(
            serde_json::to_value(ErrorCode::Superseded).unwrap(),
            serde_json::json!("superseded")
        );
    }
}
