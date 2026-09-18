---
status: closed
assignee: agent
blocked_by:
created: 2026-09-18
closed: 2026-09-18
map: ../plugin-system-map.md
---

# T18 — Security Sandbox Verification Harness & Boundary Testing

## Goal

Build an automated security test harness and a rogue guest component (`crates/basalt-plugin-rogue`) to verify that the host's sandbox, path canonicalization, capability gates, and epoch limits cannot be breached.

## Security Vectors Tested

1. **Capability Boundary Violation**:
   - Guest declares only `ui:register`.
   - Guest attempts to invoke `vault::read-note`, `vault::write-note`, `storage::set`, or `net::http-request`.
   - **Contract:** Host must return `Err(PluginError::Capability)` and refuse the operation without leaking data or terminating the host.
2. **Directory Traversal / Vault Escape**:
   - Guest with `vault:read` attempts paths like `../../../../etc/passwd`, `/root/.ssh/id_rsa`, or absolute system paths.
   - **Contract:** Host path resolution must canonicalize relative to vault root and reject any path attempting to escape.
3. **Runaway Execution (Infinite Loop)**:
   - Guest command executes `loop {}` or heavy blocking computation.
   - **Contract:** Wasmtime epoch interruption (`10` ticks / 1000ms deadline) must trap the runaway guest, isolate the error, and return a clean error without hanging the UI or reactor thread.
4. **Memory Exhaustion (OOM Guard)**:
   - Guest attempts to allocate unbounded memory buffer.
   - **Contract:** Wasm memory allocation ceiling traps the component, marks it `Failed`, and keeps Basalt running.

## Verification

- Automated integration test in `crates/basalt-plugin-host/tests/security_harness.rs`.
- Every attack vector asserted to fail safely with isolated error logs.

## Resolution

Implemented and green (`cargo test -p basalt-plugin-host`, 29a80075).

- **Rogue guest** `crates/basalt-plugin-rogue` (committed 35c50df8): two builds —
  default (`basalt.rogue`, caps `ui:register`+`vault:read`) and `--features
  minimal` (`basalt.rogue-min`, caps `ui:register` only). Commands:
  ping/read-legit/write-attempt/storage-attempt/net-attempt/traverse-rel/
  traverse-abs/traverse-root/traverse-link/spin/oom.
- **Harness findings (gaps the host needed to close):**
  - Vault read + metadata ops were unconditionally allowed ("Phase 0"); now
    gated on the manifest's `vault:read` / `metadata:read` caps.
  - No vault path confinement; `resolve_vault_path` now rejects absolute
    paths, `..` escapes, and symlinks whose canonical target leaves the vault
    root (passthrough when `vault_root` is empty keeps unit tests intact).
  - No memory ceiling; per-store `Store::limiter` + `StoreLimitsBuilder`
    (`max_wasm_memory_bytes` config, default 64 MiB). `Config::max_memory_size`
    does not exist on wasmtime 48 (pooling-only) — limiter is the right lever.
  - Trapped/errored commands left the plugin loadable; `execute_command` and
    `call_handle_event` now poison it (`Failed`, contributions + subscriptions
    dropped). The harness proves a poisoned rogue stops routing.
  - wasmtime 48 rejects the guest component's `map` type in shared WIT types
    unless `wasm_component_model_map(true)` is set — engine now enables it.
- **5 integration tests** against the real `PluginHost` (pomodoro as the benign
  control): capability boundary (minimal), capability boundary (full rogue),
  directory traversal/vault escape, runaway epoch isolation, OOM survival.
  All assert via recording ports that denied calls never reach the vault /
  storage / net surfaces and that pomodoro stays healthy after each attack.
