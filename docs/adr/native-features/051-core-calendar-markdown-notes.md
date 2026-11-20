# ADR-051: Core Calendar — Marker Markdown Notes, Not the `.ics` Plugin

**Decision (TL;DR):** Calendar is a core Markdown feature: events live in `.md` notes with a `calendar-plugin: calendar` frontmatter marker plus one fenced ` ```ics ` block, parsed by a new `basalt-calendar` crate through the standard classify → index → search → registry → cache → IPC → leaf pipeline. The WASM calendar guest and its `.ics` handling are deleted; the ADR-050 iframe pipeline stays untouched for real third parties.

**Status:** Accepted (2026-09-26)
**Date:** 2026-09-26
**Extends:** ADR-011 (Registry-Driven Workbench), ADR-042 (Native Kanban — marker pattern), ADR-044 (Leaf-Kind Resolution), ADR-050 (Sandboxed Iframe Leaf UI)

---

## 1. Context & Motivation

The calendar shipped as a WASM plugin backed by `.ics` files. That was wrong on two counts:

1. **Every Basalt leaf is markdown-underneath.** Excalidraw is `.excalidraw.md`, kanban is a frontmatter marker, canvas is core-owned. The calendar alone stored its documents in a foreign format (RFC 5545 `.ics`), which forced core edits a plugin must never need: the `canonical_md_path` gate grew an `"ics"` arm, and `get_backlinks`/`open_note` inherited calendar fallout through that gate.
2. **`.ics` broke the vault contract.** Notes are indexed, searched, linked, and cached as markdown. An `.ics` path needed bespoke arms in `leaf.rs`, `indexer.rs` (`extract_calendar_text`), `path_utils.rs` (`is_calendar_path` in `is_note_path`), and `CACHE_VERSION` — four seams of special code for one plugin's storage choice.

Product bar: **a calendar note opens, edits, saves, searches, and links exactly like any other Markdown note** — global search hits event titles, external `.md` edits reindex, `get_backlinks` works — with zero calendar-specific arms outside the calendar's own crate and commands.

## 2. Decision

### 2.1 Storage format (kanban mirror)

`.md` file, frontmatter containing `calendar-plugin: calendar`, one fenced ` ```ics ` block holding the `VCALENDAR` text:

````markdown
---
calendar-plugin: calendar
---

```ics
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Basalt//Calendar//EN
BEGIN:VEVENT
UID:abc-1@basalt
DTSTART:20260926T100000
DTEND:20260926T110000
SUMMARY:Team sync
END:VEVENT
END:VCALENDAR
```
````

Classification is marker-authoritative: `is_calendar_content` returns true only when the marker is present AND the fenced block parses (malformed → false, router soft-fails to markdown — kanban §2.7 precedent). `serialize_calendar` round-trips unknown lines (`ATTENDEE`, `RRULE`, `VTIMEZONE`) verbatim. Reuses `is_kanban_content` as the structural template; no second marker style. Same v1 limits as the plugin: floating local times, no recurrence expansion.

### 2.2 New crate: `crates/basalt-calendar`

Mirrors `basalt-kanban` (workspace member, no host/vault deps): `types.rs` (`CalendarModel { frontmatter, events, shell_lines, prefix, suffix }`, `CalendarEvent { uid, title, start, end?, all_day, description }` — same serde shape as the guest: `allDay`, omitted-empty `description`), `parse.rs` + `serialize.rs` (ICS engine moved verbatim from the guest `ics.rs`: `unfold`, `unescape`/`escape`, `parse_vevents`, `to_iso`/`from_iso` with total-input guards), `create_untitled_calendar` skeleton (marker + empty `VCALENDAR`), `wrap_raw_vcalendar` (import wrapper).

### 2.3 Vault pipeline cutover

`LeafKind::Calendar` is first-class (kanban precedent), not `Custom("calendar")`; the `CALENDAR_LEAF_KIND` const and `LeafKind::calendar()` constructor are deleted. `classify_leaf` checks `is_calendar_content` after kanban in the `.md` content branch; the `is_calendar_path` extension arm is deleted. `is_calendar_path` is deleted from `path_utils.rs` and `is_note_path` (back to md/canvas/drawing). The indexer loses `extract_calendar_text` and the `.ics` batch arm — `.md` calendars flow through the default markdown arm, so event text indexes with zero special code. `CACHE_VERSION` 6 → 7 (old cached `Custom("calendar")` values die with the bump).

### 2.4 host IPC (`commands/event_calendar.rs`, mirrors `commands/kanban.rs`)

`read_calendar` (marker guard rejects plain notes), `save_calendar` (marker guard both directions + `register_self_writes` + `atomic_write_file` + `vault.add_note` + `index_upsert`), `create_untitled_calendar` (`Untitled[N].md` via `write_markdown_note`), `import_calendar` (read an `.ics` asset, parse raw VCALENDAR, wrap into a marker `.md` note next to it — the only migration path, explicit-only, never automatic). `resolve_note_kind` needs no change (generic classify path). `canonical_md_path` drops `"ics"` (`.ics` files are assets again).

