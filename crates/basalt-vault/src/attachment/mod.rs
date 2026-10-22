//! Typed attachment rules: what a pasted, dropped, or renamed file is called
//! and where it lands. One module owns every placement decision; callers pass
//! a [`Request`] to [`resolve`] and get a [`Placement`] back.
//!
//! Pure: no clock, no IO, no config reads. The caller supplies `now` through
//! [`resolve_at`]; [`resolve`] uses the current clock.

mod import;
mod naming;
mod settings;

pub use import::{translate, ImportSkip, PLUGIN_DATA_PATH};
pub use naming::{extension_of, vault_relative_path};
pub use settings::{resolve, resolve_at, Placement, PlacementError, Request, Settings};
