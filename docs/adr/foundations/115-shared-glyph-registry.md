# ADR-115: Shared Glyph Registry — One In-Repo Icon Utility

- **Status:** Accepted (2026-11-19)
- **Deciders:** Basalt Core
- **Consulted:** Command Palette, Editor Widgets, Frontend Architecture

---

## Context and Problem Statement

Basalt rendered icons from `@tabler/icons-react`. The library's set did not match
the product's visual language, and a single icon concept was drawn several ways
across the app. Command metadata named icons by Tabler component (`IconX`),
editor commands passed Tabler JSX directly into `commandService.register`, and
editor widgets built DOM from a second, unrelated path table. A palette row
could therefore ignore its own metadata, and there was no way to introduce a
Basalt-specific glyph without forking the vendor.

## Decision

All icons live in one in-repo utility at `@workspace/ui/components/icons`.

- Geometry is `[tag, attributes]` path data under `glyphs/`; `paths.ts` holds
  hand-authored command glyphs, `tabler.ts` and `lucide.ts` hold geometry
  carried over from the icons the app already used, and `names.ts` maps
  semantic names to geometry.
- `GLYPHS` is the single table. `Icon` renders any glyph in React,
  `resolveIcon(name)` returns a component for metadata and plugin registrations,
  and `glyphSvg`/`glyphMarkup` render the same geometry for editor DOM widgets.
- Command metadata stores semantic names only. Feature command definitions do
  not pass `icon` JSX; `commands.json` is authoritative.
- Third-party icon libraries are not imported anywhere in the frontend. Legacy
  Tabler names survive only in `LEGACY_ICON_ALIASES` for plugin-provided icons.

## Consequences

- Adding an icon means adding geometry plus a semantic name; every surface can
  reuse it immediately. Changing a glyph changes it everywhere at once.
- The command service depends on `@workspace/ui` (no cycle; the icons barrel is
  a leaf). `@tabler/icons-react` is removed from the dependency graph.
- A `CommandIcon`/`resolveCommandIcon`/`lucide-glyphs` compatibility layer was
  deleted in the same change; there is no second registry to keep in sync.
- Guards reject library icon imports and library-style names in command
  metadata so the migration cannot silently regress.
