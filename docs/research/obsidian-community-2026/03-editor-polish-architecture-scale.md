# 03 — Editor Polish, Paradigms, Desktop Architecture & Scale

> **Strategic Theme:** The #1 driver of *full uninstallation* ("Obsidian fatigue") and departures to Bear, Craft, Capacities, Logseq, and Tana is day-to-day friction: raw Markdown jitter, read-only transclusions, fragile static templates, brittle CSS/plugin stacks, and an Electron single-window architecture that fights multi-monitor desktop workflows.
>
> **Basalt's Existing Foundation:** CodeMirror 6 live preview/reading mode, native frontmatter widgets, native Templates & Daily Notes, `assets/` health audit & orphan cleanup, PDF export, Rust/Tantivy BM25 search, and **sandboxed WASM plugins with capability manifests** (already solving Obsidian's May 2026 HN security controversy).

---

## 1. Editor & Writing Polish (Stopping Churn to Bear & Craft)

### What Users Are Experiencing in Obsidian
- **In-Place Editable & Foldable Transclusions (Ranked #7 Gap):** Embeds (`![[Note]]`, `![[Note#Heading]]`, `![[Note#^block]]`) are read-only in Live Preview and cannot fold with persistent state (`forum.obsidian.md/t/edit-transcluded-embedded-notes-blocks-in-place/15339`, open since Mar 2021). Block references inject fragile `^g6d9d3n2a` anchors users call *"a foot gun"*. Workarounds (*Hover Editor*, *Make.md*, *Sync Embeds*) are popups, bloated/slow past ~1,500 notes, or break on updates.
- **Callouts Collapse to Raw Source:** Clicking into a Callout collapses it into raw `>` blockquote syntax—breaking nested tables, hiding embedded images, and breaking inline LaTeX (`forum.obsidian.md/t/have-live-preview-while-editing-a-callout/84231`, active through Oct 2026).
- **Live Preview Jitter & Optional WYSIWYG:** Cursor-triggered syntax reveal (`**`, `==`, `[[`) causes visual jitter for non-programmers (strong enough demand to sustain paid 2026 plugin *Butter Editor* at $16, plus *Commander* 723k and *Note Toolbar* 377k). Also: typing `|` for a link alias fails to autocomplete the highlighted note title.
- **Rigid Markdown Tables & STEM/LaTeX Gaps:** GFM tables lack cell merging (`colspan`/`rowspan`), draggable column widths, and simple formulas (*Advanced Tables* is #5 all-time yet can't extend GFM). STEM users lack native vault/folder-scoped LaTeX preambles (`\newcommand`) that work consistently across notes and Excalidraw (*Latex Suite* 610k).
- **Export Fidelity:** Core PDF export lacks WYSIWYG page-break preview and theme fidelity; there is no native `.docx` export for non-technical stakeholders.

### Concrete Feature Directions for Basalt
1. **In-Place Editable & Foldable Transclusions:** Allow clicking directly into an embedded note/heading/block to edit the source inline (with an optional lock/double-click safeguard against accidental edits), persistent fold toggles, and visually protected/hidden block IDs.
2. **Progressive Live Preview Inside Callouts:** Edit callout text, nested tables, images, and LaTeX *in place* inside the rendered callout box without collapsing the entire callout to raw `>` lines.
3. **Out-of-the-Box Polish (Zero CSS Required):**
   - Optional **clean formatting toolbar** (toggleable for non-Markdown writers) + **Hide-Markdown / low-jitter mode**.
   - **Fix link-alias autocomplete** (`[[Note` + `|` completes the highlighted title cleanly).
   - **Draggable column widths** and smoother scroll-stable editing in Markdown tables.
   - **Publication-grade PDF export** (WYSIWYG page-break preview, theme parity) + optional `.docx` export.
   - **Vault-wide LaTeX preamble** support shared cleanly across Editor and Drawing.

---

## 2. Outliner Ergonomics & Dynamic Object Schemas (Logseq / Capacities / Tana Gaps)

### What Users Are Experiencing in Obsidian
- **Outliner Friction (Ranked #13 Gap):** Core list indent/move acts on single lines rather than subtrees; no bullet/heading hoisting ("zoom"); no mouse drag-and-drop for reordering paragraphs or list blocks. Community plugins *Outliner* (608+ issues) repeatedly break on core updates (v1.5.3, v1.12.7, pop-out windows, Vim mode) and *Zoom* has been unupdated since May 2023.
- **Static Templates vs. Dynamic Object Types (Ranked #5 Gap):**
  - Users migrating to **Capacities**, **Anytype**, or **Tana** point to one decisive difference: *"In Obsidian, a template is just a static starting mold. Once applied, the note loses all connection to the template... In Capacities, an Object is dynamic and persistent."*
  - **Multi-Level Nested YAML (`forum.obsidian.md/t/properties-bases-support-multi-level-yaml/63826`, 198+ replies since 2023):** Obsidian's Properties UI only supports flat keys and 1D lists; clicking a nested YAML object risks overwriting it with `[Object object]`, and `processFrontMatter` strips comments/formatting.
  - **Strict & Conditional Dropdowns:** Users want enumerated property options (e.g., `status ∈ {draft, review, done}`), dependent dropdowns (`area: health` filters `topic`), and cleanup of ghost plugin properties (`TQ_*`). *Metadata Menu* was discontinued and caused 30–50s freezes in Excalidraw.

### Concrete Feature Directions for Basalt
*(Keep Basalt prose/file-first—do NOT copy Logseq's all-bullet database model—while delivering the 80% high-value ergonomics cleanly on top of plain Markdown.)*
1. **Opt-In Outliner Subtree Mode + Block Drag-and-Drop:** Native subtree indent/move (carrying child bullets), heading/bullet **Hoisting (Zoom)** with breadcrumb trail, and stable CodeMirror drag-and-drop handles for paragraphs and list blocks.
2. **Dynamic Object Schemas (Types) on Plain YAML:** Let users define reusable Schemas bound to a `#tag` or `type` property (defining required fields, default values, **strict enum dropdowns**, and **conditional dropdowns**). Updating a Schema updates the Properties UI prompts and Base columns automatically without rewriting untouched files.
3. **Full Multi-Level YAML 1.2 Fidelity:** Render nested YAML objects cleanly in the Properties editor (collapsible sub-trees + dot-notation access in DQL/Bases) while preserving comments and formatting on save.
4. **Optional "Journal Stream" View:** A continuous scrollable feed of Daily Notes (giving Logseq/Roam thinkers their favorite review loop without changing file storage).

---

## 3. Dynamic Templates, Interactive Forms & "Obsidian Fatigue" Prevention (Ranked #12 Gap)

### What Users Are Experiencing in Obsidian
- **Fragile Automation Stack:** **Templater (#2 lifetime, 5.67M)** + **QuickAdd (2.14M)** are virtually mandatory for real workflows, yet suffer YAML frontmatter merge collisions (`Templater#1218`, `#1387`, `#1736`), race conditions with Bases pre-written frontmatter (`#1600`, `#1674`), destructive code-block execution (`QuickAdd#715`), and sync loops (`#1719`).
- **"Blank Canvas Trap":** New/intermediate users spend weeks configuring 20–40 plugins + CSS snippets, burn out, and quit for Bear/Capacities/OneNote.

### Concrete Feature Directions for Basalt
1. **Upgraded Native Templates (Retiring 90% of Templater + QuickAdd):**
   - **Folder-bound & Tag-bound Auto-Templates** (automatically apply when creating a note in a folder or from a Base).
   - **Conditionals & Loops** in template syntax (no arbitrary JS needed for common logic).
   - **Native Interactive Prompt Forms** (single clean modal with typed inputs—text, date, enum dropdown, note picker—that atomically merges into YAML frontmatter with zero race conditions).
2. **Curated Workspace Presets (Zero-Fatigue Onboarding):** Offer optional 1-click starter workspace presets (e.g., *Minimal Writer*, *Research & PDF*, *Project & Tasks Vault*) and visual UI controls for common tweaks (image alignment, typography, active-file highlight) so users never need CSS snippets for basics.

---

## 4. Desktop Workspace Architecture, Search, Quick Capture & Governance (Ranked #9, #11, #23 Gaps)

### What Users Are Experiencing in Obsidian
- **Handicapped Secondary Windows (Ranked #9 Gap):** Obsidian's pop-out windows strip away left and right sidebars (no File Explorer, Search, Outline, Backlinks, or sidebar plugins)—a major pain for multi-monitor, macOS Spaces, and Windows Virtual Desktop users (`forum.obsidian.md/t/option-for-pop-out-windows-to-have-sidebar-tabs/41963`, 76+ replies since 2022).
- **No Folder Hoisting / "Vault Zones":** Large-vault users want to scope File Explorer, Search, and Graph to a single project folder without splitting into separate vaults (`Focus (Hoist) a folder`, 4,345 views; *Notebook Navigator* hit 997k downloads for a two-pane Apple Notes/Bear browser).
- **Split Search Mental Model & Missing Quick Capture:** Users complain that Quick Switcher (filename-first) and Search (content-first) feel like two disconnected engines, large-vault searches lack progress indicators, cross-vault search is missing, and there is **no OS-wide Global Quick Capture hotkey** (forcing macOS/Windows users onto Raycast, Drafts, or Type).
- **Orphan Attachments:** Deleting a note in Obsidian leaves orphaned images stranded in the vault (`forum.obsidian.md/t/remove-unused-orphan-attachments/4856`, open since 2020).
- **Opaque Large-Vault Performance & Plugin Security:** Obsidian's startup profiler lumps all Core Plugins into a black box (54.6s of a 61.5s startup on a 64k-file vault), and community plugins still have unrestricted disk/network access (May 2026 HN backlash).

### Concrete Feature Directions for Basalt
1. **First-Class Multi-Window Sidebars:** Allow pop-out desktop windows to toggle independent left/right sidebars (File Explorer, Outline, Backlinks, Search) so multi-monitor users aren't tied to one "mothership" window.
2. **Folder Hoisting ("Vault Zones") + Optional Two-Pane Note Browser:** One-click "Focus/Hoist Folder" that scopes Explorer, Quick Switcher, and Graph to a subtree, plus an optional two-pane folder/note preview layout (Bear/Apple Notes style).
3. **Unified Title-First Search + Global OS Quick Capture:**
   - Unify filename-priority and full-text Tantivy search with a clear toggle, live progress indicator, and **cross-vault search**.
   - Ship a native **OS-wide Global Quick Capture hotkey** (append a note or task to Inbox/Daily Note in <2 seconds without switching away from your current app).
4. **Build on Basalt's Existing Leads:**
   - **Orphan Attachment Prompt:** Basalt already has `features/assets/` health audit & orphan cleanup—surface a native *"Also delete unreferenced attachments?"* prompt right in the delete-note flow and deduplicate identical pasted images.
   - **Per-Subsystem Performance Telemetry & WASM Sandboxing:** Highlight Basalt's sandboxed WASM capability manifests and transparent Rust/renderer profiling as first-class trust & speed differentiators (plus a "Copy settings from existing vault" utility).
