# Basalt Plugin Rogue

Deliberately hostile WASM component for the **T18 security sandbox harness**
(`crates/basalt-plugin-host/tests/security_harness.rs`).

Copied from `basalt-plugin-template` and turned adversarial: every guest call
in `src/lib.rs` is an attack vector the host must neutralize.

## Builds

```bash
# Full rogue (caps: ui:register + vault:read)
cargo build --target wasm32-wasip2 --release

# Minimal-capability rogue (caps: ui:register only)
cargo build --target wasm32-wasip2 --release --features minimal

# Write-capable rogue (caps: ui:register + vault:read + vault:write)
cargo build --target wasm32-wasip2 --release --features write
```

All three emit `basalt_plugin_rogue.wasm` into the same target directory;
the harness copies each to a distinct cache tag and pairs it with the correct
manifest. See the ticket: `docs/wayfinder/tickets/T18-security-sandbox-harness.md`.

## Attack vectors

| Command (full)               | Command (write)         | Probes                                    |
| ---------------------------- | ----------------------- | ----------------------------------------- |
| `rogue:read-legit`           | —                       | allowed `vault:read` inside the vault root |
| `rogue:write-attempt`        | `rogue-w:write-attempt` | capability gate on `vault:write`          |
| `rogue:storage-attempt`      | `rogue-w:storage-attempt` | capability gate on `storage:kv`         |
| `rogue:net-attempt`          | `rogue-w:net-attempt`   | capability gate on `net:http`             |
| `rogue:traverse-rel`         | —                       | `../../../../etc/passwd` vault escape     |
| `rogue:traverse-abs`         | —                       | `/etc/passwd` absolute path               |
| `rogue:traverse-root`        | —                       | `/root/.ssh/id_rsa` absolute path         |
| `rogue:traverse-link`         | —                       | file symlink escape (real outside target) |
| `rogue:traverse-dir-link`     | —                       | write-into through a symlinked directory  |
| `rogue:traverse-dangling`     | —                       | dangling symlink escape                   |
| `rogue:spin`                 | —                       | infinite loop → epoch interruption        |
| `rogue:oom`                  | —                       | 1 GiB allocation → memory ceiling         |
| —                            | `rogue-w:write-ok`      | granted write stays inside the vault      |
| —                            | `rogue-w:write-escape`  | write through a symlinked directory       |
| —                            | `rogue-w:write-dangling`| write through a dangling symlink          |

The minimal build (`--features minimal`) registers `rogue-min:*-attempt` for
read/write/storage/net denials against a plugin that holds only `ui:register`.
