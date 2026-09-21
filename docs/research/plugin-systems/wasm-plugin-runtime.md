# WASM-Based Plugin Systems in Rust Desktop Applications

**Research area:** plugin-systems
**Date:** 2026-09-16
**Scope:** WASM runtimes for Rust, the WASM Component Model, WASI (WASI 0.2 / preview2), real-world plugin systems (Zed, Extism, Shopify Functions), typed crossing of the host/guest boundary, performance, hot reload, memory isolation, and the 2025–2026 crate ecosystem — evaluated for embedding a plugin runtime in a Rust desktop application (Basalt is a Tauri/Rust backend + React frontend; there is already a `crates/basalt-wasm` crate that compiles Rust to `wasm32-unknown-unknown` for in-browser consumption — that is _guest-side_ WASM via wasm-bindgen, a different direction from the _host-side plugin runtime_ surveyed here).

---

## 1. WASM runtimes for Rust

The three runtimes named in the brief plus the serious alternatives, rated for use as an embedded plugin host in a Rust desktop app.

| Runtime                       | Language | Compilation                                                                                                       | WASI                      | Component Model                     | Embeddable from Rust                              | Maturity / Activity                                                                                                |
| ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Wasmtime**                  | Rust     | Cranelift JIT, AOT (`wasmtime compile`), incremental compilation cache, pooling allocator                         | p0/p1/p2, p3 experimental | Yes — first-class, async support    | First-class `wasmtime` crate + `wasmtime-wasi`    | Very active, Bytecode Alliance flagship; v48.x (2026)                                                              |
| **Wasmer**                    | Rust     | Pluggable: singlepass (fast compile, slow code), Cranelift, LLVM (fastest code); headless mode; cross-compilation | WASI + WASIX              | Partial; WASIX is its own ecosystem | `wasmer` crate                                    | Active; v7.x (7.4.2, 2026-09); ~21k GitHub stars                                                                   |
| **wasm3**                     | C        | Interpreter only                                                                                                  | Yes (many apps)           | No                                  | `wasm3-rs` and C FFI                              | Maintenance-mode since 2022 (maintainer's home destroyed in the war in Ukraine); 8k stars; ~30x slower than native |
| **wasmi**                     | Rust     | `no_std`-friendly interpreter                                                                                     | Partial                   | No                                  | `wasmi` crate (pure Rust, zero unsafe by default) | Maintained by Parity; popular where determinism/embedded constraints matter                                        |
| **WAMR (wasm-micro-runtime)** | C        | Fast interpreter + optional LLVM JIT/AOT                                                                          | Yes                       | Partial                             | via C FFI                                         | Intel/Bytecode Alliance; aimed at embedded/IoT                                                                     |
| **V8 / Node**                 | C++/JS   | TurboFan JIT                                                                                                      | Experimental              | No (its own JS+wasm stack)          | via napi/embedding — heavy                        | Mature; recommended by an independent 2021 benchmark for "headless" use, but huge footprint for a desktop app      |

### Recommendation for a plugin host

- **Wasmtime is the default choice** for a Rust desktop plugin system. It is the only runtime with first-class Component Model + async host support, it is the runtime Zed ships, and the `wasmtime` / `wasmtime-wasi` crates are the best-documented embeddings in Rust. Wasmtime is also what Extism builds on.
- **Wasmer** is the strongest alternative: excellent embedding ergonomics and the multi-compiler story (use `singlepass` for compile-speed, `llvm` for peak runtime perf, `headless` for shipping pre-compiled modules). Its WASIX extension (threads, sockets, processes) is more permissive than stock WASI.
- **wasm3 / wasmi / WAMR** are only appropriate if you need tiny footprint, no JIT (no executable-page allocation, e.g. iOS/WebAssembly-hosted), or interpreter-level determinism. wasm3 is effectively in maintenance; it is not where new plugin systems should bet.
- V8/Node is overkill and its sandboxing story for untrusted third-party plugins inside a desktop app is weaker than WASM's (no memory isolation from host).

Performance data (from an independent 2021 Q1 libsodium benchmark run): native ≈ 2x faster than Wasmtime on aarch64 (Wasmtime ran ~54% of native speed), Wasmer-cranelift slightly behind, wasmer-llvm near-LLVM-runtime levels, wasm3 ~30x slower than native, WAMR ~46x slower. That benchmark is dated — Wasmtime has gotten substantially faster since (its claims: "near-native", low-overhead host calls). See §8.

Sources: [wasmtime.dev](https://wasmtime.dev), [docs.rs wasmer](https://docs.rs/crate/wasmer/latest), [wasmer README](https://github.com/wasmerio/wasmer), [wasm3 repo](https://github.com/wasm3/wasm3), [00f.net runtime benchmark](https://00f.net/2021/02/22/webassembly-runtimes-benchmarks/), [wasm3-rs](https://github.com/wasm3/wasm3-rs)

---

## 2. The WASM Component Model

### What it is

The Component Model is an architecture (binary format + type system + calling convention) layered on top of **core WASM modules**. Conceptually: core modules are like object files, components are like ELF/DLLs — hermetic, typed, composable binaries.

- Core-module function types are limited to `i32`, `i64`, `f32`, `f64`; strings/lists/records/variants must be passed as `(offset, length)` integer pairs into a shared linear memory, with the memory exported/imported by convention. Nothing in the type system prevents confusing an offset for a length, or indexing into the wrong memory.
- A **component** replaces this with **interfaces** written in **WIT** (WebAssembly Interface Types), whose bit-level layout is defined by the **Canonical ABI**. A function whose WIT signature is `remove-duplicates: func(s: string) -> string` is lowered to the core-level memory shuffling automatically by the runtime. Components may not export their memory at all — all interaction happens through typed imports/exports, which both reinforces sandboxing and permits interop between languages with different memory models (GC'd vs linear).
- Components are **self-describing**: `wasm-tools component wit foo.component.wasm` prints the WIT package embedded in the binary. Component binaries carry version `0x1000d` in their header (vs `0x1` for core modules).
- A "world" is the interface contract of a component: what it imports (provided by the host) and what it exports (implemented by the plugin). Host-provided things can include entire interfaces, e.g. `import my-plugin-api;` plus `export run: func();`.

### How it enables typed plugin interfaces

For a plugin system this is the load-bearing property: the plugin's contract is a checked `world` in WIT. Host and guest bindings are both _generated_ from the same `.wit` file:

- **Guest (plugin) side:** Rust compiled to `wasm32-wasip2` with `wit-bindgen` — generated `Guest` trait with typed Rust signatures; `#[plugin]`-free, plain `impl Guest for MyPlugin`.
- **Host (app) side:** `wasmtime::component::bindgen!` generates a * typed `*` `Component` wrapper with named, typed async/sync call methods, resource handles, and a `Linker` that wires the host's implementations of the world's imports.

The interface evolution is pinned in the WIT (`package docs:adder@0.1.0`) — versioning is built into the type system, so a host can refuse a plugin whose world it can't satisfy, and APIs can evolve compatibly (`interface add { add: func(x: u32, y: u32) -> u32; }`).

### Production readiness (as of 2025–2026)

- **WASI 0.2** (a stable set of WIT definitions _built on the component model_) was released January 25, 2024 as the first stable WASI release. It ships two worlds: `wasi-cli` (files, sockets, clocks, random — roughly POSIX-shaped) and `wasi-http` (HTTP proxy world).
- **Rust 1.82** (2024-10-17) made `wasm32-wasip2` a **tier-2 target**, installable via `rustup target add wasm32-wasip2`; `cargo build --target wasm32-wasip2` now emits a component directly (no post-processing). Rust 1.83 added native `std::net` support for the target.
- The component model is the production backbone of Wasmtime's plugin story: **Zed has shipped extensions compiled to `wasm32-wasip2` components since 2024**, and `wasmtime::component` + WASI 0.2 are also what Extism's plugins can target (`extism` pins wasmtime 48 with `p1` WASI; components are supported).
- `cargo-component` (the earlier component-build tool) is **in the process of being deprecated** for the common case, per the official component-model docs — native tooling (`wasm32-wasip2` + `wit-bindgen`) now covers WASI-only projects; `cargo-component` remains useful for non-WASI custom WIT interfaces.
- Still maturing: WASI **0.3** (the big banner is _async_ — `future`/`stream` types in WIT) is explicitly experimental; Wasmtime's `wasmtime_wasi::p3` is "experimental, unstable and incomplete". The component-model _spec itself_ is still proceeding through the WebAssembly standards process. Practical guidance: **the technology is production-usable today** (Zed, Extism, Fastly, Cloudflare Workers-lite ecosystems prove it), but treat WIT/component binary format as a _versioned_ contract, not a frozen ABI — pin your host's accepted plugin API versions (Zed embeds API version negotiation into its extension manifest).

Sources: [Component Model docs — why-component-model](https://component-model.bytecodealliance.org/design/why-component-model.html), [Component Model docs — status (WASI 0.2.0)](https://component-model.bytecodealliance.org/), [WASI 0.2 announcement](https://bytecodealliance.org/articles/WASI-0.2), [Rust blog — wasip2 tier 2](https://blog.rust-lang.org/2024/11/26/wasip2-tier-2.html), [component-docs Rust tutorial](https://component-model.bytecodealliance.org/language-support/building-a-simple-component/rust.html), [cargo-component README](https://github.com/bytecodealliance/cargo-component), [wit-bindgen README](https://github.com/bytecodealliance/wit-bindgen), [wasm-tools](https://github.com/bytecodealliance/wasm-tools)

---

## 3. Wasmer + WASI (`wasmer-wasi`)

**Embedding WASI in Wasmer.** The `wasmer` crate has a `wasmer-wasi` companion; the canonical flow:

```rust
use wasmer::{Store, Module, Instance, imports};
let mut store = Store::default();
let module = Module::new(&store, &module_wat)?;
let import_object = imports! {};
let instance = Instance::new(&mut store, &module, &import_object)?;
```

WASI support in Wasmer is capability-based: _"Secure by default. No file, network, or environment access, unless explicitly enabled."_ The runtime exposes WASI (preview1 at minimum; WASI 0.2 component support exists) plus **WASIX**, Wasmer's superset adding threads, sockets, and process spawning — this is how WASM plugins under Wasmer get networking that stock WASI 0.1 lacked.

**Host functions.** Wasmer links host functions via `imports!` / `Function::new_typed &store, closure` — plugins call them as imports, host passes callbacks with typed WASM signatures. This is the general mechanism for "can WASM access host functions": yes, but only the ones you explicitly link, and only with the signatures you allow.

**Filesystem.** Via WASI `preopened directories` — the host _pre-opens_ only specific directories into the guest namespace (rooted paths). WASIX additionally allows `wasi_unsafe`-style escape hatches; default is deny.

**Networking.** Stock WASI 0.1 in Wasmer has no sockets; networking arrives via WASIX (`wasi::net` with `TcpListener`/`TcpStream`) or via the new WASI 0.2 `wasi:sockets` world interfaces. For a plugin system, the safer pattern (used by Extism) is to _not_ hand the guest sockets at all, and instead expose a host-controlled HTTP API (see §6 `allowed_hosts`).

**Compilers & deployment.** Three pluggable engines: `singlepass` (very fast compile time, slower code — good for interactive iteration), `cranelift` (balanced; also the middleware), `llvm` (slowest compile, fastest code — production). **Headless mode** serializes a compiled module so the shipped host needs no compiler at all — load time drops to near-instant; also supports **cross-compilation** of pre-compiled modules across target architectures. `js` cargo feature lets the Rust runtime itself compile to WASM (e.g. run plugins in Node/browser).

Sources: [docs.rs wasmer](https://docs.rs/crate/wasmer/latest), [wasmer README](https://github.com/wasmerio/wasmer), [wasmer.io](https://wasmer.io), [docs.wasmer.io](https://docs.wasmer.io/)

---

## 4. Wasmtime + WASI (`wasmtime-wasi`)

### WASI versions supported

`wasmtime-wasi` (v48.x, 2026) implements all four generations in one crate:

- `p0` — WASIp0 (`wasi_unstable`)
- `p1` — WASIp1 (`wasi_snapshot_preview1`) — the classic CLI-era WASI; core-module based
- `p2` — WASIp2 (WASI 0.2) — **component-model based**, with modules: `cli`, `clocks`, `filesystem`, `random`, `sockets`, `http`, `poll`
- `p3` — WASIp3 (WASI 0.3) — experimental, unstable, incomplete (the async work)

WASI 0.2 adds what 0.1 lacked: **sockets** and **HTTP** are first-class WIT worlds. Rust `std::net` works on the `wasm32-wasip2` target since Rust 1.83.

### Embedding details (the concrete API)

The embedder state is a `WasiCtx` inside the Wasmtime `Store`, built with a builder:

```rust
let mut ctx = WasiCtxBuilder::new();
ctx.inherit_stdio()
    .env("PWD", &path)
    .preopened_dir(&path, ".", wasmtime_wasi::FsPerms::ReadWrite)?;
let mut store = wasmtime::Store::new(&engine, WasmState { ctx, table: ResourceTable::new(), /* ... */ });
```

Key types from `wasmtime_wasi`: `WasiCtx` (per-`Store` WASI state), `WasiCtxBuilder` (inherits stdio, env vars, preopened dirs), `WasiView` / `WasiCtxView` (trait plumbing so your `Store` data _is_ the WASI ctx), `FsPerms` (per-preopen permission bits), plus host impls for clocks, random, sockets, HTTP. Internally it's implemented on **tokio**, so WASI I/O on the host side runs on a tokio runtime (Zed explicitly spawns its extension message loop on tokio for this reason).

Two I/O capability patterns matter for plugins:

1. **Filesystem** — capability-based _preopens_: you grant exactly the directories you want, rooted at guest-visible paths, read/write per-preopen. Zed grants each extension exactly one per-extension working directory with `FsPerms::ReadWrite`.
2. **Networking** — under WASI 0.2 you can link `wasi:sockets` / `wasi:http` / `wasi:cli` interfaces selectively; but many plugin hosts (Extism) gate HTTP _behind a custom host function_ instead, so every request is attributable and rate-limited by the host.

### Performance characteristics

- **Cranelift** code generator: high-quality machine code via JIT, plus **AOT** (`wasmtime compile`) and an **incremental compilation cache** (`Config::enable_incremental_compilation`) so re-loads of unchanged binaries skip recompilation.
- **Pooling allocator** (`Config::allocation_strategy(AllocationStrategy::Pooling)`) preallocates instance/memory slots — dramatically cheaper instantiation for many concurrent instances; also bounds total memory deterministically. Extism enables it in production.
- **Parallel compilation** of functions for big modules.
- **Epoch interruption** (`Config::epoch_interruption(true)` + `engine.increment_epoch()` on a timer + `store.set_epoch_deadline(1)` / `store.epoch_deadline_async_yield_and_update(1)`) — cooperative timeslicing of guest code _even inside async host calls_, which is important when untrusted plugins may loop forever (see Zed's exact usage).
- Optimized "for efficient instantiation, low-overhead calls between the embedder and wasm, and scalability of concurrent instances" (vendor claim); independent 2021 measurement put it at ~54% of native speed on aarch64, and it has improved since.
- 24/7 OSS-Fuzz fuzzing, RFC process for features, Spectre mitigations (see §11).

Sources: [wasmtime.dev](https://wasmtime.dev), [wasmtime-wasi docs.rs](https://docs.rs/wasmtime-wasi/latest/wasmtime_wasi/), [Wasmtime security doc](https://docs.wasmtime.dev/security.html), [00f.net benchmark](https://00f.net/2021/02/22/webassembly-runtimes-benchmarks/), Zed source usage (§7)

---

## 5. Real-world Rust WASM plugin systems

### Zed (editor) — the flagship desktop example

Rust desktop app, extensions are Rust compiled to **WASM components** (`wasm32-wasip2`), hosted on Wasmtime. Deep dive in §7. Hundreds of extensions shipped (languages, themes, LSP integrations, debuggers, MCP servers).

### Extism — universal plugin framework

A framework _built to be_ the plugin layer: host SDKs in 16+ languages, PDKs in 10+, runtime on Wasmtime. Deep dive in §6. Used for plugin systems, FaaS, codegen. 5.7k GitHub stars.

### Shopify Functions — server-side, JS-on-WASM

Shopify lets merchants inject custom code into checkout backend logic (discounts, shipping, payments). Functions are **WebAssembly** binaries running "inline on Shopify's global infrastructure... executing in under 5ms", built with **Javy**, the JS-to-WebAssembly toolchain (originally created by Shopify, now a Bytecode Alliance project; produces small 1–16KB modules with dynamic linking, 869KB+ statically linked). Chosen over shipping a JS interpreter per-request: WASM gives cold-start speed, deterministic resource accounting, and a sandbox, while plugin authors write familiar JS.

### wasmcloud, krustlet, shareup — smaller Rust/edge examples

- **wasmcloud** (Rust) — actor model where actors are WASM modules with capability links; pluggable runtime backends including wasm3 and Wasmtime.
- **krustlet** — "Kubernetes kubelet written in Rust"; runs WASI workloads; used wasm3 as one runtime backend.
- **shareup** — Rust collaboration app running plugins in wasm3.

### Cloudflare Workers / Fastly Compute / Fermyon Spin

Not desktop, but the same host-embedding techniques at scale: Cloudflare embeds V8, Fastly's Viceroy embeds Wasmtime, Fermyon Spin embeds Wasmtime. All use the "typed interface / capability-gated imports" model.

### Figma — an important negative example for the brief

Figma's **plugin platform is JavaScript**, not WASM: plugins run in a sandboxed iframe with a capability-gated `postMessage` bridge to the editor (no DOM, no network except through Figma's API). Figma does compile its _own_ Rust core to WASM internally, but customer plugins are JS. This is the canonical "JS sandboxed by architecture" alternative to WASM (see §13).

Sources: [Zed extension docs](https://zed.dev/docs/extensions/developing-extensions), [Zed source](https://github.com/zed-industries/zed), [Extism](https://github.com/extism/extism), [Shopify Functions blog](https://www.shopify.com/partners/blog/shopify-functions), [Javy](https://github.com/Shopify/javy), [wasmcloud](https://wasmcloud.dev), [krustlet-wasm3](https://github.com/deislabs/krustlet-wasm3), [shareup](https://shareup.app/blog/introducing-shareup), [wasm3 README (used-by)](https://github.com/wasm3/wasm3), [VS Code extension host docs](https://code.visualstudio.com/api/advanced-topics/extension-host) (for the JS-side comparison)

---

## 6. Extism — universal plugin framework

Extism's positioning: _"make all software programmable"_ — a battle-tested, language-agnostic plugin layer on top of Wasmtime, so you don't build the plugin plumbing yourself.

### Architecture

- **Host SDK** (`extism` crate in Rust; 15+ other languages). You hand it a **manifest** and it gives you a `Plugin` handle; `plugin.call::<Input, Output>(name, input)` is the whole interface.
- **Runtime**: the Rust SDK is a thin layer over **Wasmtime** (`wasmtime 48`, features: `cranelift`, `parallel-compilation`, `pooling-allocator`, `gc`, `coredump`, `cache`) + `wasmtime-wasi` (`p1` WASI, and component support upstream). Extism buys you: module registry/loading (data, file, URL with hash verification), runtime limits, an easier host-function linking story, and cross-SDK consistency.
- **PDKs** (Plug-in Development Kits): guest-side libraries (Rust: `extism-pdk`, plus Go, JS, Python, C#, Zig, C, Haskell, AssemblyScript) that encode the ABI. Plugins export functions; the PDK provides `InputString()/OutputString()`, config, variables, HTTP, and memory management. Rust PDK example:

```rust
use extism_pdk::*;
#[plugin_fn]
pub fn greet(name: String) -> FnResult<String> {
    Ok(format!("Hello, {}!", name))
}
```

- **Data crossing**: Extism is intentionally **byte-oriented with serde on top** — the `extism-convert` crate provides `Json`, `Msgpack`, and `Protobuf` extractor-wrappers (axum-extractor style) that encode/decode Rust types across the boundary. Simple, but **not statically type-checked at the boundary** (a WIT world would be).
- **Manifest** (host-side constraints, all enforced):
  - `memory.max_pages` (64KiB pages), `memory.max_http_response_bytes`, `memory.max_var_bytes`
  - `allowed_hosts` — "if left empty then no hosts are allowed and if `null` then all hosts are allowed" — HTTP is **host-controlled**, not WASI sockets
  - `allowed_paths` — host-dir → plugin-path mappings, only honored when WASI capabilities are granted
  - `config` — free-form host→plugin configuration
  - `wasm[]` — code sources with optional SHA-256 hashes
- **Host functions**: bi-directional calls — host injects a function (name, `WasmValueType` params/returns, `UserData` opaque pointer); plugin declares it `extern`. Data types are the core WASM scalar set (`I32/I64/F32/F64/V128`); strings/JSON go through memory offsets. `UserData` must be `Send + Sync` when plugins are pooled across threads.
- **Extra utilities over vanilla runtimes** (vendor claims): persistent module-scope variables, secure host-controlled HTTP (no WASI needed), runtime limiters & timers, simpler host-function linking.
- **Typed bindings generator**: **XTP Bindgen** (`xtp-bindgen`, OpenAPI-inspired YAML schema) generates a full plugin project + bindings for TS/Go/Rust/Python/C#/Zig/C++ from one schema — the "WIT-lite" path for Extism-style byte/JSON contracts.

### Extism vs hand-rolled Wasmtime+WIT

|                         | Extism                                                     | Wasmtime + wit-bindgen (hand-rolled)                                  |
| ----------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------- |
| Interface contract      | Bytes + serde (Json/Msgpack/Protobuf), optional XTP schema | WIT worlds, generated typed code both sides, checked at instantiation |
| Type safety at boundary | Runtime (serde errors)                                     | Compile-time (both sides generated from same WIT)                     |
| Multi-language plugins  | 10+ PDKs                                                   | Rust/C/C++/C#/Go (wit-bindgen guests); others via toolchains          |
| Control                 | Framework conventions                                      | You own everything                                                    |
| Maintenance             | You depend on Extism's roadmap                             | You depend on Bytecode Alliance tooling (more core, and Zed-proven)   |

Sources: [Extism repo](https://github.com/extism/extism), [Extism overview docs](https://extism.org/docs/overview), [Extism PDK docs](https://extism.org/docs/concepts/pdk/), [Host Functions docs](https://extism.org/docs/concepts/host-functions/), [Manifest docs](https://extism.org/docs/concepts/manifest/), [extism-convert](https://github.com/extism/extism/tree/main/convert), [rust-pdk](https://github.com/extism/rust-pdk), [xtp-bindgen](https://github.com/dylibso/xtp-bindgen)

---

## 7. Zed editor extensions — architecture deep dive

Zed is the closest production analog to "WASM plugins in a Rust desktop app", so its exact mechanics are worth cataloging.

### Packaging & build

- An extension is a Git repo with an `extension.toml` manifest (`id`, `name`, `version`, `schema_version`, `authors`, ...), optional declarative assets (languages/`config.toml` + Tree-sitter `highlights.scm`/`indents.scm`/`outline.scm`, `themes/*.json`, `snippets/*.json`), and optional **Rust** code compiled to WASM.
- Rust extensions: `[lib] crate-type = ["cdylib"]`, depend on `zed_extension_api` (versioned; the crate exposes the `Extension` trait + `register_extension!` macro + typed API), compiled with **`cargo build --target wasm32-wasip2`** (see `const RUST_TARGET` in `extension_builder.rs`; the compile pipeline then strips custom/debug sections with `wasm-encoder`/`wasmparser` and extracts the extension API version **from the component binary**).
- Practical footguns documented by Zed: `std::env::var` doesn't work as expected inside the guest — use `zed_extension_api::current_platform()` and the `Worktree` API; `cfg!` doesn't behave like native; `stdout/stderr` are forwarded to the host.

### Host-side runtime (crates/extension_host)

- **Engine** (one shared `wasmtime::Engine` per app, lazily initialized): `wasm_component_model(true)`, `enable_incremental_compilation(cache_store())`, `epoch_interruption(true)`. A background task calls `engine.increment_epoch()` every ~100ms so guest code yields — a documented workaround for async-execution-during-`Future::poll` blocking.
- **Instantiation** per extension: `Component::from_binary(&engine, &wasm_bytes)` → `wasmtime::Store::new(&engine, WasmState { ctx: wasi_ctx, table: ResourceTable::new(), host, capability_granter, manifest, ... })` → `Extension::instantiate_async(&executor, &mut store, ...)` → typed `call_init_extension(&mut store)`.
- **WIT contract**: `wasmtime::component::bindgen!` with `imports: { default: async | trappable }` and `exports: { default: async }` against versioned WIT dirs (`crates/extension_api/wit/since_v0.x.y`) — the API is literally a WIT world evolving in lockstep with the host. Host resources are mapped with `with: { "worktree": ExtensionWorktree, "project": ..., "key-value-store": ..., "zed:extension/http-client.http-response-stream": ... }` where `ExtensionWorktree = Arc<dyn WorktreeDelegate>` etc. — **host object handles live in the `ResourceTable`** and are passed to the guest as typed `Resource<T>` handles.
- **WASI ctx per extension**: `inherit_stdio()`, `env("PWD", ...)`, `env("RUST_BACKTRACE", "full")`, and **preopened exactly one per-extension working directory** (`.`) with `FsPerms::ReadWrite`. No network through WASI; HTTP goes through the `http-client` interface (host-controlled, and a `HttpClient` trait the host implements).
- **Concurrency model**: each extension gets an actor task reading an `mpsc::UnboundedReceiver<ExtensionCall>`; host→plugin calls are marshaled as messages that run `(call)(&mut extension, &mut store)` on that task. WASI-dependent work is spawned on tokio (wasmtime-wasi is tokio-based). Host→plugin calls are async on both sides.
- **Capabilities**: `CapabilityGranter` gates privileged operations against `granted_capabilities` from settings — the extension declares what it needs (`ExtensionCapability`), the user approves, the granter enforces. This is a _host-side policy layer on top of WASM's mechanical sandbox_.

### API surface extensions get

From the `zed_extension_api` crate (v0.7.0, docs.rs): `Extension` trait methods for language servers (`language_server_command`, `language_server_initialization_options`, workspace configuration, additional init options), debug adapters (`DebugAdapterBinary`, `start_debugging` request types), slash commands, MCP/context servers, tasks (`TaskTemplate`, `SpawnInTerminal`), key-value store, project/worktree access (env vars, which binaries exist on `PATH`, canonicalization). Host functions: `download_file`, `github_release_by_tag_name`, `latest_github_release`, `npm_install_package`, `npm_package_latest_version`, `node_binary_path`, `make_file_executable`, `current_platform`, `set_language_server_installation_status`. Modules: `http_client`, `process`, `settings`, `lsp`. Plus declarative: languages/grammars (Tree-sitter compiled to WASM via `wasi-sdk` clang), themes, snippets, debuggers, MCP servers.

Sources: [Zed developing-extensions docs](https://zed.dev/docs/extensions/developing-extensions), [Zed languages docs](https://zed.dev/docs/extensions/languages), [zed_extension_api docs.rs](https://docs.rs/zed_extension_api/latest/zed_extension_api/), [Zed extension_builder.rs](https://github.com/zed-industries/zed/blob/main/crates/extension/src/extension_builder.rs), [Zed extension_host Cargo.toml](https://github.com/zed-industries/zed/blob/main/crates/extension_host/Cargo.toml), [Zed wasm_host.rs](https://github.com/zed-industries/zed/blob/main/crates/extension_host/src/wasm_host.rs), [Zed wasm_host/wit](https://github.com/zed-industries/zed/tree/main/crates/extension_host/src/wasm_host/wit)

---

## 8. Performance: WASM plugin execution vs native

### Throughput

The most-cited independent measurement is Frank Denis' libsodium benchmark (2021 Q1), which runs the same crypto suite as WASM and native:

- **Native ≈ 2x Wasmtime** on aarch64 (~54% of native speed); Wasmer-cranelift close behind, Wasmer-LLVM and WAVM at LLVM levels (WAVM ~15% ahead of Wasmer-LLVM); V8/TurboFan (Node) second overall.
- **Interpreters**: wasm3 ~30x slower than native; WAMR ~46x slower. wasm3's CoreMark numbers (its own doc) are dramatically below JIT runtimes.
- Caveats: 2021 data; Wasmtime's Cranelift work (new backends, incremental compilation, faster host calls, better inlining of the canonical ABI) has moved the number since; treat "2x" as an upper-bound-order-of-magnitude, and note the properties that matter for _plugin_ use: plugin code is usually I/O-bound (LSP bridging, file transforms) where the wasm overhead is noise next to process spawns, so the practical cost is the **boundary crossing**, not the compute.

### Cold start & JIT compilation

- **First load**: compile wasm→machine code. Cranelift is fast at compile time (much faster than LLVM-based Wasmer-llvm); Extism enables `parallel-compilation`; Wasmer's `singlepass` trades code quality for very fast compiles (good for interactive/iteration).
- **Subsequent loads**: `Config::enable_incremental_compilation` caches compiled artifacts keyed by module+config hashes (Zed enables it and caches a `CacheStore`), so restarting the app with the same plugins skips recompilation. Wasmer's **headless mode** serializes compiled modules for instant load.
- **Instantiation** (per instance, after compile): Wasmtime's `pooling-allocator` preallocates memory/table slots so new instances are cheap; the Wasmtime CLI's "-O" and Wasmer's compiled-cache story exist too. Instantiation cost is the reason serverless WASM (Fastly/Cloudflare/Shopify) works at request granularity.
- **Component-model overhead**: the Canonical ABI adds a (small, constant) copy/lower layer per boundary crossing; Wasmtime's component bindings generate glue that optimizes well; async component calls have minimal extra overhead but cross a future boundary.

### Memory isolation overhead

Bounds-checked memory accesses are the traditional cost; Wasmtime elides checks for "static" memories by relying on **guard pages** and page faults (OS-level protection with no per-access cost), at the cost of address-space reservation (default guard: 2 GB), with Spectre mitigations applied when checks are actually emitted ("dynamic" memories). Net effect for a plugin host: near-zero steady-state overhead for typical workloads.

Sources: [00f.net benchmark](https://00f.net/2021/02/22/webassembly-runtimes-benchmarks/), [wasm3 Performance doc](https://github.com/wasm3/wasm3/blob/main/docs/Performance.md), [Wasmtime security doc (guard pages/Spectre)](https://docs.wasmtime.dev/security.html), [wasmtime.dev features](https://wasmtime.dev), [Extism runtime Cargo.toml (parallel-compilation, pooling-allocator)](https://github.com/extism/extism/blob/main/runtime/Cargo.toml)

---

## 9. Type safety across the WASM boundary

The boundary type story has three eras, and the choice between them is the single biggest architectural decision in a plugin system:

### 1. Raw core-module ABI (the bad old way)

`func(offset: i32, length: i32) -> [i32, i32]` — pointers into an exported linear memory, conventions agreed out-of-band, nothing checked. Offset/length confusion is a _type error the compiler can't see_. Only justified for trivial, in-house plugins.

### 2. WIT + wit-bindgen + Canonical ABI (the component-model way — recommended)

- **WIT** is the IDL: `record`, `enum`, `variant`, `list<T>`, `string`, `option`, `result`, `tuple`, `stream`/`future` (WASI 0.3), and **`resource`** — host-owned handles (Zed's `Worktree`, `Project`, `KeyValueStore`, `HttpResponseStream` are WIT resources). Resources get an explicit lifecycle (host controls `drop`), which is how a plugin holds onto host state without raw pointers.
- **wit-bindgen** generates guest bindings (Rust/C/C++/C#/Go) from WIT; **`wasmtime::component::bindgen!`** generates the host side. Both sides share the same signatures — a plugin whose WIT `world` doesn't match the host's fails at **instantiation/typecheck** with a clear error, not at runtime.
- The **Canonical ABI** defines exact lowering/re-raising of every WIT type through core WASM, including where memory is allocated and who frees it — so mixed-language components can't disagree on layout.
- This is the ceiling Zed operates at: versioned WIT worlds, typed calls both directions, resources carrying `Arc<dyn Trait>` host objects.

### 3. Serialization schemes (Extism-style, and general)

Pass bytes, agree on an encoding:

- **serde** with self-describing formats: Extism's `Json`, `Msgpack`, `Protobuf` converters (`extism-convert`) — simple, flexible, but boundary is `Result<T, Error>` at runtime; schema drift surfaces as runtime decode errors, not compile errors.
- **FlatBuffers / Cap'n Proto**: zero-copy, schema-compiled, good for hot/frequently-crossed paths with large payloads; but you now maintain a second schema ecosystem alongside WIT, and you lose the component model's automatic memory interop. Only worth it if your plugin payloads are large and latency-sensitive and you are NOT using the component model.
- Extism's **XTP Bindgen** is the middle ground within the Extism world: schema → generated bindings for both sides, still byte/JSON-at-runtime.

**Recommendation for a new Rust desktop plugin system:** define the plugin contract as a WIT world (one source of truth), generate both sides, and keep serde JSON only for _human-facing_ configuration surfaces. You get compile-time contract checking on both sides, resource-safe host handles, and versioned evolution through the WIT package versioning.

Sources: [Component Model docs — why](https://component-model.bytecodealliance.org/design/why-component-model.html), [wit-bindgen README (WIT examples)](https://github.com/bytecodealliance/wit-bindgen), [component-docs Rust tutorial](https://component-model.bytecodealliance.org/language-support/building-a-simple-component/rust.html), [Zed wasm_host.rs bindgen block](https://github.com/zed-industries/zed/blob/main/crates/extension_host/src/wasm_host.rs), [extism-convert README](https://github.com/extism/extism/tree/main/convert)

---

## 10. Plugin hot-reloading

Can WASM plugins be hot-reloaded? Yes — and the design is mostly _host-side discipline_.

**Why WASM makes it easy:** a plugin instance is (linear memory + tables + a callable interface). There is no native code linkage to tear down. Reload = recompile the new bytes into a fresh `Component`, create a fresh `Store`, re-`instantiate`, then swap the handle your host code calls into. The runtime gives you the fast paths:

- **Incremental compilation cache** (`Config::enable_incremental_compilation`, Wasmtime): unchanged modules skip recompilation on every load; changed modules recompile only their deltas. Zed passes a process-wide cache so _app restarts_ are also fast.
- **Pooling allocator**: cheap repeated instantiation when many plugins or rapid reloads.
- **AOT/headless** (Wasmtime `wasmtime compile`, Wasmer headless): precompile during build/publish, load instantly at runtime.

**The real work is state policy.** Three state classes to get right:

1. **Guest state** (plugin globals, its linear memory) — lost on reload. Decide upfront whether reloads restart plugins (Zed's dev-extension flow effectively does: recompile → new `Component` → new `Store` → fresh `call_init_extension`).
2. **Host resources leased to the guest** (WIT `Resource<T>` in the `ResourceTable`) — drop them when the old store drops; don't leak (wasmtime's `ResourceTable` + `Store` teardown handles this if you push resources with proper drop glue).
3. **Persistent plugin data** — keep it on the _host_ side (key-value store, work dir files, or host services), so reload is stateless from the plugin-author's perspective. Zed gives each extension a persistent work directory (preopened via WASI) and a `KeyValueStore` — that is exactly the primitive a hot-reload story needs.

**Fairness while running:** an untrusted plugin that loops forever will block a reload. Wasmtime's **epoch interruption** (a timer bumps `engine.increment_epoch()`; guest checks its deadline and yields — including inside async host calls) is the standard cure; Wasmtime binding `Config::max_wasm_stack` and wasmtime's fuel (`Config::consume_fuel`) are the other limiters. Extism exposes simpler knobs (timeouts/limiters) on top of the same runtime.

**Practically:** you ship a small host-side "plugin registry" that watches plugin directories, compiles+instantiates new versions, runs the hot path with write-then-swap (or two-generation instance), and re-homes open resources. The same machinery that reloads on file-change also covers "install new plugin", "update", and "disable" — one code path.

Sources: [Zed extension_builder.rs (compile pipeline, wasm-encoder/parser)](https://github.com/zed-industries/zed/blob/main/crates/extension/src/extension_builder.rs), [Zed wasm_host.rs (epoch interruption, cache store)](https://github.com/zed-industries/zed/blob/main/crates/extension_host/src/wasm_host.rs), [Wasmtime Config docs (epoch/fuel/pooling)](https://docs.rs/wasmtime/latest/wasmtime/struct.Config.html), [Extism manifest docs (limits)](https://extism.org/docs/concepts/manifest/)

---

## 11. Memory model: isolation and host safety

**Can a plugin corrupt host state?** Not through WASM semantics — only through host-function bugs. This is the security contract:

- **Per-instance linear memory**: every module/instance gets its own address space; there is no shared memory between instances without explicit host participation (shared memories exist only under the threads proposal, which desktop plugin hosts typically disable).
- **Bounds checking**: all memory accesses are checked (or, in Wasmtime's static-memory config, backed by guard pages — the 2 GB guard region turns out-of-bounds into a page fault rather than a check per access; a _hole_ in this scheme is mitigated via dynamic-memory bounds-check emission when Spectre hardening is on).
- **Callstack isolation**: return addresses and spills live in implementation memory, invisible to the guest — classic stack-smashing against guest code is impossible.
- **Pointers are virtualization**: source-language pointers compile to offsets into linear memory; the guest never sees host virtual addresses.
- **No raw I/O**: everything crosses through imports the host explicitly linked; no syscalls, no UB per the spec ("there is no undefined behavior" — the spec is total over all inputs).
- **Isolation between instances**: Wasmtime zeroes linear memories/tables/instance memory on teardown to prevent cross-instance information leaks; hosts that reuse memory (pooling allocator) gain both perf and determinism.
- **Resource exhaustion is contained**: each instance's memory can be capped (`Config::max_memory_size`, `max_wasm_stack`; Extism manifest `memory.max_pages`); runaway allocation fails the _instance_, never the host process. Epochs/fuel bound CPU time.
- **Host defense-in-depth**: Rust-safe embedding APIs (you can't segfault the host through the public API), fuzzing (24/7 OSS-Fuzz), Spectre mitigations on bounds checks/`call_indirect`/`br_table`, control-flow integrity work (PAuth/BTI) in progress, and `wasm32` "reference types"/`externref` (anything the guest can hold that isn't a number) being host-controlled handles rather than addresses.

**The one real risk surface**: host functions. If a host callable takes an offset/length from a malicious guest and copies without validating against the _guest's_ memory bounds (or into host memory without checking), that's an unsound host bug. Mitigations: use WIT/generated bindings (which do the lowering safely), keep host-function arguments typed (no raw `(i32, i32)` pointers), and fuzz the host side. This is exactly why the component model forbids exporting memory — the dangerous tradition is designed out.

Sources: [Wasmtime security doc](https://docs.wasmtime.dev/security.html), [Component Model docs — why](https://component-model.bytecodealliance.org/design/why-component-model.html), [Extism manifest docs](https://extism.org/docs/concepts/manifest/)

---

## 12. Rust crates for WASM plugin systems — ecosystem state (2025–2026)

Core building blocks (all actively maintained unless noted):

| Crate / tool                               | Role                                                         | Notes                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `wasmtime` + `wasmtime-wasi`               | Runtime + WASI host                                          | v48.x (2026); component model, async components, incremental compilation, pooling allocator; the de-facto reference host               |
| `wasmer`                                   | Alternative runtime                                          | v7.x (2026); 3 compilers, headless, WASIX; docs.rs shows active releases                                                               |
| `wasm3-rs` / `wasmi`                       | Interpreter runtimes                                         | wasm3 maintenance-mode; wasmi for no_std/determinism                                                                                   |
| `wit-bindgen`                              | Guest bindings from WIT (Rust, C, C++, C#, Go)               | 1.4k stars, active; used by Rust's wasip2 toolchain story                                                                              |
| `wit` / `wasm-tools`                       | WIT parsing + component tooling                              | `wasm-tools component new` wraps core modules into components; `component wit` introspection                                           |
| `cargo-component`                          | Cargo subcommand for components                              | **being deprecated** for WASI-only projects (native `wasm32-wasip2` target replaces it); still the path for custom non-WASI WIT worlds |
| `wasi` (crates.io)                         | Rust bindings for WASI 0.2                                   | stdlib support growing (`std::net` since 1.83)                                                                                         |
| `extism` + `extism-pdk` + `extism-convert` | Full plugin framework + PDKs                                 | runtime on Wasmtime 48; Json/Msgpack/Protobuf converters                                                                               |
| `xtp-bindgen` (dylibso)                    | Schema → plugin bindings/project generator                   | Extism-ecosystem alternative to WIT                                                                                                    |
| `wasm-encoder` / `wasmparser`              | Binary-level read/write of modules & components              | What Zed uses to strip sections / inspect component versions                                                                           |
| `wasm-bindgen`                             | Guest-side bindings for `wasm32-unknown-unknown` in browsers | _different direction_ — existing `crates/basalt-wasm` uses this for frontend WASM, not for hosting plugins                             |
| WAMR                                       | C runtime for embedded                                       | Bytecode Alliance; not idiomatic for desktop hosts                                                                                     |

**State summary.** The "core" stack (Wasmtime + WASI 0.2 + wit-bindgen + `wasm32-wasip2` target) is stable and production-proven (Zed, Extism, Fastly, Fermyon). The _standardization_ layer is still moving: WASI 0.3/async (futures/streams) is explicitly experimental; the component-model spec is progressing through the WebAssembly CG. The main ecosystem risk for a new host is not "is this ready?" but "the ABI is versioned, not frozen" — the mitigation is to pin and version your plugin worlds, exactly as Zed does with per-version WIT and API-version negotiation. [INFERENCE] For a new project in 2026, build directly on `wasmtime` + WIT (the Zed path) unless you want the multi-language/edge ergonomics of Extism's manifest+PDK layer; do not build on wasm3 or cargo-component-dependent toolchains.

Sources: [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen), [cargo-component](https://github.com/bytecodealliance/cargo-component), [wasm-tools](https://github.com/bytecodealliance/wasm-tools), [Rust wasip2 blog](https://blog.rust-lang.org/2024/11/26/wasip2-tier-2.html), [component-docs status](https://component-model.bytecodealliance.org/), [wasmtime-wasi docs.rs](https://docs.rs/wasmtime-wasi/latest/wasmtime_wasi/), [wasmer docs.rs](https://docs.rs/crate/wasmer/latest), [extism repo](https://github.com/extism/extism)

---

## 13. WASM vs JS for plugins

| Dimension                      | WASM (as plugin substrate)                                                                                                                     | JS (embedded engine)                                                                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sandbox / memory**           | Hard: per-instance linear memory, no host pointers, no raw I/O, type-checked boundaries. Best-in-class for untrusted code.                     | Soft: depends on engine + host discipline. In desktop editors (VS Code), extensions run in a separate Node _process_, not in-process memory isolation — crash/perf isolation, not memory isolation. In Figma, iframe + `postMessage` capability bridge (no DOM). |
| **Performance**                | Near-native compute; predictable; no GC pauses; deterministic resource accounting (fuel/epochs)                                                | JIT can be fast for hot paths, but GC pauses and engine overhead; much slower for compute-heavy plugins; startup cost of a JS engine in-process                                                                                                                  |
| **Cold start / footprint**     | Wasmtime added as a library: a few MB; instance instantiation in µs–ms (precompiled); no second language runtime                               | Embedding a JS engine (V8/QuickJS/Duktape) adds a big runtime; QuickJS (as used by Javy) keeps it small; Node process model adds IPC complexity                                                                                                                  |
| **Developer experience**       | Rust/C/C++/Go/C#/TS(Asc)/Zig guest toolchains; wasm-opt; WIT is an IDL to learn; compile step; error messages improving (wasip2 + wit-bindgen) | JS is the largest ecosystem on earth; no compile step; dynamic (no boundary types); debugging is mature (Chrome DevTools, VS Code)                                                                                                                               |
| **Ecosystem**                  | Growing fast, but young: WIT registries, component registries nascent; most plugin logic still needs host-provided services for I/O            | Massive: npm/CPAN/PyPI-style availability; most "plugins" already exist                                                                                                                                                                                          |
| **Type safety at boundary**    | WIT gives compile-time checked contracts for free                                                                                              | Dynamic; schema = discipline (JSON schema, zod)                                                                                                                                                                                                                  |
| **Determinism & auditability** | Total: no UB, no host syscalls, capability-gated I/O; ideal for third-party/marketplace code                                                   | Engine semantics + host APIs; less auditable                                                                                                                                                                                                                     |
| **Real-world anchors**         | Zed (Rust plugins), Extism, Shopify Functions (JS _source_ → WASM _binary_ via Javy), Fermyon/Fastly/Cloudflare-lite (serverless)              | VS Code (Node extension host + web worker host), Figma (iframe + postMessage), Adobe, JetBrains (JVM), Neovim (Lua)                                                                                                                                              |

**The hybrid that matters**: **JS source compiled to WASM** (Shopify/Javy model — and TinyGo/AssemblyScript for other languages). Plugin authors get the JS DX and ecosystem; the host gets WASM's cold-start, sandbox, and resource accounting, executed on Wasmtime. Trade-off: the JS engine is _packaged inside the plugin binary_ (QuickJS), so every plugin carries it (869KB+ static; 1–16KB with dynamic linking), and the boundary contract is bytes/JSON, not WIT types.

**Decision heuristic for a Rust desktop app:** use WASM+WIT for first-class plugins (your own core concern: safety, ABI stability, determinism, low overhead — Zed proves this works in exactly this shape). Offer a JS-on-WASM layer (Javy-style) only if your plugin audience is non-Rust web developers and you can absorb the per-plugin engine size and the untyped JSON boundary. Avoid in-process JS engines (V8/Node) for third-party plugin code in a desktop app if you care about memory isolation — WASM in-process isolation is strictly stronger.

Sources: [VS Code extension host docs](https://code.visualstudio.com/api/advanced-topics/extension-host), [Zed extension docs](https://zed.dev/docs/extensions/developing-extensions), [Shopify Functions blog](https://www.shopify.com/partners/blog/shopify-functions), [Javy](https://github.com/Shopify/javy), [Extism](https://github.com/extism/extism)

---

## Appendix: recommended architecture for Basalt

Given Basalt (Tauri/Rust backend, existing `crates/basalt-wasm` for frontend-side wasm):

1. **Runtime:** `wasmtime` + `wasmtime-wasi` (v48.x), component model enabled, incremental compilation cache, pooling allocator, epoch interruption. Alternative worth a spike: Extism on top of the same runtime if you'd rather rent the plugin plumbing (manifest, PDKs, host-function linking, limits) than own it.
2. **Contract:** one WIT `world` per plugin category (e.g. `basalt:plugin/note-transform`, `basalt:plugin/command`, `basalt:plugin/vault-extension`), versioned; `wit-bindgen` for guests, `wasmtime::component::bindgen!` for the host. Host resources (vault handle, document, selection, settings) exposed as WIT `resource`s; no raw pointer ABI anywhere.
3. **Guest toolchain:** require `cargo build --target wasm32-wasip2` (tier-2, stable) with `crate-type = ["cdylib"]`; ship a `basalt-plugin-api` crate mirroring `zed_extension_api`'s shape (trait + `register_extension!`-style macro + typed helpers).
4. **Capabilities:** WASI preopens limited to a per-plugin work dir; HTTP/network via host interface only (`allowed_hosts`-style allowlist if using Extism); a `CapabilityGranter`-style policy layer gating privileged calls; per-plugin memory/CPU limits.
5. **Hot reload:** plugin registry watches plugin dirs → recompile (cache makes unchanged load cheap) → fresh `Component`+`Store` → re-init; persistent plugin state lives host-side (key-value store + work dir).
6. **Security posture:** treat every plugin as untrusted; rely on WASM isolation, not trust; fuzz host functions; keep the host-side linker minimal and typed.

**[INFERENCE]** Points 3–5 are architecture recommendations derived from the surveyed systems (primarily Zed's production design and Extism's framework); the runtime/contract choices in 1–2 are directly evidenced by Zed's shipped implementation and the component-model docs.

---

## Sources

- [Wasmtime](https://wasmtime.dev) / [Wasmtime security docs](https://docs.wasmtime.dev/security.html) / [wasmtime-wasi docs.rs](https://docs.rs/wasmtime-wasi/latest/wasmtime_wasi/)
- [Wasmer](https://github.com/wasmerio/wasmer) / [docs.rs wasmer](https://docs.rs/crate/wasmer/latest) / [wasmer.io](https://wasmer.io) / [docs.wasmer.io](https://docs.wasmer.io/)
- [wasm3](https://github.com/wasm3/wasm3) / [wasm3 performance docs](https://github.com/wasm3/wasm3/blob/main/docs/Performance.md)
- [Component Model documentation](https://component-model.bytecodealliance.org/) — why-component-model, Rust tutorial, status/WASI 0.2
- [WASI 0.2 announcement (Bytecode Alliance)](https://bytecodealliance.org/articles/WASI-0.2)
- [Rust blog: WASIp2 tier-2 target](https://blog.rust-lang.org/2024/11/26/wasip2-tier-2.html)
- [wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) / [cargo-component](https://github.com/bytecodealliance/cargo-component) / [wasm-tools](https://github.com/bytecodealliance/wasm-tools)
- [Extism](https://github.com/extism/extism) / [Extism docs: overview, PDK, host functions, manifest](https://extism.org/docs/overview) / [rust-pdk](https://github.com/extism/rust-pdk) / [extism-convert](https://github.com/extism/extism/tree/main/convert) / [xtp-bindgen](https://github.com/dylibso/xtp-bindgen)
- [Zed: developing extensions](https://zed.dev/docs/extensions/developing-extensions) / [languages](https://zed.dev/docs/extensions/languages) / [zed_extension_api docs.rs](https://docs.rs/zed_extension_api/latest/zed_extension_api/) / [Zed source: extension_builder.rs](https://github.com/zed-industries/zed/blob/main/crates/extension/src/extension_builder.rs), [extension_host/Cargo.toml](https://github.com/zed-industries/zed/blob/main/crates/extension_host/Cargo.toml), [wasm_host.rs](https://github.com/zed-industries/zed/blob/main/crates/extension_host/src/wasm_host.rs), [wasm_host/wit](https://github.com/zed-industries/zed/tree/main/crates/extension_host/src/wasm_host/wit)
- [Shopify Functions blog](https://www.shopify.com/partners/blog/shopify-functions) / [Javy](https://github.com/Shopify/javy)
- [VS Code extension host](https://code.visualstudio.com/api/advanced-topics/extension-host)
- [Benchmark of WebAssembly runtimes 2021 Q1 (00f.net)](https://00f.net/2021/02/22/webassembly-runtimes-benchmarks/)
- [wasmcloud](https://wasmcloud.dev), [krustlet-wasm3](https://github.com/deislabs/krustlet-wasm3), [shareup](https://shareup.app/blog/introducing-shareup)
