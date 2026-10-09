---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T14 — PluginId newtype

## Question

Replace `PluginId = String` with a proper newtype (`PluginId(String)` or similar) per ADR-023 §2.3 (Newtypes and the type system) standards debt. Currently `PluginId` is a type alias in `types.rs`, not a newtype.

**Scope:**

- `plugins/host/src/types.rs` — change `pub type PluginId = String` to `pub struct PluginId(String)` with `Deref<Target=str>`, `Display`, `Serialize`/`Deserialize`, `From<String>`, `AsRef<str>`.
- Update all call sites in the host crate (discovery, host, host_functions, registry_adapter, capabilities).
- Update the IPC type in `commands/plugins.rs` (serde serialization must produce the same JSON string).
- No frontend change needed — TS sees a string either way.

**Small, self-contained, no decisions needed.** Can be done at any point.

## Resolution

**Resolved 2026-09-17.** The premise was already stale on `main` — the newtype landed earlier (`d6b0b27`/`819116d`/`7c20dbd`). What remained:

- Added `Deref<Target = str>` + `AsRef<str>` to `PluginId` in `types.rs` (25 insertions, one file).
- Zero public or internal call-site changes — discovery/host/host_functions/registry_adapter/capabilities already construct via `PluginId::from`/`.into()` and compare via the existing `PartialEq<String>`/`PartialEq<&str>`.
- Serde stays `#[serde(transparent)]` → wire shape is a plain JSON string, unchanged for the frontend.
- Verification: `cargo check`/`test` (15+2) / `clippy --all-targets` / `fmt --check` all clean.

Note: working tree at resolution time carried a prior agent's unrelated host-crate WIP (discovery.rs, host.rs, lib.rs, host_e2e.rs) — unrelated, uncommitted, untouched.
