# Obsidian config import

> **Amended by [ADR-0152](../cache-storage/0152-workspacedb-persistence-authority.md):**
> settings scopes/defaults come from the single Rust-generated schema; the
> onboarding scope map and TS scope mirrors are deleted, and imports validate
> against the generated schema. Rust-owned import plans stand.

- Status: accepted

Obsidian config import is Rust-owned: `crates/basalt-onboarding` produces a validated plan and thin commands apply it to the tier that owns each key. Settings are two-tier — app `config.json` ⊕ vault `WorkspaceDb::vault_settings` (§2.1); mixed flat/nested attachment layouts are reported lossy (§2.7). Revert deletes only keys that were default-only.

**Invariants:** every key/value passes `validate_target` against the declared import table; out-of-vocabulary values are skipped, never written. `.obsidian/` is read-only, confined to the canonical vault root via `ensure_inside_vault` (not `resolve_vault_path`, which has a `.md` fallback), with a 1 MiB per-file cap. Nothing read is executed, injected as CSS or echoed as HTML; `.obsidian/` is never watched. Malformed files degrade only their own group.

**Unchanged:** boot appearance and pre-paint theming, note files, `.obsidian/` bytes, `basalt-parser`, `save_workspace_snapshot`, and the ADR-063 write choke-point (notes/assets only — settings flush through their own store).
