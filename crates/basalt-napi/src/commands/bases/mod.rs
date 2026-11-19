//! `.base` file commands: read, validate/write, create, and query.
//!
//! A `.base` is a vault asset, not a note. It is never added to the note graph
//! or the search index; only the asset index is refreshed after a write.

mod create;
mod open;
mod query;
mod write;

#[cfg(test)]
mod tests;

pub use create::{create_base, CreateBaseResult};
pub use open::open_base;
pub use query::run_base;
pub use write::{save_base, SaveBaseResult};

use std::path::Path;

use crate::error::{AppError, AppResult};

pub(super) const DEFAULT_BASE: &str = "views:\n  - name: Default view\n    type: table\n";

pub(super) fn resolve_base_path(path: &str, state: &crate::app_state::AppState) -> AppResult<std::path::PathBuf> {
    if Path::new(path).extension().and_then(|e| e.to_str()) != Some("base") {
        return Err(AppError::Validation(
            "only .base files are supported".to_string(),
        ));
    }
    super::common::resolve_vault_path(path, state)
}

pub(super) fn to_app_error(error: basalt_bases::BaseError) -> AppError {
    AppError::Validation(error.to_string())
}
