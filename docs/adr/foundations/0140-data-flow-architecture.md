# ADR-0140: Data-Flow Architecture — Freshness Model and Core Seam Redesign

> **Amended by [ADR-0149](0149-imperative-host-vault-runtime-app-api.md) and [ADR-0153](../vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md):**
> `app.events` is the host-shared event bus; all Rust-origin events arrive as
> framed v5 events on the direct port with `(coreInstanceId, vaultEpoch)` and
> feed one ingress; pure `EventBus`/domain contracts live in `@workspace/app-api`.

> **Amended by [ADR-0147](../ui-layout/0147-react-free-workspace-hub-invalidation.md):**
> workspace lifecycle invalidation (active leaf/note, leaves, tabs, layout)
> joins the App hub's typed event bus; consumers pull the Workspace tree and
> leaf handles, and workspace hot paths emit no events per pointer frame.
>
> **Current implementation corrections:** graph layout is the native core graph
> session (ADR-0148) — the old GPU/WASM engine choice and `graph_sim.wasm` paths
> are gone; the authoritative current ownership/lifecycle map is
> [`ARCHITECTURE.md`](../../../ARCHITECTURE.md). Where decision text below names
> removed crates/files or old timelines, follow the map.

- **Status:** Accepted (2026-12-15) — all grilling rounds concluded (decisions 1–57) [derived: rounds 1–9 session record]
- **Deciders:** Basalt Core
- **Context:** Eight-slice top-down review of HEAD `b89a846b8` (Rust→JS boundary, Rust data production, WASM path, app hub, workspace core, editor edge, browsing/search, data-heavy views). Findings clustered into: correctness/data-loss bugs, a systemic freshness disease (over-invalidation in most layers, under-invalidation in a few), an 8-representation IPC query path, and duplicated implementations that have drifted apart.
- **Principles:** architectural decisions follow `codebase-design` — deep modules (small interface, much hidden implementation), seams placed where behaviour actually varies, the deletion test for every module, no legacy architecture retained for compatibility, no bandages over structural problems.

---

## Decisions (rounds 1–2, concluded 2026-12-15)

