# Agent tool layer

> **Amended by [ADR-0149](0149-imperative-host-vault-runtime-app-api.md) and [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md):**
> dev/bench/agent window globals consolidate under `HostDevBridge`; the agent
> bridge imports `@ui-sdk/core/agent`; vendor-island agent coverage limits are
> documented, not claimed. Domain-tool and dev-gating contracts stand.

- Status: accepted

A dev-only, descriptor-based tool registry over CDP gives coding agents a reusable interface to the running app instead of one-off `Runtime.evaluate` DOM dumps (the shell's `innerHTML` is ~350 KB; the same state read from its owning store is ~315 bytes). WebMCP (`document.modelContext`) is absent in Electron/Chromium; only its descriptor contract is reusable.

1. **One descriptor contract, one source of truth.** A pure catalog (`shared/agent/catalog.ts`) declares name, description, JSON Schema, annotations, `runtime` and `mutating`. Registry, CLI and docs check all read it; `check:agent-docs` fails when the README table and catalog disagree on name, runtime or mutating, in both directions.
2. **Tools address domain objects, never the DOM.** Vault-relative paths and command ids. Every tool delegates to an existing store action, command or IPC endpoint; tools hold no business logic, so a tool cannot disagree with the app it inspects.
3. **Dev-gated by dynamic import.** The registry installs from `if (import.meta.env.DEV || __VITE_BENCH__) void import("./shared/agent")`; a static import would ship the modules, and the gate alone only skips the call. `build:renderer` runs `check-docs --bundle`, grepping built chunks for the catalog sentinel and handle name.
4. **One protocol client.** `scripts/agent/cdp.ts` owns target selection, send timeouts (timer and pending entry both cleared), `exceptionDetails` surfaced as errors, and page-state ownership (whoever sets emulation resets it in its own `finally`).
5. **Output is structurally clamped and honest.** Lists return `{items, total, truncated}` with a hard row ceiling callers cannot raise; failures return `{ok:false, error}` and never look like empty results. `read_note` returns the app's cached copy with `dirty` and `sha256`, not a claim about disk.
6. **Mutating tools are gated by a boot opt-out.** Available under the dev/bench gate, off when booted with `VITE_AGENT_MUTATE=0`. This is an accident guard, not a security boundary (a same-UID process already owns the app via `window.basalt.invoke`). No generic `run_command`; a mutating tool delegates to one store action (`lens_arm` → `lens.attach`/`lens.detach`).

`agent:doctor` is the environment verdict (port, target, registry, build mode, tool count, mutate state), polling through the post-launch window. New tools cost one catalog row, one delegating implementation, one README row.

**Amendment (UI SDK bridge, ADR-0136):** the mounted-control bridge tools (`ui_snapshot`, `ui_query`, `ui_act`) enter through this same contract — one catalog row each, installed only behind the dev/bench dynamic-import gate, and mutating actions (`ui_act`) behind the same `VITE_AGENT_MUTATE=0` opt-out plus an explicit per-call confirm. The domain-object rule is preserved in UI terms: refs are component identities (accessible name + role from the component tree), every action delegates to the named component's own interface, and there is no generic eval or DOM-click fallback.

**Deferred by design:** `run_command` (needs an allow-list; `dev:*` denied), editor-aware `set_note_text` (self-write marker + 2 s autosave silently loses writes), `marker` (prod CSP blocks a renderer sink), fixture tools (unattended `delete_paths`), and the MCP stdio door. **Rejected:** WebMCP API (absent); generic `eval` tool (erases every guarantee; whitelisted `state_get/set` replaces it); renderer-side auth token (theatre); in-page `screenshot`/`perf_metrics` (Chromium owns them; a second measurement would contradict the real one).
