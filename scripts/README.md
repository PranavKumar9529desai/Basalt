# Scripts

One interface, grouped implementations. The **interface** is the `package.json`
script names (`bun run lint`, `bun run build:wasm`, …) plus the paths this README
and the docs cite. The files below are the implementation behind it: rename or
regroup a file, keep the interface intact and nothing outside `scripts/` changes.

## Layout

| Folder | Owns | Entry points |
| --- | --- | --- |
| `build/` | Build and dev plumbing: wasm builds, native addon copy, dev window, local/plugin install | `build:wasm`, `build:addon`, `dev`, `install:local` |
| `checks/` | Contract gates and their ledgers: token graph, file budget, suppressions, comment norms, context-doc caps, accepted-ADR evidence, size review | `lint`, `check:size` |
| `bench/` | Performance and resource harnesses, process-memory sampling | `test:pbt`, ADR measurements |
| `parity/` | Engine-parity gates | graph/token parity ADRs |
| `pbt/` | Bombadil property/smoke-test specs and their trace output | `test:pbt`, `test:pbt:calibrate` |
| `platform/` | Shell/app operations and visual gates: cache clear, brand assets, plugin install, chrome metrics, theme matrix (see `agent/`) | `clear-cache`, `chrome:metrics` |
| `agent/` | The agent tool layer: one CDP client, tool runner, probes, scenario scripts incl. `agent/scenarios/theme-matrix.ts` | `agent:doctor`, `agent:list`, `agent:call`, `agent:run`, `agent:profile`, `theme:matrix`, `theme:matrix:check` |
| `compare/` | Obsidian crosswalk generators and drift checks | `compare:tokens` |
| `with-limits.sh` | Cross-cutting cgroup wrapper for heavy commands; stays at the root so every caller can reach it | `test`, `lint:rust`, builds |

`pbt/runs/` holds Bombadil traces (gitignored — regenerate, never commit).

## Adding a script

1. Put it in the folder whose **owned concern** matches what it does, not by
   language or by who invokes it.
2. If it resolves paths from its own location, remember it now sits one level
   deeper: `import.meta.dirname` needs `"../.."`, not `".."`.
3. Update the interface: add the command to `package.json` and cite the new path
   in `README.md` / relevant docs. Keep the old command name if you can.
4. `bun run lint` must pass — that includes the ledger checks in `checks/`.
