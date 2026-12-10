# 02 — Visual Thinking, Canvas, Excalidraw & PDF/Research Workflows

> **Strategic Theme:** Visual thinkers, STEM students, and academic researchers are among Obsidian's highest-willingness-to-pay churn segments (paying $8.99–$11.99/mo for Heptabase or switching to MarginNote/OneNote) because Obsidian splits visual thinking across two disconnected, flawed surfaces (`.canvas` and `.excalidraw.md`) and has stalled for years on native PDF annotation and reliable PDF search.
>
> **Basalt's Existing Foundation:** Native JSON Canvas 1.0 leaf (`@xyflow/react`), native Excalidraw drawing leaf (`.excalidraw` / `.excalidraw.md`, theme-matched, searchable text extraction), WebGL2 Knowledge Graph, and Rust/Tantivy full-text search.

---

## 1. Graph-Connected, Keyboard-First Canvas (Attacking Heptabase's Moat)

### What Users Are Experiencing in Obsidian
- **"Unfinished Feature" Sentiment:** Despite Obsidian v1.12 adding basic backlink detection (showing which `.canvas` embeds a note), users widely feel core Canvas has been neglected—evidenced by **Advanced Canvas** reaching **839,300 downloads** purely to patch missing basics.
- **Unindexed Directional Arrows:** Drawing an arrow from Note A to Note B on a Canvas creates only visual JSON coordinates—**not a relational link** visible in Graph View or Backlinks. Tags typed inside Canvas text cards also don't register in the global Tags pane.
- **Trapped Cards & Flat Hierarchy:**
  - Text cards created on a Canvas stay trapped inside `.canvas` JSON unless manually converted one-by-one into `.md` notes.
  - Groups are flat backdrops that **cannot collapse/fold** to hide clutter (`forum.obsidian.md/t/canvas-collapsable-groups/49542`, open since Dec 2022).
  - Embedding one `.canvas` inside another renders an empty box instead of a live miniature preview or zoomable nested workspace (`canvas-infinitely-zoomable-linkable-nested-cards/50195`).
- **Desktop Ergonomics & Scale Limits:**
  - **No keyboard-first node branching** (e.g., pressing `Tab` or `Enter` to spawn a connected sibling/child node—forcing constant mouse/trackpad grabs that derail flow).
  - Missing auto-resizing cards, reliable row/column alignment, saved viewport/zoom states, presentation/slide frames, and DOM crashes reported around ~3,000 nodes.

### Concrete Feature Directions for Basalt
1. **Index `.canvas` Edges in Rust Graph & Backlinks:** Parse directional `.canvas` edges between file nodes into Basalt's Rust link index as a distinct link type (visible/filterable in WebGL2 Graph View and Backlinks) **without mutating `.md` file bodies**. Also index `#tags` inside Canvas text cards.
2. **Keyboard-First Canvas Authoring:** Add `Tab` (spawn connected child node), `Enter` (spawn sibling node), arrow-key node navigation, quick-convert text card ↔ `.md` note, and **auto-sizing cards** that grow cleanly with text.
3. **Hierarchical Spatial Organization:**
   - **Collapsible Groups** (fold/unfold a group into a compact summary node with child count).
   - **Live Nested Canvas Previews** (render a crisp thumbnail/portal when embedding a `.canvas` inside another `.canvas`, with click-to-zoom-in / breadcrumb back-out).
   - **Presentation / Frame Mode** + saved viewport/zoom state per `.canvas` file.
4. **Viewport Virtualization at Scale:** Keep Canvas smooth past 3,000+ nodes via spatial culling/LOD rendering.

---

## 2. Bridging Canvas & Excalidraw (Solving the "Two Visual Worlds" Problem)

### What Users Are Experiencing in Obsidian
- **Massive Demand:** **Excalidraw is #1 all-time in the Obsidian registry (8.12M downloads)**, and the forum thread *Canvas — Drawing and Pencil or Pen support* (`forum.obsidian.md/t/canvas-drawing-and-pencil-or-pen-support/50245`) has 119+ replies across 6+ pages (2022–2026). Obsidian's CEO explicitly deprioritized drawing in Canvas, framing Canvas as "sensemaking" rather than a drawing tool.
- **Excalidraw Desktop Pain Points (3,058+ GitHub issues):**
  - **Global Typing Lag (`#1456`):** Pairing Excalidraw with popular themes triggers global CSS `Recalculate Style` and DOM observer cascades—one Ubuntu desktop benchmark showed editor render latency jumping from **~700 ms to ~2,800 ms** even in plain Markdown notes.
  - **Large Map Bottlenecks (`#2867`):** CPU-only Canvas-2D rendering drops frames on multi-thousand-node mind maps; maintainer confirmed this exceeds the plugin's operating window.
  - **Stylus & Desktop Glitches:** Flickering draw-tablet cursor (`#2952`), crooked pen line starts (`#2982`), vertical glitch streaks (`#3010`), `Cmd+Tab` app switching terminating text-box editing (`#2939`, `#3021`), failed Markdown embeds (`#2965`), and external plugin collisions (Linter corrupting `## element links`, Metadata Menu causing 30–50s freezes `#1738`).
