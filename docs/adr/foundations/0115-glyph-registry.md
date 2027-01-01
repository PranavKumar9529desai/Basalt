# Glyph registry

> **Amended (Stage 4, [ADR-0150](0150-feature-runtime-and-package-purity.md), [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md)):**
> `@workspace/commands` is a pure leaf package with no `@workspace/ui`
> dependency or import: command source resolves semantic names through
> `@workspace/icons` directly and depends only on `@workspace/icons` and
> `@workspace/utils`. `@workspace/ui/components/icons` remains a thin re-export
> of `@workspace/icons` for UI surfaces. The single glyph table, semantic
> metadata, special marks, and no-vendor-import invariants below stand.

- Status: accepted

All icons live in one in-repo module at `@workspace/icons` (re-exported by `@workspace/ui/components/icons`). Geometry is `[tag, attributes, text?]` SVG part data under `glyphs/` (`paths.ts` hand-authored command geometry, `tabler.ts` and `lucide.ts` carried-over geometry, `obsidian.ts` Obsidian chrome glyphs), with custom geometry and frame metadata in `customIcons.ts`. One semantic name resolves to one geometry target; each glyph key exists in exactly one geometry table (the source split is provenance, never an override chain), and semantic names or custom aliases never shadow a geometry key. `resolveIconName` / `resolveIconTarget` resolve semantic names and `createIconSvg` is the framework-free DOM renderer for the resolved geometry and frame metadata; `createIconMaskImage` serializes the same geometry for CSS masks; the deleted React `Icon` adapter has no replacement (React exists only in quarantined vendor islands). Legacy string SVG helpers, generic `IconDescriptor` rendering requests, and hand-built icon paths are deleted.

**Semantic identity only.** Domain records — command metadata, command palette options, context submenu definitions, picker candidates/sources, prompt headers/footers, and workspace ribbon/leaf descriptors — carry semantic icon names, never React elements or DOM descriptors. Rendering options belong to the surface adapter. Components with genuinely custom non-icon visuals accept them at their own UI seam rather than disguising them as icons.

**Special marks.** Brand artwork and stateful chrome marks such as the dock toggle stay outside the 24x24 glyph table; their owning modules expose DOM element builders rather than markup strings.

Command metadata stores **semantic names only**; feature command definitions do not pass `icon` JSX, and `commands.json` is authoritative. Third-party icon libraries are not imported anywhere in the frontend — legacy Tabler names survive only in `ICON_ALIASES` in `glyphs/` for plugin-provided icons. The command service depends on `@workspace/ui` (no cycle; the icons barrel is a leaf), and no second registry exists to keep in sync. `basalt/no-adhoc-icon-dom` rejects raw SVG DOM construction, SVG markup strings, inline icon SVG, and removed icon helpers across application/package source outside the icon/brand modules and a reasoned allowlist of structural/illustrative SVG. `check:command-icons` rejects duplicate glyph keys across geometry tables, semantic names or custom aliases that shadow geometry, duplicate aliases, and unresolved command icons; every DOM surface reuses the one registry and its canonical icons immediately. View/leaf identity uses the registered view descriptor glyph through `ViewRegistryService.getIconForPath`, never a per-surface glyph switch. Adding an icon means adding geometry plus a semantic name; every DOM surface reuses it immediately.
