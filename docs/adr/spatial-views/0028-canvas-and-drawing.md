# Canvas and drawing

> **Amended by [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md):**
> Canvas (`@xyflow/react`) and Drawing (`@excalidraw/excalidraw`) remain lazy
> vendor islands under the single host-owned React escape root; conflict
> banners, pickers, and canvas modals hoist into host overlay layers. Storage,
> format, and Obsidian-interop invariants stand.

- Status: accepted
- Absorbs: ADR-039

Two complementary surfaces share the vault: a semantic infinite canvas and a schema-conformant drawing editor. The canvas is a hybrid — `@xyflow/react` for the board UI backed by `crates/basalt-canvas` for JSON Canvas v1.0 parse/validate/serialize and file I/O via `open_canvas`/`save_canvas`. Editing is always native, never a plugin shell: shapes and diagrams go through Excalidraw, semantic note nodes/links/embeds/tasks go through the canvas, and deep integrations land in the canvas so drawing interop is never jeopardized.

Canvas rendering uses `@xyflow/react` cubic Bezier edges (`type: "bezier"`) with tangents from the handle side and closed arrow markers snapping flush to card borders, plus a live curved drag preview. Cards are React components styled with `--sat-*`, with 8-point `<NodeResizer>`, box marquee selection, momentum pan/zoom and a dotted grid. `lib/mapper.ts` maps `CanvasDocument` ↔ XYFlow bidirectionally: ids preserved 1:1, `text`/`file`/`link`/`group` → `canvasText`/`canvasFile`/`canvasLink`/`canvasGroup`, `fromNode`/`fromSide`/`toNode`/`toSide`/`label` → source/target/handles/label, `MarkerType.ArrowClosed`. Text cards default to a static Markdown preview; double-click opens a single inline editor (Escape/blur commits). They expose four handle pairs on hover/selection, an 8-point resizer (min 160×80), and accent colors 1–6 or `--sat-surface-2`; edges carry a centered clickable label pill. File cards open their `.md` note in an editor tab. Groups are translucent background boxes (`zIndex: -1`). Alignment guidelines snap within 5px along six axes (Left/CenterX/Right, Top/CenterY/Bottom) with accent dashed reference lines dismissed on drag stop. Auto-save is debounced on drag/resize end, text commit, and connection creation.

Drawing uses `@excalidraw/excalidraw` in a lazy-loaded custom leaf (`features/drawing`), powered by a Rust core for atomic persistence, hybrid file parsing, Tantivy/Nucleo indexing of text inside drawings, off-thread SVG→PNG/PDF export (`resvg`/`tiny-skia`), and rename refactor of `[[wikilinks]]` inside drawing JSON. The leaf registers as a `ViewDescriptor` (`type: "drawing"`, `extensions: [".excalidraw.md", ".excalidraw"]`) via `app.views.register(...)` in `app-shell/registrations.ts` with a "New Drawing" ribbon/command. Theme tokens bridge `--sat-*` to `.excalidraw`; header actions switch to raw Markdown and export. Drawings embed anywhere as `![[Drawing.excalidraw.md]]` or `![[Drawing.excalidraw.md#^frame=...]]` via `DrawingEmbed.tsx`/`exportToSvg` without mounting the full editor.

The single on-disk drawing format is the Obsidian Excalidraw plugin shell: frontmatter marker `excalidraw-plugin: parsed` plus additive keys (`tags`, `created`, `updated`, Basalt-owned `basalt:`), `# Excalidraw Data`, `## Text Elements` (bare lines with ` ^<id>`), and a `## Drawing` code fence. Basalt always writes plain `json` scene blocks and reads both plain `json` and LZString `compressed-json`; an Obsidian re-compression is accepted and preserved, never rewritten unless the scene changes. The scene JSON is the single source of truth; the text mirror is regenerated on save, and `[[wikilinks]]` survive verbatim to feed search and the graph without decompression.

**Invariants:**
- Never mount full CodeMirror editors on all canvas cards: one inline editor at a time, unmounted on click-away.
- Every canvas node/edge component is wrapped in `React.memo` — dragging one node re-renders only that node.
- Cards declare explicit width/height and use CSS `contain: layout style paint`; pan/zoom uses `translate3d` with generous viewport padding, never 0-margin unmounting; images have fixed aspect ratios and `loading="lazy"`.
- Every emitted drawing file contains the `## Drawing` fence; scene data is never hidden in `%%` comments.
- Basalt writes only the shell; Obsidian-authored files are saved surgically — only the `## Drawing` block changes, all other sections byte-identical. Compressed stays compressed until the scene changes. New files are created as `.excalidraw.md` with the full shell including the fence.
- The `excalidraw-plugin: parsed` frontmatter marker is the classification authority (covers renamed drawings); the extension is only a fast path. Folders named `*.excalidraw` are asset directories, never drawings.
- Basalt-specific metadata lives only in the `basalt:` frontmatter key and element `customData`, preserved and ignored by the plugin.
- Drawing saves are atomic (`tempfile` + rename) and debounced 400ms trailing; deleted elements (`isDeleted`) are filtered before serialization; pasted bitmaps go to `_assets/` as relative paths, never base64 in the JSON.
- Excalidraw is dynamically imported (lazy) so startup stays <20ms; it is an uncontrolled component — `initialData` once, further updates through `excalidrawAPI.updateScene()`.
- Obsidian compatibility is mandatory: a `.canvas` file and a Basalt-written drawing shell must round-trip and re-save cleanly in Obsidian.

**Rejected — do not reintroduce:**
- Custom WebGL2/`@workspace/canvas-viewport` board engine and its imperative overlay (`scene.ts`, `interaction.ts`, `spatial.ts`, `overlay.ts`) — removed entirely; there is no `packages/canvas` package.
- Pure WASM/WebGL canvas (Figma/CanvasKit style) for prose cards — even Figma injects an HTML `<textarea>` for text; the canvas must be DOM-based.
- `@tldraw` for the drawing core — not MIT for production distribution (commercial license or watermark).
- The legacy Basalt `.drawing.md` hull and `%%#drawing-data` comment storage — removed entirely, no read/write fallback; they caused the corrupt-empty bug class.

**Non-goals:** no progressive filtering or co-occurrence on the canvas; the drawing surface stays schema-conformant and does not absorb semantic canvas features.
