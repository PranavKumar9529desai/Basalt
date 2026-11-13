# ADR-092: Agent Tool Layer — Dev-Only Tool Registry over CDP

- **Status:** **Partially implemented** — read-only tools (slice 2) and one scoped mutating tool (`lens_arm`) shipped; settle/flush, MCP door and main-process freeze detection remain open.
- **Related:** [ADR-091](091-desktop-runtime-migration-electron-napi.md) (Electron runtime that provides CDP), [ADR-089](089-hierarchical-scopes-and-dual-phase-commands.md) (command registry these tools address by id)
- **Conformance:** §6; checks in `scripts/agent/`

---

## 1. Context and Problem Statement

AI coding agents debugging Basalt had no reusable interface to the running app. Each session
hand-wrote Chromium DevTools Protocol scripts: connect to `127.0.0.1:9222`, find a page target,
`Runtime.evaluate` a JS blob, parse DOM text back. Five such clients accumulated in `scripts/`
(`chrome-metrics`, `theme-matrix`, three bench harnesses), each with its own target finder and
pending map. Measured cost of the DOM-dump approach: `document.body.innerHTML` is 350,778 bytes
for the shell, and `search_content` returns 316,433 bytes for a one-letter query — while the same
app state, read from the stores the UI renders from, is 315 bytes.

WebMCP (`document.modelContext`) is the standard shape for this, but it does not exist in the
runtime: verified absent in Electron 45.2.1 / Chromium 156 (origin trials have no Electron
enrollment). Only its *descriptor* contract is reusable.

## 2. Decision

1. **One descriptor contract, one source of truth.** A pure catalog (`shared/agent/catalog.ts`)
   declares name, description, JSON Schema, annotations, `runtime` and `mutating`. The registry,
   the CLI and the docs check all read it; `check:agent-docs` fails when the README table and the
   catalog disagree on name, runtime or mutating — in both directions.
2. **Tools address domain objects, never the DOM.** Vault-relative paths and command ids. Every
   tool delegates to an existing store action, command or IPC endpoint; tools hold no business
   logic, so a tool cannot disagree with the app it inspects.
3. **Dev-gated by dynamic import.** The registry installs from
   `if (import.meta.env.DEV || __VITE_BENCH__) void import("./shared/agent")`. A static import
   would keep the tool modules reachable and ship them; the gate alone only skips the call.
   `build:renderer` runs `check-docs --bundle`, which greps the built chunks for the catalog
   sentinel and the handle name.
4. **One protocol client.** `scripts/agent/cdp.ts` owns target selection, send timeouts (timer and
   pending entry both cleared), `exceptionDetails` surfaced as errors, and page-state ownership:
   whatever sets emulation state resets it in its own `finally`.
5. **Output is structurally clamped and honest.** Lists return `{items, total, truncated}` with a
   hard row ceiling a caller cannot raise; failures return `{ok:false, error}` and never look like
   empty results. `read_note` returns the app's cached copy with `dirty` and `sha256`, not a claim
   about disk.
6. **Mutating tools are gated by a boot opt-out.** They are available in the dev/bench gate and
   off when the app boots with `VITE_AGENT_MUTATE=0`. This is an accident guard, explicitly not a
   security boundary: a same-UID process already owns the app via `window.basalt.invoke`. The
   scope stays narrow: no generic `run_command`; a mutating tool delegates to one store action
   (`lens_arm` → `lens.attach` / `lens.detach`), so it cannot run a benchmark that rewrites the
   open note.

## 3. Consequences

- Agents answer state questions with one call of a few hundred bytes instead of hand-written CDP.
- `agent:doctor` is the environment verdict (port, target, registry, build mode, tool count,
  mutate state); it polls through the post-launch window instead of blaming the build.
- The layer is unreachable from a packaged build, and the build fails if that stops being true.
- New tools cost one catalog row, one delegating implementation and one README row.
- Deferred by design: `run_command` (needs an allow-list; `dev:*` must stay denied), editor-aware
  `set_note_text` (self-write marker + 2 s autosave silently loses writes), `marker`
  (prod CSP blocks a renderer-side sink), fixture tools (would expose unattended `delete_paths`),
  and the MCP stdio door.

## 4. Rejected alternatives

- **WebMCP API** — absent in Electron; adapter is one file away when it ships.
- **A generic `eval` tool** — erases every guarantee above; a whitelisted `state_get/set` replaces
  it.
- **Renderer-side auth token** — theatre: the attacker who controls the CLI controls the token, and
  can bypass the renderer entirely.
- **In-page `screenshot`/`perf_metrics`** — Chromium owns those; a second in-page measurement would
  contradict the real one.
