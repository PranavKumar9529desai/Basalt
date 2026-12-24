# Single-source core–host seam

> **Amended by [ADR-0153](../vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> the manifest generates every endpoint table, byte/binary/host table,
> error-code set, binary-body response kind, and settings schema; Rust owns v5
> framing/dispatch/coded errors and Core forwards bytes. Generated-contract
> single-source rules stand.

- Status: accepted (extends [ADR-091](./0091-electron-migration.md))
- **Implementation correction:** the generated TS surface is exposed as bound endpoint **tables** (`createEndpointTables(transport)` → `queries`/`bulk`/`hostCommands`) rather than a generic `invoke` signature; the platform deliberately does not expose generic `invoke`. See [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) §1/§8.

The `native addon` (`crates/basalt-napi`) is the single source of truth for every core `transport endpoint`. Rust's `export_bindings` emits both `ts-rs` argument/result types and the unified `CoreEndpoints` TypeScript map directly from the endpoint table; `platform bridge` consumes that generated map through a single generic `invoke` signature alongside a TypeScript-owned `HostEndpoints` map checked exhaustively against `host adapter`, retiring regex scraping of Rust source files and numeric `ENDPOINT_IDS`.

All ephemeral IPC `Args` and `Result` structs use Rust-native `snake_case` on the wire (`rustc` enforces field names natively, `ts-rs` mirrors them 1:1, `tsc` enforces them at every caller) with `#[serde(deny_unknown_fields)]` and explicit optionality—persisted file formats (JSON Canvas, Bases) keep their own spec schemas. Transitional host-compatibility shims (`host_compat`, `runtime_adapter`, `State<T>`, `AppHandle`, `*_impl` twin wrappers) are removed in favor of `&AppState`, direct path helpers, and direct bounded event emission, and no command name exists in both the core endpoint table and `host adapter` (`open_in_system` executes in `host adapter` after one Rust validation call).