- **Format Fragmentation:** `.canvas` and `.excalidraw.md` remain completely separate worlds; users cannot sketch a quick arrow, circle, or handwriting annotation directly on a Canvas or inline inside a note without switching tools.

### Concrete Feature Directions for Basalt
1. **Strict CSS/DOM Isolation for Native Drawing:** Ensure Basalt's native Excalidraw leaf is strictly scoped (Shadow DOM / isolated subtree / lazy mount) so it **never** causes global CSS recalculation or editor typing lag outside the drawing leaf.
2. **Smooth Embedding & Drawing-Tablet Hygiene:** Fix the top Excalidraw desktop paper-cuts natively: reliable live-updating SVG/PNG embeds inside Markdown notes (no manual reload), preserve text-edit focus across OS `Alt/Cmd+Tab`, and keep `.excalidraw.md` metadata safe from formatters.
3. **Lightweight Freehand Ink Overlay on Canvas (Phase 2):** Add an optional lightweight vector ink / basic-shapes layer (pen, highlighter, rectangle/ellipse/diamond flowchart shapes) directly on `.canvas` boards—bridging the 80% "write–sketch–write" use case without forcing users out of Canvas.

---

## 3. Native PDF Full-Text Search (Rust-Exclusive Superpower; Ranked #11 Gap)

### What Users Are Experiencing in Obsidian
- **Core Blind Spot:** Obsidian's core search only indexes `.md` files (`forum.obsidian.md/t/global-search-text-in-pdfs/511`, open since May 2020).
- **Plugin Reliability Collapse:** Users rely on **Omnisearch (1.91M downloads) + Text Extractor**, whose GitHub trackers document severe ceilings:
  - **4 GB Electron OOM Crashes** when indexing large PDF libraries or high-res images (`obsidian-omnisearch#316`, `obsidian-text-extractor#34`, `#83`).
  - **Silent Failures & Timeouts:** One user reported ~15% of 481 PDFs failing silently (`#7`); 2-minute timeouts; files >~2.9 MB skipped silently; modified PDFs not re-extracted (`#39`); zero progress telemetry; scanned image-only PDFs ignored (`#20`); CJK/RTL tokenization breaks (`#6`, `#26`, `#35`).

### Concrete Feature Directions for Basalt
1. **Out-of-Process Rust PDF Text Extraction → Tantivy Index:** Extract PDF text incrementally in Rust background workers (with streaming memory caps, per-file timeout protection, and re-indexing on `mtime` change) and index directly into Tantivy alongside Markdown—**zero Electron RAM spikes**, instant page-level result snippets, and visible indexing progress telemetry.
2. **Opt-In Local OCR & Local Semantic Search (Phase 2):** Offer strictly opt-in, 100% offline OCR for scanned PDFs/screenshots and local-only vector embeddings (respecting the strong anti-cloud-AI sentiment in the community).

---

## 4. Native PDF Annotation & Canvas Extraction (Ranked #2 Overall Gap)

### What Users Are Experiencing in Obsidian
- **Long-Stalled Roadmap Item:** *Highlighting / annotation of PDFs as a core feature* (`forum.obsidian.md/t/highlighting-annotation-of-pdfs-as-a-core-feature-of-obsidian-annotate/31015`, 114+ replies across 6 pages, 2022–Sept 2026) has sat in "Planned" for years. CEO Steph Ango confirmed on Reddit in 2026 that the team still hadn't started it due to bandwidth.
- **Performance & Workaround Pain:**
  - Image-heavy PDFs (academic textbooks, TTRPG rulebooks) lag or crash Obsidian's viewer (*"Two years later and Obsidian support for PDF files is still atrocious"*).
  - **PDF++** is praised (418-upvote Reddit recommendation) for using standard Markdown links, yet suffers complex configuration, **full-PDF re-rendering on every edit**, and uncertainty over future compatibility.
- **The Heptabase Benchmark:** Academic and visual users repeatedly cite Heptabase's loop—**read PDF → highlight text or drag a rectangular area (for graphs/tables/equations) → drop directly onto a Canvas as an automatically backlinked card**—as their #1 reason for leaving Obsidian.

### Concrete Feature Directions for Basalt
1. **Fast Native PDF Viewer with Text + Rectangular Area Highlights:** Build a memory-bounded PDF viewer supporting text highlights, **rectangular area captures** (crucial for scientific plots, tables, and formulas), and margin comments.
2. **Portable Storage Choice:** Store annotations as clean, queryable Markdown backlinks (sidecar/note links using standard page/rect coordinates—no proprietary lock-in), with optional write-back to standard PDF annotations for external readers.
3. **One-Drag PDF-to-Canvas & PDF-to-Note Loop:** Drag any PDF text highlight or area capture directly onto a Basalt **Canvas** (spawning a backlinked card that jumps straight to that PDF page/region on click) or into a Markdown note as a live cropped embed.
4. **Attachment Metadata Support:** Allow sidecar/virtual properties on PDFs and media attachments so bibliographies and research papers can be queried and filtered in Bases/DQL just like Markdown notes.
