---
status: open
assignee:
blocked_by:
created: 2026-09-17
map: ../plugin-system-map.md
---

# T19 — Negative Security Boundaries & Sandbox Verification Harness

## Goal

Build an automated security test harness and a dedicated rogue guest component (`crates/basalt-plugin-rogue`) to verify that the host's sandbox, path canonicalization, capability gates, and epoch limits cannot be breached.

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
