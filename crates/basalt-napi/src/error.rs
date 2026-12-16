//! Typed error type for the host command layer.
//!
//! Commands return `Result<T, AppError>` instead of `Result<T, String>` so
//! every failure mode is explicit and matchable. On the wire, `AppError`
//! serializes to its human-readable `Display` string — preserving the exact
//! shape the frontend already consumes via `catch (err) { String(err) }` — so
//! switching from `String` errors to this type is a zero-change upgrade for
//! the frontend (see the official host error-handling pattern).

use serde::ser::Serializer;
use serde::Serialize;

/// All errors a host command can return.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    /// The vault has not been configured/opened yet.
    #[error("no vault configured")]
    NoVault,
    /// A shared-state lock was poisoned by a panic in another thread.
    #[error("{0} lock poisoned")]
    LockPoisoned(&'static str),
    /// The configured vault path could not be canonicalized.
    #[error("invalid vault path: {0}")]
    InvalidVaultPath(#[source] std::io::Error),
    /// A path or name failed validation.
    #[error("{0}")]
    Validation(String),
    /// A DQL query could not be parsed or executed.
    #[error("{0}")]
    Query(String),
    /// A search operation failed.
    #[error("{0}")]
    Search(String),
    /// A plugin host operation failed (ADR-046).
    #[error("{0}")]
    Plugins(String),
    /// A filesystem operation failed.
    #[error("{0}")]
    Io(String),
    /// A workspace database operation failed.
    #[error("workspace database error: {0}")]
    Workspace(String),
    /// A note changed on disk since the caller's last observed revision.
    #[error("{0}")]
    Conflict(String),
    /// A search query was superseded by a newer query on the same channel
    /// (ADR-0140 decision 40). The `stale_generation:` prefix is the wire
    /// sentinel the coded-route fallback maps to the `stale_generation`
    /// error code, so the renderer drops it instead of committing an
    /// empty result.
    #[error("stale_generation: {0}")]
    Superseded(String),
    /// Any other operational failure carrying a human-readable message.
    #[error("{0}")]
    Other(String),
}

impl From<String> for AppError {
    fn from(s: String) -> Self {
        AppError::Other(s)
    }
}

impl From<&str> for AppError {
    fn from(s: &str) -> Self {
        AppError::Other(s.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}

impl From<basalt_vault::attachment::PlacementError> for AppError {
    fn from(e: basalt_vault::attachment::PlacementError) -> Self {
        AppError::Validation(e.to_string())
    }
}

impl From<crate::core::workspace::WorkspaceDbError> for AppError {
    fn from(e: crate::core::workspace::WorkspaceDbError) -> Self {
        AppError::Workspace(e.to_string())
    }
}

impl From<crate::core::workspace::VaultSettingsError> for AppError {
    fn from(e: crate::core::workspace::VaultSettingsError) -> Self {
        AppError::Workspace(e.to_string())
    }
}

impl From<basalt_types::path_utils::PathError> for AppError {
    fn from(e: basalt_types::path_utils::PathError) -> Self {
        AppError::Validation(e.to_string())
    }
}

impl From<basalt_parser::ParseError> for AppError {
    fn from(e: basalt_parser::ParseError) -> Self {
        AppError::Query(e.to_string())
    }
}

impl From<basalt_vault::GraphSnapshotError> for AppError {
    fn from(e: basalt_vault::GraphSnapshotError) -> Self {
        AppError::Other(e.to_string())
    }
}

impl From<basalt_plugin_host::PluginError> for AppError {
    fn from(e: basalt_plugin_host::PluginError) -> Self {
        AppError::Plugins(e.to_string())
    }
}

// The frontend consumes command errors as strings (`catch (err) => String(err)`).
// Serialize as a plain string so the wire contract is unchanged.
impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

/// Convenience alias for command results.
pub type AppResult<T> = Result<T, AppError>;

impl From<AppError> for napi::Error {
    fn from(e: AppError) -> Self {
        napi::Error::from_reason(e.to_string())
    }
}
