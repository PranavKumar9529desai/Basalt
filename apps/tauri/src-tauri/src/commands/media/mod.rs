//! Loopback media server — serves vault files over `http://127.0.0.1:<port>`.
//!
//! ADR-027 part A: use a tiny loopback HTTP listener with Range/206 support
//! for vault media on every platform. Requests carry only vault-relative paths;
//! the server resolves and confines them to the active vault root in Rust.

mod http;
mod server;

pub use server::{clear_path_cache, media_server_url};
