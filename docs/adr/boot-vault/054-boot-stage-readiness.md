# ADR-054: Boot-Stage Readiness — One Generation-Stamped State Machine

- **Status:** Accepted 2026-10-09 — **implemented** 2026-10-10. The five
  readiness devices are deleted; §6 records the landed shape.
- **Date:** 2026-10-09
- **Extends:** ADR-038 (Two-Tier Boot), ADR-052 (Vault Indexing & ACID Cache)
- **Layer:** `crates/basalt-napi/src/core/app_state.rs`, `commands/boot.rs`,
  `commands/vault/mod.rs`, `core/watcher.rs`, `lib.rs` (Rust);
  `apps/desktop/src/renderer/features/vault/hooks/useVaultTree.ts`,
  `apps/desktop/src/renderer/routes/index.tsx` (frontend)

---

## 1. Context

Boot compute is no longer the problem — on the pre-Electron branch the warm pipeline
measured `rust:boot_total` 16.9 ms (2026-10-09, 25,024 notes). What remains on
the boot lane is the *readiness handshake*: how the webview learns the vault
and its flat tree are available. That handshake grew one device at a time,
each the smallest fix for a specific hole, and today it is five mechanisms
answering one question — "is the data ready?":

| Device | What it patched | What it costs |
| --- | --- | --- |
| `PREBOOT` mutex slot (`commands/boot.rs`) | a `boot` invoke arriving mid-compute should not compute twice (ADR-038) | a single-slot cache whose staleness across vault switches is a correctness surface (`set_vault` clears it; a racing preboot needed `506a169f`'s generation guard) |
| one-shot `cached_tree` bytes (`AppState`) | first `get_vault_tree` after boot should not re-derive 25k rows | consumed destructively, never republished — so it is a handoff, not a cache |
| `vault://cache-ready` event | announce the loader published the tree | the host does not replay missed events; the loader publishes ~130 ms into boot, before the listener exists |
| `tree_published` flag on `BootResult` (`cd70f26f`) | the missed-event hole on the warm path | a second, special-cased channel — the flag only exists because the event is unreliable |
| 2 s fallback timer (`useVaultTree.ts`) | cold vault / post-consume refresh | timescale-coupled: a slow loader shows an empty sidebar for a fixed 2 s regardless |

The class, not the list, is the problem: every fix added a device because the
previous device could miss. A generation-stamped readiness state in
`AppState` removes the class — commands read state, so "missed" is not a
reachable condition, and the timer stops being load-bearing.

## 2. Decision

Boot readiness becomes **one enum in `AppState`**, transitioned only by the
lane that owns the boot, and read by every command:

```rust
pub enum BootStage {
    /// A pipeline is running for this generation.
    Booting { generation: u64 },
    /// BootResult is served and the tree bytes for this generation are
    /// published (or the tree for this generation is current).
    Ready { generation: u64, boot: Arc<BootResult> },
    /// No vault, or the last pipeline was superseded/failed. Never carries
    /// another generation's data.
    Empty,
}
```

Invariants (each is testable at the command boundary):

1. **Every transition is generation-stamped.** The generation is the existing
   `indexing_generation`, bumped by `set_vault` / `reindex_vault` (see
   `506a169f`). A command that reads a `Ready` for an older generation than
   current treats it as `Empty` — stale-vault serving becomes structurally
   impossible, not guarded.
2. **Commands read; only the owning lane writes.** `boot` returns the
   `BootResult` carried by `Ready` (waiting, bounded, while `Booting`);
   `get_vault_tree` serves the bytes published for the current generation.
   No command computes or caches its own view — the invoke path and the
   preboot lane converge on the same state.
3. **One event, one payload.** `vault::stage { generation, stage }` carries
   the stage and generation; the UI hydrates on `Ready` and ignores any event
   whose generation is behind its own last-seen. This replaces
   `vault://cache-ready`, `vault://indexing-complete`-as-hydrate-trigger, and
   the `tree_published` flag. (`vault://indexing-progress` / `-complete` stay —
   they are indexing progress, not readiness.)
4. **No time-based fallbacks.** The 2 s `useVaultTree` timer is deleted. A
   cold vault's `boot` returns `Booting`-era state with `indexing: true`; the
   sidebar appears when the stage lands, not on a timer.
5. **The tree bytes stay a cache, not a handoff.** `cached_tree` becomes
   generation-keyed and is republished when the vault changes (the watcher
   lane already refreshes on tree-changing batches after `732ffa5f`), so
   post-hydrate refreshes serve bytes instead of re-deriving rows — the
   one-shot part is what goes away, not the bytes.

`tree_published` and the `PREBOOT` slot are deleted with this change; ADR-038's
"the preboot thread holds the `PREBOOT` mutex for the whole computation" is
superseded by invariant 2 (the lane writes `BootStage`; the mutex goes with
the slot).

## 3. The handshake, as landed

```mermaid
sequenceDiagram
    participant N as Rust main (setup)
    participant W as webview (React)
    participant S as AppState BootStage
    participant L as boot lanes
    N->>S: BootStage::Booting{gen=0} (claim before the lane spawns)
    N->>L: preboot: cache probe → pipeline (generation-checked)
    L->>S: BootStage::Ready{gen, Arc<BootResult>} + tree bytes (keyed by gen)
    S-->>W: vault::stage{gen, ready}
    W->>S: boot → returns the Ready BootResult (bounded wait on Booting)
    W->>S: get_vault_tree → bytes for current gen (cache, republished)
    Note over W,S: vault switch: gen bumps → lanes rebuild → Ready{gen+1}
    Note over W,S: no timer, no missed-event window — state is re-readable
```

Two landed details the original target left open:

- **Who writes `Ready`.** The cache-loader lane, not the pipeline: `Ready`
  means "result served AND tree bytes published", and on the cold path the
  bytes exist only after the loader's walk. Publishing earlier would fire
  `vault::stage{ready}` into a `get_vault_tree` whose only source is a 25k
  disk walk on the IPC thread. A no-vault boot (no loader lane) settles the
  stage inside `perform_boot`; `set_vault` settles synchronously because it
  publishes the walked bytes inline.
- **`boot` never carries the tree.** Every invoke path slims (the `slim`
  special-case on the boot path is gone — there is one shape now). The loader
  lane (warm/switch) or `get_vault_tree`'s derive/walk fallback publishes the
  bytes, and the route loader decodes them into the seed before first render.
  The measured cost that motivated slim stands: ~5 MB of JSON on the invoke
  measured ~198 ms.

## 4. What gets deleted

- `static PREBOOT` and `preboot_mutex()` (`commands/boot.rs`), including
  `set_vault`'s clear-and-store dance.
- `BootResult::tree_published` and `stamp_tree_published` (`commands/boot.rs`),
  plus the `boot`-only `slim()` special-case: the tree rides the stage's
  generation-keyed cache, never the invoke, so `slim()` now applies to every
  invoke path (`boot`, `set_vault`, the `Ready` carry) instead of being a boot
  special-case.
- `vault://cache-ready` emission and listener.
- The 2 s fallback timer in `useVaultTree.ts`; the hydrate branch simplifies to
  "stage event says ready and my seed is empty → read".
- `run_preboot`'s `boot_superseded` special status: a superseded pipeline now
  simply never writes `Ready` (the generation check inside it already exists).

## 5. Consequences

- **Positive:** the missed-event class of bugs (ADR-038 §5's open negative)
  disappears rather than being patched again.
- **Positive:** one mechanism to test — command-level tests over the stage
  transitions replace tests over event ordering and timers.
- **Positive:** stale-vault answers are impossible by construction
  (invariant 1), not by guard placement.
- **Negative:** `boot` changes shape — it waits (bounded) on `Booting` instead
  of blocking on a mutex held for the whole computation; the wait must remain
  short (the pipeline is ~17–60 ms) and every command path must tolerate
  `Empty` explicitly.
- **Negative:** frontend and Rust move together — the hydrate branch in
  `useVaultTree.ts` and the loader seed in `routes/index.tsx` both consume the
  stage; a half-landed refactor reintroduces the missed-event hole.
- **Migration:** `cached_tree` keeps its `(vault_path, bytes)` shape, gains a
  generation stamp, and is republished by the watcher lane; no IPC payload
  shapes change, so no WIT/plugin surface moves.

## 6. Landing plan — landed 2026-10-10

1. `AppState`: `BootStage` (`Booting`/`Ready`/`Empty`) +
   generation-keyed `CachedTree` `(generation, vault_path, bytes)`; the
   transition helpers (`claim_booting`, `publish_ready`, `fail_boot_stage`,
   `ready_boot`, `booting_generation`, `publish_tree_bytes`,
   `cached_tree_bytes`) live with the state they guard.
2. `commands/boot.rs`: the preboot lane claims the stage in `setup()` before
   the thread exists; `perform_boot`'s generation checks are unchanged, its
   warm/cold branches hand the result to the loader lane, which publishes
   `Ready` after the bytes. `boot` waits (bounded, 1 ms poll / 10 s cap) on
   `Booting{entry_generation}` and falls through to an inline compute when no
   lane owns the generation. PREBOOT / tree_published / cache-ready deleted.
3. `commands/vault/mod.rs` (`get_vault_tree`): serves the current
   generation's bytes and republishes its derive/walk fallback; `set_vault`
   claims `claim_booting(generation)`, publishes gen-keyed bytes, a slimmed result
   and `Ready` synchronously, and shares that generation with `start_fused_indexing`.
   suggestions from the in-memory index (the 25k disk walk survives only
   while the index is empty).
4. Tests: 13 command-level transition tests in `commands/boot_tests.rs`
   (ready serve, wait-across-threads, empty fall-through, superseded skip,
   vault-switch-under-load, claim races, idempotent publish, tree-bytes
   cache/staleness, watcher republish); `useVaultTree.test.ts` moved from
   timer behavior to stage behavior.
5. Docs: this ADR's status flipped; ADR-038 §2/§5 carry a rev-line;
   `docs/STATUS.md`'s two-tier boot row loses the hydrate caveat.

**Out of scope:** lazy per-folder tree IPC (`list_dir`) — a separate perf
decision with its own ADR; and the per-phase TTI budget table, which belongs
to `docs/performance-baseline.md`.