1. **Fix order.** Correctness and data-loss bugs first (quit-flush, tantivy flush-on-query, watcher double-projection, Bases fingerprint), then the freshness architecture, then performance. Several perf findings shrink or vanish once freshness is gated correctly.
2. **One freshness model.** Pull-on-visible + relevance gating (the existing `useVisiblePathQuery` pattern, backed by Rust's granular `structure_revision`/`link_revision` split) becomes *the* model for all vault-driven views. The coarse global counter and all-origins subscriptions are removed, not layered over.
3. **Full boundary redesign (no legacy).** The renderer↔Rust seam is rebuilt as one deep transport module (below) rather than patched. The current main-process pass-through hop and `serde_json::Value` round-trips are deleted.
4. **Bases: one index space.** Table/Cards/List/Kanban unify on the sparse index space (`totalCount` + `rowAt`); the dense-array path for layout bodies is retired (root of the 120-row cap and layout-switch row shifting).
5. **Mounting policy.** All-mounted leaves stay (instant tab switches); *refresh work* for inactive leaves is gated/deferred to activation. True deferral (DeferredView) is not restored.
6. **Dead hub surface deleted.** Uncalled hub APIs (`CommandService`, unseeded `VaultClient` path Sets, unused `MetadataClient` accessors) are removed; needed tree/metadata pulls route through hub clients, single-flighted. No parallel singleton systems.
7. **Classification at ingress.** `eventIngress` classifies each batch once (payload already carries `needsTreeRefresh/needsLinkRefresh` + `origin`) and emits typed sub-events (`vault:links-changed`, `vault:structure-changed`, `vault:external-changed`). The global `vaultRevision` counter is deleted; consumers subscribe to exactly the event they need.
8. **Editor gating.** Editors subscribe to `vault:external-changed` only; relevance checks run before any global invalidation (drawing cache, block widgets, preview rebuild).
9. **Transport module shape.** Small interface: `send(command, args, {timeout, signal}) → Result<T, CodedError>` (methods, error modes, deadline and perf characteristics are part of the interface). Two real adapters behind the seam: direct renderer↔core MessagePort with binary framing generalized from the bulk protocol (all Rust commands), and the main-process host adapter (plugin host commands). Main retains only window/lifecycle duties.
10. **Coded errors as contract.** Error codes defined once in the Rust contract (`basalt-types`), generated to TS, carried in the envelope — including the dedicated `superseded` code (decision 40), disjoint from the transport-local `stale_generation` frame fence. The `"CONFLICT: "` string-prefix contract and per-hop stringification are deleted.
11. **Deadlines.** Per-request timeout enforced in transport (default 30s, overridable); core always replies (error frame, never silent drop); pending requests reject on shutdown/respawn.
12. **Living ADR.** This document records decisions cluster by cluster as grilling rounds settle them.
13. **Tantivy flush owned by `SearchState`.** Pending state becomes interior (atomic flag); the query path commits-if-pending under a brief write upgrade, then searches as today. The invariant "a query never reads uncommitted docs" is a property of the module's interface, not a caller obligation. The unimplemented "queries flush earlier anyway" comment is deleted with the bug.
14. **Typed search-update seam.** One entry point taking `Prepared { body, kind, tags } | Raw(content)`; watcher passes `Prepared`, app saves pass `Raw`. Mixing the contracts becomes a compile error.
15. **Per-note revision in `Vault`.** `add_note_metadata` bumps a per-note revision; Bases fingerprints on it and syncs delta-only. Count-hashing and the rebuild-all-rows-on-links-changed branch are deleted.
16. **Staleness compare.** Stored `(mtime_ns, size)`, compared with `!=` (not second-granularity `>`).
17. **Membership-derived cleanup.** Stale sets computed from `metadata` keys, not arena strings; `remove_note` is a no-op (no bump/emit/scan) for absent notes; asset reverse-references indexed by note.
18. **Watcher errors resync.** Notify errors forward to the worker and trigger the existing mtime-reconcile path instead of silent desync.
19. **Quit semantics.** Failed document saves block quit/vault-switch: window stays open, failure surfaces, a timeout counts as failure. Still-dirty verdicts from the save registry are honoured by both callers.
20. **Bases editing integrity.** Refresh swaps results atomically on response (window never cleared synchronously); editing/focus/anchor state keys by rowKey, not virtual index.
21. **Sparse completeness.** `ensureRange` loops until the visible range is covered, retries failed pages on subsequent range changes, and keeps row keys stable across placeholder→row (no subtree remount).
22. **Frontier operations.** Keyboard navigation into unloaded ranges loads the page and lands; clipboard ops (copy/paste/clear) prefetch their full target range and report partial ranges instead of silently dropping rows.
23. **Drag module deepening.** rAF-coalesced pointermove; rects cached at drag-start (invalidated on scroll/resize); typed toggle elements (per-move DOM queries deleted); containment before per-pane rect reads; no overlay writes when target unchanged; the fake-target stays a clone of the target pane (once per pane entry, no forced reflow, no geometry transition) so the pane's real content remains visible beside the drop zone — a content-free skeleton was tried and rejected as a UX regression; transitions limited to transform/opacity. Interface unchanged.
24. **Persistence invariants at owning seams.** Validation rejects duplicate ids and dangling/inconsistent `active`; leaf history capped, only a window persisted; failed writes retry with bounded backoff; dimension normalization inside `hydrateWorkspaceSnapshot` (app-shell compensation deleted); active-leaf repair routes through the shared activate helper; split surgery enforces vertical direction inside sidedocks.
25. **Build-once hydration.** Children assembled directly, DOM synced once per pane (per-insert sync deleted); one bind walk collects leaves/active/subscriptions.
26. **No whole-document materialization on hot paths.** Bounded head-slice probes instead of `doc.toString()`; save compares by immutable state identity; selection invalidation indexed by line; word counts incremental from the `ChangeSet` (whole-document worker round-trip deleted); cold open awaits frontmatter WASM only when a fence is present.
27. **Frontmatter panel identity.** Stable widget key + `update()` patching (table-widget pattern) — commits patch values in place, preserving focus and draft inputs.
28. **Dirty reconciles with undo.** Saved-baseline fingerprint (length + hash of sent text); reproducing it clears dirty.
29. **Inactive-leaf gating.** Per-leaf dirty flag: invalidation/refetch/reads for inactive leaves deferred and coalesced to activation (mechanism for decision 5).
30. **Graph engine by measurement.** GPU-first with WASM fallback; the arbitrary 10k-node cutoff replaced by a measured budget; WASM `step()` phase-split into budgeted, time-compensated ticks. Step-ms budget assertions join the verify harness.
31. **Graph runtime gating.** Leaf visibility gates sim pump, worker ticks, repaint; WebGL context-loss recovery wired (rebuild on `needsResourceRebuild()`).
32. **WASM artifact integrity.** Rebuild + hash-compare gate in lint/CI on Rust-path changes, pinned toolchain; seam tests registered in root vitest projects.
33. **ABI hardening.** Error codes instead of asserts at WASM entry points; worker recreation after trap; retryable frontmatter init (no permanent latch); finite guards + periodic reset; Barnes-Hut stack 256 with debug drop counter.
34. **Opt-level by measurement.** `-Oz` vs O3+strip A/B per crate at 25k step-ms; choice recorded per crate from data, not default.
35. **One debounced-query module.** Single hub-layer debounced query channel serves modal/dock/switcher/folder/filter surfaces; divergent per-surface wirings deleted.
36. **Shared shells.** One parameterized folder-body shell and one parameterized link-panel hook replace the duplicated Cards/List and backlinks/outgoing implementations.
37. **Mutations trust the event stream.** Copy-pasted explicit refresh pairs after mutations deleted; typed vault events (decision 7) are the sole invalidation path.
38. **Single task-marker authority.** One canonical recognizer (parser's `is_valid_task_marker`, extended) for parser, task crate, and search extraction; duplicate signifier parsers deleted.
39. **`basalt-matcher` deleted.** No Rust consumer at HEAD; highlighting unifies on the Tantivy snippet implementation. (Revisit only if implementation-time verification finds a live consumer.)
40. **Per-channel search tickets.** Content-search endpoint takes a channel id; superseded returns the droppable `superseded` code in the error envelope (decision 10), never an empty result.
41. **Typed results + metadata bundle.** Transport results bind to generated contract types (caller `<T>` overrides removed); outline/headings/frontmatter/backlinks served by one rev-keyed metadata-bundle command instead of per-accessor whole-note reads.
42. **Plugin per-plugin diffing.** Reconcile keys off the client's revision counter (whole-graph stringify deleted), diffs per plugin, reuses the existing dock leaf by viewId, opens only newly-appeared docks.
43. **Single indexing snapshot.** Hub owns indexing progress+settled state (selector-consumed); triplicated copies deleted; viewServices subscriptions registered on a `DisposableStore`.
44. **Document-leaf change contract.** Canvas/Kanban/Drawing kernel subscribes per-path: reload when clean, conflict-surface when dirty, revision check before overwrite saves (the editor's CAS contract, generalized).
45. **Stable bookmark identity.** Group ids persist across save/load; repulls dedupe by content equality; rows subscribe to their own collapsed flag.
46. **Settings single owner.** `SettingsClient` owns values and per-key signals; no Zustand projection remains. Mirror store, bidirectional silent `replaceAll`, and triple-seeding deleted.
47. **Lifecycle without timing luck.** Boot stage state pulled by query at `createApp` (no replay buffer); app runtime created in a layout effect before attach, not during render.
48. **Tree index coherence.** Sorting client-side on the held projection (sort-only refetch deleted); node replacement rebuilds `VaultTreeIndex` in the same setter.
49. **Folder virtual correctness.** Cursor/selection math in virtual indices against `totalCount` with targeted `ensureRange`; manual-order persistence sourced from the full tree listing, never the loaded subset.
50. **Graph freshness short-circuit.** Snapshot hash/byte compare before commit — unchanged skips adjacency rebuild, reseed, and re-cool; `layoutKey` cached by (subset identity, signature).
51. **Bases efficiency.** Rust filters on borrowed/projected ids and decodes survivors only (DQL pushdown path); tasks source per-note delta; JS memoizes rows/cells with stable callbacks, incremental dense maintenance, rowKey Map for editors.
52. **Search-path efficiency.** Scoped search iterative deepening over `&str` ranges (no full materialization or per-doc joins), budgeted regex expansion; switcher hoists query chars and retains `(score, idx)` to top-limit; suggest scores before indices.
53. **Incremental asset edges.** Resolved note→asset edges maintained at registration; full-vault replay deleted; batch preparation streamed/chunked with bounded residency.
54. **Folder endpoint cache + sparse eviction.** Server-side evaluated-list cache per (folder, search, revision); renderer window evicts around viewport, rows derived by index from the sparse map, FLIP skipped on append, cards/bodies memoized.
55. **noteIO flight ordering.** Generation-stamped single-flight entries; invalidate after writes resolve and before reconcile reads.
56. **Canvas routing memo.** Obstacles via context (stable unless rects change); bezier memoized per edge on (endpoints, obstacle version); drags reroute incident edges only.
57. **Stragglers.** Sash-drag transition suspension; index-driven tree metadata patches; bounded graph hover-excerpt cache; standalone Kanban memoization + rAF-coalesced pointermove; Tags count-only untagged endpoint + dirty/reset-only record reloads (snapshot cleared on reset); search/calendar/backlink-mention freshness via typed batches (decision 7).

## Consequences

- Seams move: freshness classification concentrates in ingress (locality); transport complexity (framing, deadlines, error mapping) concentrates in one module (depth) instead of spreading across send/bridge/corePort.
- Every consumer migration is delete-then-subscribe-narrowly: `vaultRevision` subscribers (Graph, Bases, Folder), all-origins editor adapters, and `vault:changed` raw listeners in views are removed as their replacements land — no dual-running legacy paths.

## Open (deferrals, not decisions)

The rounds 1–9 frontier is empty [derived: rounds 1–9 session record]; what remains open is recorded deferrals, not undecided architecture. Implementation sequencing follows decision 1 (correctness → freshness/boundary → performance/consolidation).

- **Document-leaf expected-revision CAS — landed (#484 supplementary findings).** Canvas/Kanban/Drawing saves now carry the loaded disk revision into the Rust write path (`save_canvas`/`save_kanban`/`save_drawing` plus coded twins), which compares it under the per-path write lock and returns the coded `conflict` on mismatch; the JS probe-read check is deleted. A null (uncaptured) baseline is sent as explicit expected-absent, failing closed when the file appeared or was deleted remotely. Calendar and bases joined in the #510 Rust-wire wave: `read_calendar_with_rev`/`save_calendar` and `open_base_with_rev`/`save_base` carry the same three-state expectation under lock (coded twins for the saves), `patch_base`/`patch_base_and_query` check the caller's revision against the bytes read under the same lock before the asset-only write (omitted expectation stays legacy blind), and the calendar leaf autosaves through the shared document kernel's CAS + conflict surfacing.
- **Graph 140 ms reference figure [derived].** `engineChoice.ts` extrapolates GPU step cost from a single-machine ~140 ms @25k iGPU timing (#496, no paired scorecard; `engineChoice.ts:6-14`). The runtime probe replaces the estimate near the budget; a paired re-measure scorecard is deferred.
- **Graph cold-build decode-all.** The binary snapshot transport landed, but a cold build still decodes the whole snapshot and rebuilds adjacency in one commit (`loader.ts` `commitSnapshot`); staged/incremental decode is deferred. Unchanged snapshots already short-circuit (decision 50).

## #508 legacy sync-handler audit (verified in-tree)

- No `transport.ts` remains (`find . -name 'transport*'` excluding `node_modules`/`target`/`.git`: empty).
- `apps/desktop/src/main/rpc/index.ts` serves `basalt:rpc` for host commands only — a non-host command throws ("domain commands use the core port"). Rust domain commands travel the direct renderer↔core port (`invoke`/`invoke_coded` in `crates/basalt-napi/src/lib.rs`); main-internal core calls use the `coreHost` supervisor channel, not the rpc hop.
- The heavy sync-handler surface is pinned by construction: `HEAVY_ENDPOINTS` in `crates/basalt-napi/src/ipc/manifest.rs` plus the `heavy_audit_matches_registration_exactly` test — every heavy endpoint registers on the blocking pool, so the set of heavy bodies on sync handlers is empty.
