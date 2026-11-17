# ADR-109: Tag Query Grammar and Index Schema

- **Status:** Accepted 2026-11-17. Implemented the same day: identity (ADR-108), schema v2, tag patterns, and the expression parser.
- **Deciders:** Basalt Core
- **Consulted:** ADR-006 (native search), ADR-035 (full-text architecture), ADR-107 (derived families), ADR-108 (tag identity)
- **Supersedes:** the flat tag-term handling in `tantivy/scoped_query.rs` and the `tags` field tokenization in `tantivy/schema.rs`

## Context and Problem Statement

Tags are indexed in one field with a bare `SimpleTokenizer`, which splits on any non-alphanumeric byte. Consequences, all measured against the real code:

- `#mainframe/test` is indexed as two terms (`mainframe`, `test`), so hierarchical identity does not exist in the index.
- A `tag:` operand is handed to Tantivy as one literal term (`mainframe/test`), which no term dictionary entry matches. `tag:mainframe/test` returns zero results; `tag:mainframe/` only matches because a trailing slash is one edit away from `mainframe` under the fuzzy path.
- `tag:mainframe` matches child tags only because the separator was destroyed, so it also matches an unrelated flat `#mainframe`.
- No term exists for "children only", "exact tag", or "any depth"; the community answer in Obsidian is a regex outside the `tag:` operator, which then matches code blocks and misses property-only tags.
- The parser is a flat `Vec<(String, String)>` with no `OR`, no negation, and no grouping; every term is `Occur::Must`.
- Tag-only queries take the scoped body-scan path (`retrieval_limit = num_docs`), so a tag query scans every candidate document for no reason.

Obsidian's documented semantics set the compatibility floor: `tag:inbox` matches `#inbox` **and** `#inbox/to-read`; `tag:#work` does not match `#myjob/work` (anchored at the start of the full tag path); `#` before the operand is optional; negation is file-level. Anything Basalt adds must be expressible without changing those defaults.

## Decision

### 1. One operator, three patterns

`tag:` stays the only tag keyword. The operand determines the pattern:

| Query | Pattern | Result |
|---|---|---|
| `tag:a/b` | subtree | `a/b` and every child (`a/b/c`, …) — Obsidian parity |
| `tag:a/b/` | descendants | children only; excludes `a/b` itself |
| `tag:*/leaf` | leaf | any tag whose last segment is `leaf`, at any depth |
| `tag:#a/b` | subtree | `#` is stripped; the Obsidian spelling keeps working |
| `tag:a/b -tag:a/b/` | composition | exact match, from two primitives, no fourth operator |
| `-tag:a/b` | negation | file-level exclusion, composed by the boolean layer |
| `tag:a OR tag:b`, `tag:(a OR b)` | boolean | grouped by the shared expression parser |

Explicitly rejected: a second operator (`tag=`), regex inside `tag:`, and mid-path wildcards (`a/*/b`). Each multiplies syntax for a case the three patterns or composition already cover.

A `*` is legal only as the first segment of a leaf pattern (`*/leaf`); anywhere else the operand is invalid and the query yields no results. A trailing `/` on a leaf pattern is invalid for now.

Body-scoped clauses (`line:`, `block:`, `section:`, `task:`) stay on the top-level AND path. The body filter re-reads stored text after retrieval, so it cannot decide an OR branch or the negation of a scope; such a query is invalid (no results) rather than silently approximating. Negation and grouping apply to index-decidable leaves: words, phrases, and tag patterns.

### 2. Three tag fields replace one

For a tag `a/b/c`, `TagKey` drives:

| Field | Tokenizer | Terms emitted | Answers |
|---|---|---|---|
| `tag_path` | `STRING` (multi-valued, one value per ancestor) | `a`, `a/b`, `a/b/c` | subtree = exact term plus `a/b/` prefix; descendants = prefix only |
| `tag_leaf` | `STRING` (multi-valued) | `c` | `tag:*/leaf` without a term-dictionary scan |
| `tag_text` | `SimpleTokenizer` + `LowerCaser` | `a`, `b`, `c` | plain words and regex still match tag text (`architecture` finds `#architecture`) |

