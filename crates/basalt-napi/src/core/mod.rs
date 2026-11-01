//! Shared application infrastructure for the Tauri backend.
//!
//! Groups the pieces of global backend state and services that the `commands`
//! layer depends on, keeping them out of the crate root:
//! - [`app_state`]: the `AppState` managed by Tauri and injected into commands
//! - [`cache`]: vault cache (de)serialization and indexing
//! - [`config`]: persisted `config.json` settings
//! - [`single_instance`]: one process per user; a relaunch focuses the running
//!   window instead of racing CEF's process singleton
//! - [`theme_surface`]: per-theme pre-paint window colour, scraped from the
//!   generated token stylesheet
//! - [`watcher`]: filesystem watcher + search-index flusher
//! - [`workspace`]: per-vault `.basalt/workspace.json`

pub mod app_state;
pub mod cache;
pub mod config;
pub mod keyboard;
pub mod indexing;
pub mod plugins;
pub mod session;
pub mod single_instance;
pub mod theme_surface;
pub mod vault_dirs;
pub mod watcher;
pub mod workspace;
pub mod write_choke;
