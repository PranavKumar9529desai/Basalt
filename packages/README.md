# Basalt Packages

Shared TypeScript libraries for the Basalt workspace app. This is the
primitives layer — no host IPC, no business state.

## Package Overview

| Package                                   | Responsibility                                                                                         | Host runtime? |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------ |
| [`@workspace/app-api`](./app-api)         | Pure contracts + domain classes: `BasaltHost`, `VaultRuntime`/`AppHub`, `BasaltView`, `DocumentAuthority`, events | Never  |
| [`@workspace/ui`](./ui)                   | React-free DOM primitives, vanilla-primitive mounts, prompt/picker surfaces. Props in, DOM out.         | Never  |
| [`@workspace/editor`](./editor)           | CodeMirror 6 markdown surface — live preview, reading mode, block widgets (one Lezer grammar, ADR-026) | Never  |
| [`@workspace/commands`](./commands)       | CommandService — global command registry (commands.json metadata + runtime callbacks)                  | Never  |
| [`@workspace/keybindings`](./keybindings) | KeybindingService — hotkey rules, when-clause evaluation, dispatch to command or action                | Never  |
| [`@workspace/platform`](./platform)       | Direct v5 transport, generated endpoint tables, host/boot bindings                                     | Never  |
| [`@workspace/icons`](./icons)             | Semantic glyph registry, name resolution, and DOM SVG creation                                         | Never  |
| [`@workspace/utils`](./utils)             | Pure shared utilities: paths, signals, disposables, asset formats                                      | Never  |
| [`@workspace/theme`](./theme)             | SAT token pipeline — tokens/ → `--sat-*` CSS vars + theme registry (`./manifest` only)                 | Never  |
| [`@workspace/graph`](./graph)             | WebGL2 graph renderer — flat typed-array scene buffers, no React/host runtime                          | Never  |
| [`@workspace/benchmarks`](./benchmarks)   | Frontend benchmark framework — SurfaceSpec contract + restoration kernel (ADR-045)                     | Never  |

## Dependency Map

Runtime `dependencies` only (per `package.json`); arrows flow downward:

```
@workspace/theme     (leaf — token pipeline, no workspace deps)
  ^
  |--- @workspace/ui (React-free DOM primitives, vanilla-primitive mounts)
        ^
        |--- @workspace/editor (markdown editing surface)

@workspace/commands  (leaf — command registry, no workspace deps)
  ^
  |--- @workspace/keybindings (hotkey resolution)

@workspace/app-api   (pure contracts + domain classes; depends on utils/pure platform only)
@workspace/graph      (leaf — WebGL2 renderer, zero deps)
@workspace/benchmarks (leaf — bench kernel, zero deps)
```

## Architecture

All packages follow the [architecture rules](../CONVENTIONS.md):

```
packages/         ← Primitives layer (no host runtime, no business state)
apps/desktop/src/renderer/
├── features/     ← Business logic, state, IPC
├── shared/       ← Cross-feature orchestration
└── app-shell/    ← Layout composition (thin glue)
```

### Package Conventions

- Each package has a single responsibility
- Each package keeps a minimal public API, pinned by API tests where
  practical — `editor`'s barrel is pinned by `tests/api/public-api.test.ts`.
  Alternate structures are allowed: `theme` exports only the generated
  `./manifest` subpath and has no `src/index.ts`
- High-value exports use deep import paths for tree-shaking:
  `@workspace/ui/components/ui/vanilla-primitive`,
  `@workspace/ui/components/icons`
- Dependencies are explicitly listed in `package.json`; arrows flow downward
  only (see Dependency Map)

### When to Create a New Package

Create a package when:

1. The code passes the primitives litmus test (no host runtime, no business state)
2. It will be used by multiple features or other packages
3. It has a clear single responsibility

Do NOT create a package for:

- Something that only one feature uses (keep it in `apps/desktop/src/renderer/features/`)
- Something that manages business state (that belongs in features)

## Naming

- Package names: `@workspace/<name>` (e.g., `@workspace/editor`)
- Directory names: lowercase, single word (`app-api`, `ui`, `editor`,
  `commands`, `keybindings`, `platform`, `icons`, `utils`, `theme`, `graph`,
  `benchmarks`)
- Command IDs: `feature:action-name` (e.g., `editor:bold`, `tabs:close-active`)
