# Tag model and storage

- Status: accepted
- Absorbs: ADR-110, ADR-111

A tag becomes an identity through `basalt-types::tag`, which owns the charset: `is_tag_name_byte`, `tag_name_after_hash` and `is_pseudo_tag` move out of `task.rs` and are imported by the parser, `basalt-task` and `basalt-napi`; the task module keeps only the `#` signifier constant. `TagKey(CompactString)` is the only identity type — NFC-normalized, lowercase, `/`-separated. `TagKey::parse` trims, then rejects empty, internal whitespace, out-of-charset characters, empty segments (`a//b`, `/a`, `a/`), all-digit tags and hex-color tags; it then lowercases and NFC-normalizes. The canonical form is what indexes, records and comparisons use; a note's spelling is display data. A path is a view over the key, not a second type: `segments()`, `ancestors()`, `depth()`, `last_segment()`, `is_descendant_of()`, `is_in_subtree_of()` read the canonical string, and `ancestors()` allocates nothing because the index build calls it once per tag per note at 25k. Rename validates through `TagKey` but writes the user's casing back into note text — canonicalization is an index/comparison concern, never a reason to edit note content.

Per-tag user data lives in `WorkspaceDb` (`.basalt/workspace.redb`), one row per canonical key — no JSON sidecar, no dual-write. The `tag_records` table joins `vault_settings` in schema v4 (`color?`, `display?`, `description?`, `pinned`); `initialize_schema` accepts v3, creates the table and writes v4, so older vaults upgrade in place. `set_tag_record` takes a field patch (missing = unchanged, JSON `null` clears an optional field), canonicalizes `key` first, and writes `Durability::Immediate` — one transaction, never a map rewrite. Colors render through one stylesheet: records are pulled via `app.endpoints.queries.get_tag_records()` into the `tagRecords` snapshot (`features/tags/lib/tagRecords.ts`, `useTagRecords`) and `TagColorStyles` emits `[data-tag-key="…"] { --sat-tag-color: … }`; surfaces opt in by emitting the attribute (editor live-preview pills via `handleTagsInLine`, the pane row label uses the record color directly). Records are user state, not derived state: no revision family, no `useVaultQuery`, and a vault write must not invalidate them.

The derived `TagIndex` (`basalt-vault::tag_index`) is a `BTreeMap` from canonical key to `TagNode { direct, recursive, notes }`: `direct` counts notes carrying exactly that key, `recursive` counts notes carrying the key or any child deduplicated per note, and `notes` holds exact-key holders as arena ids resolved to paths at the seam. Counting is per note, not per path — a note tagged both `mainframe` and `mainframe/test` contributes one to `mainframe`'s recursive count; add unions the key plus ancestors and remove reverses it. The index is `#[serde(skip)]` and rebuilt on warm boot by the same metadata replay that populates the cache; it is never persisted and has no migration. It updates inside the existing `FamilyMask::TAGS` mutation under the same write lock, with no new event — views re-derive through pull-on-read from the `App` hub on `app.events` invalidation (ADR-0139 §2.6, ADR-0140).

**Invariants:**
- One charset, one normalization, one validation rule across parser, search, rename and tag records.
- The pseudo-tag rule rejects real words of 3/4/6/8 hex characters (`#cafe`, `#facade`, `#feed`) — behavior predates this decision and is unchanged.
- Canonical keys are what the search index and tag records store; written casing is display data.
- A color value is validated as a hex literal or a `--sat-*` token reference before it reaches the stylesheet — it is the one user-controlled string entering CSS.
- The store is the single reader of tag records; a mutation refreshes only the affected key from the returned record. A malformed row is skipped on load with a warning, not repaired.
- Per-note counting unions ancestors so add/remove are symmetric; a release that drops a node's recursive count to zero prunes it, leaving no ghost parent.
- `all_tags()` returns canonical keys; written casing arrives with tag records.

**Known gaps (explicit follow-ups, not hidden behavior):** the properties pill and graph nodes do not emit `data-tag-key` yet; display casing is stored but no surface reads it yet; per-note tag lists allocate one `TagKey` per tag per add; the index holds one `Vec<NodeId>` per exact tag (~1.6 MB at 25k).

**Rejected — do not reintroduce:**
- A second `TagPath` type or any parallel segment representation — the key string is the path; unused duplicates are exactly the drift this removes.
- Renaming note text to lowercase to satisfy canonicalization.
- Persisting the derived tag index or giving it its own invalidation event/family.
- Storing per-tag colors as raw CSS snippets keyed on literal tag names.

**Non-goals:** dropping the hex-color arm (needs an index-version bump and measurement), multi-word tags, editable display-casing UI, tag pages, per-tag icons, alias relations, co-occurrence caching, and any change to what the search index stores.
