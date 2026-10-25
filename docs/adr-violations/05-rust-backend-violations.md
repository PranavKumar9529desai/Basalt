# Rust Backend & Quality ADR Violations

> Audited 2026-10-23 · **re-verified for reachability against the tree 2026-10-25**.

## 0. What the rule actually permits

`CONVENTIONS.md` §11 defers to `docs/conventions/rust.md`, which says:

> Panics are a bug or a provable invariant. `expect("reason")`, never bare
> `unwrap()`, and never on user-controllable state (e.g. a group that a future
> code path could create empty).

So a guarded `expect`/`unwrap` is **compliant**, not a violation. The audit
flagged every panic site it found without checking whether the invariant was
guaranteed locally. Re-reading the guards changes five of the seven verdicts.

## 1. Re-verdicts

| # | Site | Verdict | Guard (or absence) |
|---|---|---|---|
| 1 | `basalt-kanban/parse/mod.rs:158` `archive.as_mut().unwrap()` | **DELIBERATE** | `archive.is_some()` checked at `:153`; archive created explicitly at `:117`; a heading after the archive is rejected at `:95-97`. Nothing between the check and the unwrap mutates the field |
| 2 | `basalt-parser/frontmatter.rs:218` `key.chars().next().unwrap()` | **DELIBERATE** | `parse_key_line` returns `None` for an empty key at `:211-212`; the unwrap is only reached for non-empty keys |
| 3 | `basalt-search/tantivy/scoped_query.rs:77` `active_scope.take().expect(…)` | **DELIBERATE** | Inside `if let Some(..) = active_scope.as_mut()` — the enclosing match established `Some` for this iteration |
| 3b | `scoped_query.rs:129` `raw.find(':').unwrap()` | **DELIBERATE** | Reached only when `parse_task_operator` returned `Some` at `:127`; every prefix it matches is colon-terminated (`:182-188`) via `strip_prefix` |
| 4 | `basalt-vault/src/vault.rs` `expect("every cached note path is interned")` | **FALSE** | Message no longer exists. The current `notes()` iterator has `expect("metadata note ID is interned")` at `:150` over a different, structurally maintained invariant (`:143-145`) |
| 5 | `graph-wasm/src/lib.rs:100` `expect("EDGE_BUF not allocated…")` | **TRUE** | `graph_build` is an `extern "C"` entry point that neither checks nor allocates `EDGE_BUF`; a guest calling it before `graph_alloc_edges` aborts a `panic=abort` module. The required order exists only in `README.md:41-44` |
| 6 | `basalt-search/tantivy/snippets.rs:165` `merged.last().unwrap()` | **DELIBERATE** | Both callers skip empty input (`:101-105`, `:294-303`); `merge_highlights` pushes every raw highlight unless merging into an existing element (`:124-138`), so non-empty in ⇒ non-empty out |
| 7 | `plugins/host/src/registry_adapter.rs:44,55,63,75,83,97` | **TRUE** | Six identical `expect("registry mutex poisoned")` sites, no recovery path: one panic while holding a lock poisons it and the next operation panics again. A cascade hazard, not a demonstrated input→panic path |

## Totals

**2 TRUE · 1 FALSE · 4 DELIBERATE (rule-compliant).**

### Worth fixing, by blast radius

1. **`graph_build` ordering hazard** — a guest can terminate the module. Return a
   status for a missing buffer instead of panicking; the entry point is the
   contract, not the README.
2. **Registry mutex poisoning cascade** — six sites share one failure mode.
   Either recover (`unwrap_or_else(PoisonError::into_inner)`) where the guarded
   data is trivially consistent at panic time, or centralise the lock helper so
   the policy is one line.

Everything else in this cluster is a documented invariant with a local guard; the
report should stop flagging them.