`STRING` fields take one raw term per value, so `update_document` adds each ancestor path and each leaf explicitly; no tokenizer can split the `/` away. Cumulative ancestors cost one term per path level per tag: at 25k notes × 16 tags × depth 2 that is ~800k postings, measured against the body index before the change lands.

Operands match whole segments: `tag:a/b` covers `a/b` and its children but not `a/bc`, and partial tags are not matched by the operator (operand completion belongs to the tag picker, not to a fuzzy term). Every tag operand compiles to exact `TermQuery`/zero-distance prefix clauses; no range scans over the whole dictionary, no regex.

### 3. `TagPattern` is the operand abstraction

```rust
pub enum TagPattern { Subtree(TagKey), Descendants(TagKey), Leaf(TagSegment) }
```

The compiler maps each variant to clauses; non-index consumers (tag index, future views) call `TagPattern::matches(&TagKey)` for ground truth. The grammar fixture asserts the compiler and `matches` agree on a synthetic vault, so the two implementations cannot drift.

`Exact` is deliberately absent: it is `Subtree ∧ ¬Descendants`, and a variant would give the query surface a shape the grammar cannot express.

### 4. Retrieval limit separates body scans from tag filters

`search_with_options` currently sets `retrieval_limit = num_docs` whenever `parsed.has_scopes()`. Tag patterns are index-exact and keep `limit` retrieval; only line/block/section/task clauses keep the full-candidate body scan.

### 5. Scope honesty

- `:t` is advertised in the search UI but absent from the parser. It becomes a `has_task` fast field set from `FileMetadata::tasks`, so `:t` filters instead of degrading to a text search for `t`.
- `DocumentKind::Calendar` has no scope prefix. It gains `:k`, matching the existing `:d`/`:c`/`:b`/`:m` shape.

### 6. Parser ownership

`tantivy/query/` replaces `scoped_query.rs`: `QueryExpr` (terms, tag patterns, scopes, and/or/not), `parse` (quotes, parentheses, `-`, `OR`, operator prefixes), and `scoped` (the markdown line/block/section/task matchers, moved unchanged). `TagPattern` lives in `basalt-types` because the wire, saved queries, and any future plugin port consume it.

## Consequences

### Positive

- `tag:a/b`, `tag:a/b/`, `tag:*/leaf`, negation, and grouping are all exact-term queries; hierarchy stops depending on fuzzy accidents.
- Case-insensitive matching for free: index terms are canonical `TagKey` strings.
- The grammar has one table (this ADR) and one fixture table, not prose in three places.

### Negative

- Index schema change wipes and rebuilds the Tantivy index on first open. That path already exists (`index.rs`), but the rebuild cost at 25k must be measured and reported with the change.
- Tag text is indexed twice (identity fields plus `tag_text`), because plain-word and regex search must keep finding tags while the operator stays segment-exact. The duplication is measured, not assumed.
- `tag_path` duplicates ancestor paths in the index; the delta is measured, not assumed.
- Partial operands (`tag:proj`) no longer match by prefix; completing the tag is the picker's job. Obsidian's own docs only specify full-tag operands, so parity is preserved at the cost of type-ahead inside the operator.
- Negation and grouping are index-level only; a body-scoped clause inside `OR` or under `-` is rejected (see §1).

### Deliberately deferred

- `tag:a/*/b` (mid-path wildcard).
- Toggle semantics (`tag:a AND tag:b` already works by juxtaposition).
- Alias expansion at query time and saved queries (neither is implemented).

## Validation

- Grammar matrix fixture: every row of the table above, plus invalid operands (`a/*/b`, `*/a/b`, `*/`, `#fff`, `1984`), asserting result path sets and comparing against `TagPattern::matches` ground truth.
- `tag:` parity cases from Obsidian's docs: parent matches children; path anchor (`tag:work` does not match `myjob/work`); `#`-prefixed operand.
- Bench: tag matrix at 5k and 25k (cold and warm), index size before/after, reindex time.
- Retrieval-limit regression: a tag-only query on 25k returns in the `limit` path (asserted by bench, not a timing unit test).

## Non-goals

- Multi-word tags, regex inside `tag:`, saved queries, alias semantics, tag records, tag counts.
