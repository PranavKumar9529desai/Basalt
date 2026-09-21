---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T11 — NetPort

## Question

Wire the `NetPort` so plugins can make HTTP requests. Today there is **no HTTP client** in the Tauri app — no `reqwest`, no `tauri-plugin-http`, nothing.

**The seam:**

- `NetPort::http_request(url, method, body, headers)` → `HttpResponse { status, headers, body }`.
- The port runs on the plugin's blocking task (tokio), so a blocking HTTP client is fine.
- `host_functions.rs:283` currently drops request headers (`let _ = headers; // Phase 1`).

**Options:**

- (a) **`ureq` crate** — blocking, minimal, no tokio dependency. Add to `apps/tauri/src-tauri/Cargo.toml`. Simple, no capability configuration needed. Plugin runs on blocking task anyway.
- (b) **`reqwest` (blocking)** — heavier, but more features (redirect policy, timeout, TLS). Overkill for v1.
- (c) **`tauri-plugin-http`** — Tauri's official HTTP plugin. Requires capability configuration in `capabilities/default.json`. More Tauri-idiomatic but adds a plugin dependency and capability surface.

Option (a) `ureq` is the ponytail choice — simplest, no new capability surface, works on blocking task.

**Implementation:**

- `AppNetPort` struct holds nothing (or a configurable timeout).
- `http_request(url, method, body, headers)` → `ureq::Agent::new().request(&method, &url)`, set headers, send body, map response.
- Error mapping: network errors → `Result::Err("network error: ...".into())`.
- Headers: forward request headers (currently dropped), return response headers as `Vec<(String, String)>`.
- Capability gate: already enforced in `host_functions.rs` (`net:http`).

**Decision needed:** which HTTP client crate? (`ureq` recommended)

## Resolution

**Resolved 2026-09-17** — folded into the T7 slice (same file: `build_context`). Option (a) `ureq` chosen.

- `ureq = "3.4.2"` added to `apps/tauri/src-tauri/Cargo.toml`, default features → **rustls (ring) + webpki-roots**, pure-Rust TLS (no native-tls / system OpenSSL — nothing else in the tree used TLS).
- `AppNetPort` in `core/plugins/ports.rs`: builds an `http::Request` from the method string (arbitrary methods), 10s connect / 30s global timeout, forwards request headers, returns `HttpResponseData { status, headers: Vec<(String,String)>, body }`. Blocking is correct — runs on the plugin's tokio blocking task.
- Capability gate (`net:http`) already enforced at the WIT host seam.
- WIT host `host_functions.rs:283` still drops request headers (`// Phase 1`) — app forwards them, host ignores. Out of scope for this ticket.
- Verification: `cargo check` clean, `cargo test -p tauri --lib` 76 pass.
