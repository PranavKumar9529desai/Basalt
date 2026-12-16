//! IPC endpoint layer.
//!
//! `manifest` is the single table of what the core exposes; `handlers` holds
//! one function per endpoint. The dispatcher looks up by name and calls the
//! handler — no giant `match`, and the manifest is what codegen reads.

pub mod contract;
pub mod error_code;
pub mod manifest;
pub mod trace;