### 2.5 Frontend (`features/calendar/` + shell, mirrors `features/kanban/`)

`types.ts` (`CalendarEvent`/`CalendarModel`, same JSON shape as the guest snapshot), `lib/events.ts` (pure create/move/edit/delete, UID via `crypto.randomUUID()`), `hooks/useEventCalendar.ts` (`useDebouncedDocument` + `read_calendar`/`save_calendar`, 450 ms debounce), `components/EventCalendarView.tsx` (FullCalendar 6.1.18 month/week/day/agenda, shadcn `Dialog` form, shadcn `Tabs` view switch, `--sat-*` in colocated CSS — never `App.css`). The dock `CalendarView` (daily-note activity) is untouched; the leaf is always `EventCalendarView`. Shell: lazy leaf registration (`type: "calendar"`, empty extensions — kanban precedent) + `calendar:new` creation command. `shared/useCalendar.ts` and `resolveLeafType.ts` need no edits (backend marker route covers them).

### 2.6 Event UX contract (post-review addendum)

The first cut shipped create/edit/delete/drag only, which is below the bar every mainstream calendar sets ([`docs/research/calendar-ux-survey.md`](../research/calendar-ux-survey.md)). The leaf now also carries: **create by dragging a range** (start+end prefilled), **end time** in the modal, **mark done / undo** (ICS `STATUS:COMPLETED`), **hide completed**, **per-event color** (`X-BASALT-COLOR`, ignored by other ICS readers), **filter** over title/description, and **keyboard control** (`T` today, `M/W/D/A` views, arrows navigate, `N` new, `H` hide done, `/` search).

Two storage rules came out of it:

- Done rides standard `STATUS:COMPLETED` so other calendars read it; color
  rides a non-standard `X-BASALT-COLOR` that we round-trip verbatim.
- `raw_lines` is `serde(skip)`, so the wire model has no `ATTENDEE`/`RRULE`.
  `save_calendar` therefore calls `preserve_unknown_lines` to re-attach them
  from the note on disk, keyed by UID — without it, every leaf edit silently
  deleted recurrence and attendee data.

### 2.7 Plugin deletion (calendar only; pipeline stays)

`apps/plugins/examples/calendar/` deleted entirely, `apps/plugins/host/tests/calendar_guest.rs` deleted. `leaf-lab`, `PluginIframeLeaf`, `PluginLeafHost`, `ui_dir` plumbing, and `install-plugin.sh` `ui/` support stay — the ADR-050 pipeline is retained byte-identical in behavior for third parties. Old vault `Calendars/*.ics` files become plain assets; users convert explicitly via `import_calendar`.

## 3. Consequences

**Compatibility.** Markdown-underneath means every existing vault behavior (search, backlinks, graph, cache, external edits, themes) works on calendar notes with no calendar-specific code. Round-trip fidelity (unknown ICS lines verbatim) means an imported `.ics` survives conversion intact.

**Performance.** A calendar note is one small per-file markdown document: parse is `O(file size)`, loaded on demand, never on the 25k-note cold path. Open = one file read + one Rust parse + one React mount; FullCalendar lazy-loads with the leaf.

**Architecture.** The calendar is a _document surface_ (leaf), consistent with drawing/kanban/canvas — not shell surgery, not a plugin storage exception. The plugin system loses its only core-format exception and keeps its rendering pipeline for real third parties.

### Risks & mitigations

| Risk                                                                   | Mitigation                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Old `.ics` vaults lose their calendar UI                               | Explicit `import_calendar` converts on demand; `.ics` files remain as assets, never deleted                                     |
| Concurrent markdown tab + calendar leaf on the same note clobber edits | Same-note-two-surfaces reconcile through the existing indexed-truth path (`open.ts`); save goes through the self-write contract |
| Autosave crash window (~450 ms)                                        | Same accepted window as kanban/canvas; flush on unmount closes it in practice                                                   |
| FullCalendar v7 breaks the used API                                    | Pinned 6.1.18; pin rather than adapt                                                                                            |

## 4. Alternatives Considered

- **Keep `.ics` + plugin, fix the gates.** Sustains the vault-contract violation: every core path (classify, index, search, cache, backlinks) keeps a calendar exception for one plugin's storage choice. Rejected.
- **Automatic `.ics`→`.md` migration on boot.** Silent data-shape change on user vaults; a mistimed migration rewrites files the user never asked to convert. Rejected — explicit `import_calendar` only.
- **`Custom("calendar")` instead of first-class `LeafKind::Calendar`.** Preserves the plugin-era dynamic kind for a core feature; kanban precedent is first-class. Rejected.
