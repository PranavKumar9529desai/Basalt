//! Shared application infrastructure for the host backend.
//!
//! Groups the pieces of global backend state and services that the `commands`
//! layer depends on, keeping them out of the crate root:
//! - [`app_state`]: the `AppState` managed by host and injected into commands
//! - [`cache`]: vault cache (de)serialization and indexing
//! - [`config`]: persisted `config.json` settings
//! - [`theme_surface`]: per-theme pre-paint window colour, scraped from the
//!   generated token stylesheet
//! - [`watcher`]: filesystem watcher + search-index flusher
//! - [`workspace`]: per-vault `.basalt/workspace.json`

pub mod app_state;
pub mod cache;
pub mod change;
pub mod config;
pub mod gpu_preference;
pub mod indexing;
pub mod paths;
pub mod plugins;
pub mod session;
pub mod theme_surface;
pub mod vault_dirs;
pub mod watcher;
pub mod workspace;
pub mod write_choke;
pub mod write_lane;
