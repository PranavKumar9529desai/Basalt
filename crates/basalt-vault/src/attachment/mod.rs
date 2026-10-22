//! Typed attachment rules: what a pasted, dropped, or renamed file is called
//! and where it lands. One module owns every placement rule; callers pass a
//! [`Request`] to [`resolve_at`] and get a [`Placement`] back.
//!
//! Pure: no clock, no IO, no config reads. The caller supplies `now` — the
//! Tauri adapter passes `Local::now()`, tests pass a fixed timestamp.

mod import;
mod naming;
mod settings;

pub use import::{translate, ImportSkip, PLUGIN_DATA_PATH};
pub use naming::{extension_of, vault_relative_path};
pub use settings::{resolve_at, Placement, PlacementError, Request, Settings};
