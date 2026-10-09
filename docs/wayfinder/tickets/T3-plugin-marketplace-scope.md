---
status: closed
assignee:
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T3 — Plugin marketplace scope

## Question

What does v1 plugin distribution look like?

- (a) **Obsidian model** — GitHub releases + a registry JSON; in-app "Community plugins" browse + one-click install; automated safety scanning; user-initiated updates. Proven; rides on existing infra.
- (b) **Minimal** — zip install from local disk / drag-drop; no registry; no discovery. Smallest launch surface.
- (c) **Both** — local install first, registry later.

Sub-questions: who reviews (automated scan only vs a human gate), what safety signals show in-app, updates auto-checked or user-initiated, does the manifest carry `fundingUrl`-style metadata.

**Resolve:** v1 distribution channel, review/trust model, update policy.

## Resolution

**Resolved 2026-09-16 (grilling session, all recommendations accepted).**

- **Distribution: (c) both, sequenced** — local ZIP/manifest install into `.basalt/plugins/` ships v1 (boot path already scans the folder, near-zero cost); registry (Obsidian-style GitHub-releases index + in-app browse) designed from day one — index format documented, `versions.json`-style minimum-version mapping — but not shipped until real plugins exist. No hosted marketplace (ops cost for solo project).
- **Trust model: automated scan only** — machine checks: valid WIT world, capability manifest present + within sane allowlist, component compiles/instantiates under wasmtime, no WASI filesystem/network caps beyond declared set, size sanity. No human gate in v1. WASM mechanical sandbox + capability manifest make unvetted plugins unable to touch FS/network without host grant — review is mostly checking manifest matches imports, so a human gate adds little. Registry phase may add human review if the ecosystem demands.
- **Safety signals in-app** — install screen shows requested capabilities ("read vault · write vault · internet access") + trust badge (sandboxed / no network vs network). Internet = single highest-risk capability, surfaced explicitly. This is the "safety scorecard" the map parked on T3.
- **Updates: background check + manual apply** — quiet periodic check (one GitHub API call per plugin), badge when updates available; apply always user-initiated (ADR-046). Sequence: nothing in v1 → background check when registry ships.
- **Manifest metadata** — `id`, `name`, `version`, `author`, `description`, `homepage`, optional `fundingUrl`, `min-basalt-version`, `caps`. `min-basalt-version` seeds version-compatibility machinery. No themes/icon packs in v1.

## Context pointer

- 2026-09-16: T3 closed — local ZIP install v1 + registry format designed-but-not-shipped (no hosted marketplace), automated sandbox scan only (no human gate), capability summary + network badge in-app, background check + manual apply for updates, manifest metadata incl. `min-basalt-version` and `caps`.
