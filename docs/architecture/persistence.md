# Persistence and Cache Tiers

> Lazy reference for [`ARCHITECTURE.md`](../../ARCHITECTURE.md) §7 (ADR-0152).
> Rules live in [`CONVENTIONS.md`](../../CONVENTIONS.md) §3.

| State | Owner / location | Authority |
| --- | --- | --- |
| User notes/assets | Vault folder on disk | Ultimate source of truth |
| Workspace snapshot v5/recovery, named workspaces, `vault_settings`, file/folder view state, bookmarks, snippets, `tag_records`, onboarding, theme bundle | `.basalt/workspace.redb` (`WorkspaceDb`) | Authoritative per-vault state |
| App settings, known vaults, last vault, splash RGB | app `config.json` | App bootstrap tier |
| Plugin files + KV | `<vault>/.basalt/plugins/<id>/` (`manifest.json`, `plugin.wasm`, `data.json`); wasm cache in app cache | Plugin-scoped; unchanged WIT/API |
| Vault metadata cache | app cache `*_<hash>.redb` (`VaultDb`) | Disposable derived; `Busy` not deleted; corruption rebuilds |
| Search index | app cache `search_<hash>/` (Tantivy) + in-memory Nucleo | Disposable derived cache |
| Vault-interop files | legacy `.obsidian`/`.basalt` bookmark JSON read once when redb table empty then preserved; `.basalt/hotkeys.json` only if retained by settings migration | Import/export only; no JSON writeback |
| Pre-paint theme cache | `localStorage["basalt.theme"]` | Disposable cache only |
| Returning-vault boot hint | `localStorage["basalt:last-vault-hint"]` | Disposable hint (`"1"`) gating speculative `hostVaultLoader` prefetch |

- No `localStorage`/`sessionStorage` for workspace/preferences/pins/layout;
  `.basalt/workspace.json` and legacy JSON are migration/import input only;
  `gpu-preference.json` and `cached_splash_rgb` are derived mirrors.
- Workspace snapshot is **v5**, one clean schema: no legacy outer duplicates
  (`treeExpandedFolders`, recents) or stale inner `vaultTree.expandedPaths`/
  `sortOrder`. `openFolders` and `recentFiles` live in the validated v5 root;
  sort order comes solely from settings. All v3/v4 migration (including
  lossless legacy outer `recentFiles`) is isolated in one module. Corrupt/
  partial snapshots recover to a known-good/default layout without deleting
  vault files.
- Bookmarks redb schema preserves nested groups/opaque fields, validates
  vault-relative paths, reports invalid entries/errors, and leaves legacy JSON
  untouched. Settings scope migration is explicit/lossless; bulk apply is boot/
  import only; `set` is optimistic/rollback with correction signal.
