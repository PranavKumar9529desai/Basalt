# ADR-113: Tag Browsing, Untagged Notes, and Hygiene

- **Status:** Accepted 2026-11-17. Implemented: notes scope, untagged row, hygiene line.
- **Deciders:** Basalt Core
- **Consulted:** ADR-107 (derived reads), ADR-111 (derived tag index)
- **Extends:** ADR-111's read surface

## Context and Problem Statement

The Tags pane listed tags only. Answering "which notes have this tag" meant a
search round-trip, "which notes have no tag" was impossible, and a taxonomy's
health (how many tags are used once) was invisible outside a Dataview query.

The tag index already holds the exact-key holder list (`TagIndex.notes`), so the
answers are lookups, not scans.

## Decision

### 1. A notes scope inside the pane

The pane gains one alternate scope: a virtualized list of note paths under a
header naming the tag. It is entered from a tag row's menu ("Browse notes") or
from the Untagged row, and left with Back. No second pane, no tab type.

### 2. Untagged is a first-class list

`Vault::untagged_notes` returns notes whose canonical tag set is empty — a note
whose only tags the identity layer rejects counts as untagged, because no
surface can show it. The pane shows `Untagged (N)` only when N > 0; clicking it
opens the same notes scope.

### 3. Hygiene is one aggregate, not a dashboard

`Vault::tag_hygiene` returns `(tags, singletons)` where a singleton is a tag
carrying exactly one note. The pane renders one muted line: `N tags · M used
once`. This is the signal a hand-maintained "tag dictionary note" exists to
approximate; anything richer belongs to a dedicated report, not the dock.

### 4. Notes open through the host service

The pane calls `ViewServices.openNote(path)`; it does not invent a second
navigation path. Views mounted without the provider (unit tests) degrade to a
no-op open, and the list still renders.

## Consequences

### Positive

- The tag pane answers the three questions users actually ask (what is this
  tag, what has no tag, is my taxonomy churning) without leaving the dock.
- Reads are O(holders) or one metadata pass; no disk access.
- No new tab/leaf type, no second navigation convention.

### Negative

- Untagged and hygiene are recomputed on pane mount, not revision-driven;
  changes to notes while the pane is open update the tag counts but not the
  untagged number until the view remounts.
- The notes scope lists exact holders only; inclusive-child browsing is a
  search (`tag:parent`) rather than a browse action.
- No co-occurrence/progressive filtering yet.

## Validation

- UI: the pane lists untagged notes from the footer and returns with Back.
- Backend: holder lists and untagged come from the derived index, so they
  cannot include deleted notes.

## Non-goals

- Progressive tag filtering, saved queries, tag pages, graph tag sizing.
