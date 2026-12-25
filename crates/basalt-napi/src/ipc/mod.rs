//! IPC endpoint layer.
//!
//! `manifest` is the single table of what the core exposes; `frame` implements
//! the v5 binary wire codec; `error_code` maps typed `AppError` variants to
//! generated `ErrorCode` values; `contract` emits TypeScript contracts.

pub mod contract;
pub mod error_code;
pub mod frame;
pub mod manifest;
pub mod trace;
