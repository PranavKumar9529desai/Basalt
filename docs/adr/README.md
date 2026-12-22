# ADR Index — One-Line Decisions

Read this before opening any ADR. Categories below; each has its own index.

| Category | Index |
|---|---|
| Vault Runtime | [vault-runtime/index.md](vault-runtime/index.md) |
| Cache Storage | [cache-storage/index.md](cache-storage/index.md) |
| Editor | [editor/index.md](editor/index.md) |
| Foundations | [foundations/index.md](foundations/index.md) |
| Native Features | [native-features/index.md](native-features/index.md) |
| Performance | [performance/index.md](performance/index.md) |
| Plugins | [plugins/index.md](plugins/index.md) |
| Search | [search/index.md](search/index.md) |
| Spatial Views | [spatial-views/index.md](spatial-views/index.md) |
| Tags | [tags/index.md](tags/index.md) |
| Ui Layout | [ui-layout/index.md](ui-layout/index.md) |

## Status and cost evidence

An ADR whose acceptance rests on measured cost claims declares them with
`- Cost claims: yes`. It stays `- Status: proposed` while the evidence is
pending. Before it may become `accepted`, add
`- Verification archive: docs/benchmarks/<folder>/` naming the committed
archive folder from the repeated suite run that supports the claims. An
`accepted` ADR with cost claims and no such line — or one naming a folder that
is absent — fails `check-adr-evidence.mjs` in `bun run lint`; a `proposed` ADR
with cost claims passes. No archived number is edited and no benchmark gate is
weakened to satisfy this rule.

## Current implementation

[`ARCHITECTURE.md`](../../ARCHITECTURE.md) is the current system/ownership map;
ADRs record decisions and rationale. Status is not implementation status:
`proposed` ADRs with cost claims may already be landed in code, and ADR bodies
can retain superseded details or paths. When an ADR body disagrees with code or
`ARCHITECTURE.md`, follow the amendment/supersession banners and the current
map, report the conflict, and update the ADR in the same change rather than
implementing a third model. The same applies to old crate/route/command names.
