# ADR-108: Tag Identity — One Charset, One Canonical Key

- **Status:** Accepted 2026-11-17. Implemented: `basalt-types::tag` (step 1).
- **Deciders:** Basalt Core
- **Consulted:** ADR-035 (search engine), ADR-056 (workspace database), ADR-057 (vault-relative path identity), ADR-063 (write choke point), ADR-107 (derived-state revisions)
- **Supersedes:** the tag-token boundary living in `basalt-types::task`, and the assumption that a tag's spelling is its identity

## Context and Problem Statement

A tag is text in a note until something treats it as an identity: a search operand, a rename target, a tag record, a graph node. Basalt had no such type, and four defects followed:

1. **Two charset owners.** The tag byte class lived in `basalt-types::task` (it was shared with the task-signifier parser) while the parser carried its own pseudo-tag rule (all-digit, hex color) in `basalt-parser::metadata::tags`. A rename target and an indexed tag could disagree about what is legal.
2. **Casing asymmetry.** The search index stores tag tokens with their original casing (`basalt_tag` registers a bare `SimpleTokenizer`), while the query path lowercases the operand. `tag:work` therefore misses `#Work`, and `#PROJECT` is findable only by accident of the one-edit fuzzy path.
3. **No Unicode normalization.** `café` written precomposed and decomposed are two different strings, so the same tag could occupy two index terms and two rows in any tag store.
4. **Validation was local to one command.** `tag_rename` trimmed and rejected whitespace; nothing else validated a tag at all.

Obsidian documents its own rules (`Tags.md`): tags are case-insensitive, `#tag` and `#TAG` are the same tag, display casing freezes at first creation, and a tag must contain at least one non-numeric character. Any identity layer must match those or every Obsidian vault imports differently than it reads.

## Decision

### 1. `basalt-types::tag` owns the tag charset

`is_tag_name_byte`, `tag_name_after_hash`, and `is_pseudo_tag` move out of `task.rs` into the new module. `basalt-parser` (note scanner and task-signifier scanner), `basalt-task`, and `basalt-napi` import from there; the module path is the single authority. The task module keeps only the `#` signifier constant.

### 2. `TagKey` is the only identity type

```rust
pub struct TagKey(CompactString); // NFC-normalized, lowercase, '/'-separated
```

`TagKey::parse` trims surrounding whitespace, then rejects: empty, internal whitespace, any character outside the charset, an empty segment (`a//b`, `/a`, `a/`), an all-digit tag, and a hex-color tag. It then lowercases and NFC-normalizes.

The canonical form is what indexes, records, and comparisons use. A note's spelling is display data.

### 3. A path is a view over the key, not a second type

`segments()`, `ancestors()`, `depth()`, `last_segment()`, `is_descendant_of()`, and `is_in_subtree_of()` read the canonical string directly. `ancestors()` yields prefixes of the key and allocates nothing, because the index build calls it once per tag per note at 25k scale.

There is deliberately no `TagPath` type: no consumer needs segment storage today, and an unused parallel representation is exactly the drift this ADR removes. A future consumer that does need it adds it with a caller.

### 4. Rename validates through `TagKey`, writes the typed casing

`tag_rename` calls `TagKey::parse` for validation but keeps the user's casing in the rewritten note text. Canonicalization is an index and comparison concern; rewriting `#Old` to lowercase `#new` would edit note content for a reason the user never asked for.

## Consequences

### Positive

- One charset, one normalization, one validation rule across parser, search, rename, and (later) tag records.
- Case-insensitive matching becomes expressible without touching the query parser.
- `cafe` and `cafe\u{301}` can no longer become two tags.
- Rename targets are validated by the same predicate the indexer uses, so a rename cannot create a tag the scanner would drop.

### Negative

- `TagKey::parse` allocates a lowercase copy per call. Acceptable for rename and per-note index build; measured before any hot-path adoption.
- The pseudo-tag rule now has one owner but still rejects real words of 3/4/6/8 hex characters (`#cafe`, `#facade`, `#feed`). That behavior predates this ADR and is unchanged here.

### Deliberately deferred

- Dropping the hex-color arm. It changes which tags an existing vault indexes, so it needs an index-version bump and its own measurement; recorded as a follow-up rather than smuggled into an identity refactor.
- Editable display casing UI (needs tag records, ADR-110).
- Multi-word tags.

## Validation

- `basalt-types/src/tag.rs` inline tests: charset accept/reject sets, pseudo-tag classification, case and NFC canonicalization, every rejection variant, ancestor/depth/segment walking, and the segment-boundary rule (`a/bc` is not below `a/b`).
- `basalt-parser` and `basalt-task` suites pass unchanged, including the task-grammar parity fence that pins the `#tag.` boundary.
- `cargo clippy -D warnings` on `basalt-types`, `basalt-parser`, `basalt-task`.

## Non-goals

- Changing what the search index stores (that is ADR-109).
- Any tag UI, persistence, or command surface.
