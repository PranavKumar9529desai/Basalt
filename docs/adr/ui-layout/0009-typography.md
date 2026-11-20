# Typography

- Status: accepted
- Absorbs: ADR-017, ADR-095

Inter variable font (`@fontsource-variable/inter`) is the primary prose font via `--sat-font-sans`, applied globally including `.cm-scroller`; `--sat-font-mono` covers inline code and code blocks and only inline code spans in the editor. The autocomplete popup is set to the prose font explicitly so it cannot fall back to system monospace. All font and size decisions go through tokens — no raw font-family strings or pixel font sizes in component code.

One seven-level heading scale (h1–h7) is shared by live preview (`editor.css`) and block HTML (`html-typography.ts`): h1 2em/700/−0.03em/1.15, h2 1.6em/650/−0.02em/1.2, h3 1.37em/580/−0.01em/1.25, h4 1.25em/520/0/1.3, h5 1.12em/470/0/1.35, h6 1em/430/0/1.35, h7 1em/400/0/1.5. `--sat-editor-heading1..7` map to `--sat-text-primary`/`--sat-text-muted` so larger headings read darker. `--sat-editor-h1..h7-letter-spacing` are declared intent, not yet emitted by the generator. `##`, `**` and `_` markers are concealed on non-active lines and in a blurred editor via widget-less atomic `Decoration.replace`, muted to `--sat-text-muted` on the active line, all in the one fused decoration walk.

The editor surface is a tokenized typography and spacing contract (ADR-009). Semantic roles: note title (filename identity, strongest heading), section label (`Properties`, subordinate to title), property key (muted), property value (primary editor text), empty value (faint but readable), editor control (inputs/chips/checkboxes/suggestions/focus), body prose. Values live in `--sat-editor-*`; the prose family comes from the shared `--sat-font-sans` (not a dedicated `--sat-editor-font-*`) and radii from cross-cutting `--sat-radius-*`. At minimum tokens cover prose family/size/line-height, title size/weight/leading/tracking, section-label size/weight/color, property key/value/empty colors, property icon size/color, key-column width/row height, title-to-properties/label-to-row/row-to-row/properties-to-body gaps, readable width, control radius, hover surface, border and focus ring.

Spatial rhythm: title → properties gap is the largest, label-to-row small, row rhythm consistent; title and Properties share one readable-width container; the property grid keeps a stable value start column regardless of key length. Property rows expose one full-row hover and focus surface; individual inputs stay visually transparent until focused; mouse hover and keyboard focus use the same semantic tokens. `+ Add property` is the collapsed default; key/value inputs appear only after activation. Compliance requires: title gap visibly larger than label gap, keys quieter than values, stable value column, hover/focus revealing the complete row, no component-local magic value, and a usable layout in every shipped theme at narrow and wide pane widths.

Chrome type is expressed as roles, not pixels (ADR-009): each `sat-type-*` class pairs a size with its tracking (CSS cannot attach letter-spacing to a font-size token); the token is the fallback channel for style objects such as CM6 themes and canvas overlays. The closed scale is `micro` 10px/+0.3, `label` 11px/+0.25, `compact` 12px/+0.15, `body` 13px/0, `title` 15px/−0.1, `display` 20px/−0.25. Prose keeps its own base `--sat-editor-font-size: 16px`, sized by measure and leading (≈700px ≈ 88 characters), not the chrome ladder. Leading is tokenized: `--sat-type-leading-tight` 1.3, `normal` 1.5, `prose` 1.6; editor heading leading references the scale.

`--sat-font-prose` is the only prose face; `--sat-font-editor` is deleted. `.cm-content` and the wikilink preview body use `var(--sat-font-prose)`, so the Appearance text-font setting reaches the editor; chrome keeps `--sat-font-sans`, code keeps `--sat-font-mono`. Prose quality is part of the type system: `text-wrap: pretty` on prose lines, `balance` on h1–h3, `font-synthesis: none`, `tab-size: 2` on code, `tabular-nums` on tables, `text-underline-offset` on links. The three parallel heading scales (editor, callout body, hover preview) all read `--sat-editor-h1..h6-size/-weight/-letter-spacing`.

**Invariants:**
- `basalt/no-adhoc-font-size` fails `bun run lint` on `text-[13px]`, `fontSize: "13px"` and template-literal equivalents; `check-tokens.mjs` fails on a literal `font-size:` in a source stylesheet (generated `globals.css` is excluded). A new size earns a rung with a stated use case.
- No editor surface may add a second typography system or a component-local color palette.

**Boundaries:** this file owns visual roles, tokens and spatial relationships; the prose font/heading scale (already above), rename behavior/lifecycle (ADR-016), and frontmatter parsing/typed values/Properties widget architecture (ADR-015) remain their own decisions.

**Rejected — do not reintroduce:**
- A block-widget title or plain React page-scroll for the editor title; content-prefixed `# heading` (pollutes the document).
- Per-component font sizes or a dedicated editor font token duplicating `--sat-font-sans`/`--sat-font-prose`.

**Non-goals:** runtime theme file loading and faux-bold synthesis; three independently authored heading scales.
