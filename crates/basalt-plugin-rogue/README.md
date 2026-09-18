# Basalt Plugin Rogue

Deliberately hostile WASM component for the **T18 security sandbox harness**
(`crates/basalt-plugin-host/tests/security_harness.rs`).

Copied from `basalt-plugin-template` and turned adversarial: every guest call
in `src/lib.rs` is an attack vector the host must neutralize.

## Builds

```bash
# Full rogue (declares ui:register + vault:read)
cargo build --target wasm32-wasip2 --release
# → target/wasm32-wasip2/release/basalt_plugin_rogue.wasm

# Minimal-capability rogue (declares only ui:register)
cargo build --target wasm32-wasip2 --release --features minimal
# → target/wasm32-wasip2/release/basalt_plugin_rogue.wasm (same path; pair with manifest.minimal.json)
```

The host harness autobuilds both. See the ticket:
`docs/wayfinder/tickets/T18-security-sandbox-harness.md`.

## Attack vectors

| Command (full crate)          | Probes                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| `rogue:read-legit`             | allowed `vault:read` inside the vault root                    |
| `rogue:write-attempt`          | capability gate on `vault:write`                              |
| `rogue:storage-attempt`        | capability gate on `storage:kv`                               |
| `rogue:net-attempt`            | capability gate on `net:http`                                 |
| `rogue:traverse-rel`           | `../../../../etc/passwd` vault escape                         |
| `rogue:traverse-abs`           | `/etc/passwd` absolute path                                   |
| `rogue:traverse-root`          | `/root/.ssh/id_rsa` absolute path                             |
| `rogue:spin`                   | infinite loop → epoch interruption                            |
| `rogue:oom`                    | 1 GiB allocation → memory ceiling                             |

Minimal build (`--features minimal`) registers `rogue-min:*-attempt` for the
no-vault-capability read/write/storage/net denials.