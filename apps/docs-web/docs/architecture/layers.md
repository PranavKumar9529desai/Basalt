---
sidebar_position: 1
---

# Architecture Overview

The current, authoritative system map — ownership, boot/vault lifecycle, data
flow, persistence tiers, Rust invariants, and reuse triage — lives at the
repository root in [`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md). Binding
rules are in [`CONVENTIONS.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/CONVENTIONS.md); decisions and
rationale are in [`docs/adr/`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/README.md).

The renderer layers import downward only:

```
routes/      TanStack Router — exactly one route ("/"), state-driven navigation
app-shell/   shell composition: AppShell, WorkspaceHost, AppRuntime, LeafPortalHost,
             view registrations, overlays/status chrome
shared/      cross-feature orchestration + the headless App hub (shared/app),
             shared/session, shared/actions, hooks, commands, services
features/    one domain directory per feature (vault, editor, search, graph, …);
             feature index.ts is its public surface; no cross-feature imports
packages/    shared packages: platform (transport/contracts), views (ViewRegistry/
             ViewServices/DocumentAuthority), editor, commands, keybindings, ui/theme,
             utils, graph, benchmarks
```

Rust domain crates under `crates/` are host-free engines; `crates/basalt-napi` is
the host binding/command router over them and runs inside the core
`utilityProcess`; the Electron main process owns window/lifecycle/host commands.
The renderer talks to the core over the direct port and to main over the host
bridge.

## Hard boundaries

- **features** may not import `shared/`, `app-shell/`, or `routes/`; features never
  import another feature except type-only imports from its `types.ts`.
- **packages** never import `apps/`; UI primitives (`packages/ui`) carry no host
  runtime, IPC, or business state.
- **shell composes registries, not hardcoded view components**: a surface is a
  `ViewDescriptor` registered in `app-shell/registrations.ts` into `app.views`.
- **workspace shell is imperative**: `features/workspace/{core,dnd,persistence}`
  builds DOM and owns layout geometry with no React; leaf views stay React
  through the single `LeafPortalHost` portal tree.
- **one owner per fact**: Rust owns vault/search/graph domain truth; the `App` hub
  owns renderer hub clients/registries; feature stores are presentation
  projections, never mirror stores; there is one event ingress (`app.events`).
- **do not add parallel owners**: no second runtime, transport/endpoint accessor,
  event bus, registry, mirror store, or persistence location without an ADR and
  the reuse/deletion-test check in `ARCHITECTURE.md` §10.

See the category pages here for orientation; [`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md)
wins if any summary disagrees.
