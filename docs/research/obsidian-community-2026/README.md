# Obsidian Desktop Community Research & Basalt Feature Directions (Dec 2026)

> **Purpose:** Distilled, actionable synthesis of two comprehensive Desktop Obsidian research reports (covering `forum.obsidian.md`, Obsidian v1.9–v1.16 Catalyst changelogs & roadmap, GitHub issue trackers for top community plugins, Reddit, Hacker News, YouTube departure post-mortems, and competitor communities through December 2026).
>
> **Scope:** Strictly **Desktop** (Windows, macOS, Linux). Mobile-only feedback (iOS/Android startup, widgets, share sheets) was intentionally excluded.

---

## Document Map

| Document | What It Covers |
| :--- | :--- |
| [01-databases-tasks-kanban-calendar.md](./01-databases-tasks-kanban-calendar.md) | **Power-Vault Core:** Bases vs. Dataview, sub-file tasks/inline fields, relational rollups, 2D Kanban (swimlanes, persistent columns), Calendar & Periodic Notes, and unified task management. |
| [02-visual-canvas-excalidraw-pdf.md](./02-visual-canvas-excalidraw-pdf.md) | **Visual & Research Studio:** Disconnected `.canvas` vs. `.excalidraw.md` worlds, graph-connected Canvas edges, keyboard branching, Excalidraw perf ceilings, native PDF full-text search (Rust/Tantivy), and PDF annotation + Canvas extraction. |
| [03-editor-polish-architecture-scale.md](./03-editor-polish-architecture-scale.md) | **Daily Driver & Desktop Scale:** "Obsidian fatigue," editable transclusions, Callout/Table/WYSIWYG friction, Outliner & Object Schemas, Nested YAML, Templates/Forms, Multi-Window Sidebars, Folder Hoisting, Search/Quick Capture, and Plugin Sandboxing. |
| [04-out-of-scope-and-watch-list.md](./04-out-of-scope-and-watch-list.md) | **Deferred Cloud/Team Domains:** Real-time multiplayer, Obsidian Publish/Web client, Sync reliability/pricing, and local-first compromises (e.g., single-note static export) that don't require cloud infrastructure. |
| [STATUS.md](./STATUS.md) | **Implementation Status (living):** What Basalt has actually shipped from these directions, verified against code. Starts with Category A (Bases/tasks/inline fields). |

---

## Five Hidden Strategic Insights

Reading across both the official forum/GitHub ecosystem and unfiltered external churn discussions surfaces five non-obvious patterns that directly favor Basalt's architecture:

### 1. Obsidian's 2025–2026 Core Sprint Hit a JS/File-Only Ceiling
Between May 2025 and December 2026, Obsidian shipped an aggressive wave of core features: Bases (v1.9–v1.10), CLI & Canvas backlinks (v1.12), Settings Search & Image Lightbox (v1.13), Bases Kanban & Colored Highlights (v1.14), Relevance Search & Pele Mermaid (v1.15), and Date/Time Picker + Default Template (v1.16 Catalyst).
- **The hidden ceiling:** Every new core feature stopped at the **file/YAML boundary**. Obsidian's co-founder explicitly deferred scanning note bodies in Bases because doing so in JS compromises performance.
- **Why this matters for Basalt:** Unifying **inline `- [ ]` tasks + inline `key:: value` fields + YAML frontmatter** inside one query/Bases/Kanban/Calendar engine is ranked the **#1 highest-signal desktop gap**, and Basalt's native Rust indexer can solve it without freezing the UI thread.

### 2. Plugin Abandonment Drives Demand as Much as Missing Features
According to September 2026 community registry audits (7,893 plugins, ~150M cumulative installs, ~2/3 concentrated in the top 100), **three of the top 10 most-downloaded Obsidian plugins of all time are stalled or archived**:
- **Dataview (#3 lifetime)** — maintenance mode, 642 open issues (while Datacore remains WIP)
- **Calendar (#7 lifetime)** — >4 years without updates (171 open issues)
- **Kanban (#9 lifetime)** — archived read-only with 551 open issues
- Plus **Projects** (archived Jul 2025), **Metadata Menu** (discontinued), **Full Calendar** (archived), and **Zoom** (unupdated since May 2023).
- **Why this matters for Basalt:** Basalt already ships native DQL/Bases, Kanban, Calendar, Daily Notes, Tasks, and Excalidraw. Finishing the **last 20%** that these dead plugins never shipped—and that Obsidian v1.14–v1.16 still omitted—gives power users an immediate migration reason.

### 3. "Split-Stack Attrition" Is Quietly Draining Loyal Users
External communities show two distinct retention failures:
- **Full Churn:** Users uninstalling Obsidian for Bear, Capacities, Anytype, Logseq, Heptabase, or Notion due to "Obsidian fatigue" (maintaining 20–40 plugins + CSS snippets), paradigm mismatch, collaboration walls, or PDF/spatial friction.
- **Split-Stack Attrition:** Loyal users keeping Obsidian only as a cold Markdown archive while moving active daily work (tasks, calendars, project boards, heavy tables) to Todoist, TickTick, Linear, Things 3, or Notion.
- **The trigger:** A ~30-second friction threshold (*"if I'm spending more than 30 seconds to add/find/manage a task, it's a failure"*).

### 4. Visual Thinkers Are Stuck Between Two Broken Worlds
- **Excalidraw** is #1 all-time (8.12M downloads), yet suffers global typing lag via CSS recalculation (benchmarked ~700 ms → ~2,800 ms with Minimal theme), CPU-only Canvas-2D drops on large maps, and zero interoperability with `.canvas`.
- **Native Canvas** is clean and open, yet arrows between notes are **unindexed visual coordinates** (invisible to Graph View and Backlinks), groups can't collapse, and there's no `Tab` keyboard branching or PDF-highlight drag-and-drop.
- **Why this matters for Basalt:** Connecting `.canvas` edges to Basalt's WebGL2 Graph, adding keyboard-first Canvas ergonomics, and pairing it with native PDF annotation directly attacks Heptabase's $8.99–$11.99/mo moat.

### 5. Native Rust Unlocks Features That Literally Crash Electron JS Plugins
In Obsidian, full-text PDF/image search relies on **Omnisearch (1.91M) + Text Extractor**, which regularly pushes Electron's renderer past **4 GB RAM (OOM crash)**, hits 2-minute extraction timeouts, silently skips ~15% of complex PDFs, and ignores scanned PDFs. Basalt's Rust/Tantivy backend can index PDFs (and opt-in local OCR/semantic retrieval) out-of-process with zero renderer memory blowup.

*(Additional architectural validation: On Hacker News in May 2026, technical users criticized Obsidian's revamped plugin directory for shipping static scorecards with **zero runtime sandboxing**—"click here for RCE." Basalt's sandboxed WASM capability-manifest plugin system directly answers this concern.)*

---

## Master Cross-Reference: 23 Community Gaps vs. Basalt

Status legend for Basalt (grounded in current codebase capabilities):
- **Advantage:** Basalt already has a structural lead here.
- **Leapfrog:** Basalt already has the core feature; targeted upgrades beat Obsidian + plugins.
- **New Build:** High-signal gap Basalt does not yet ship.
- **Defer:** Intentionally out of scope for local-first desktop Basalt right now.

| Rank / Area | Community Capability Gap | Retention Impact | Basalt Status | Deep-Dive Doc |
| :---: | :--- | :--- | :--- | :--- |
| **1** | Sub-file & inline data in Bases (tasks, `key:: value`, body) | Top Split-Stack / Power-User Gap | **Leapfrog** (Rust DQL/Bases + Tasks) | [01](./01-databases-tasks-kanban-calendar.md) |
| **2** | Native PDF/EPUB annotation + Canvas drag-and-drop | Moderate-High Churn (Heptabase) | **New Build** | [02](./02-visual-canvas-excalidraw-pdf.md) |
| **3** | Freehand drawing, stylus input & unified Whiteboard | Moderate-High Churn (OneNote/Heptabase) | **Leapfrog** (Native Excalidraw + Canvas) | [02](./02-visual-canvas-excalidraw-pdf.md) |
| **4** | 2D Kanban (swimlanes, persistent empty columns, WIP, inline edit) | High Split-Stack | **Leapfrog** (Native Kanban) | [01](./01-databases-tasks-kanban-calendar.md) |
| **5** | Multi-level nested YAML & strict/conditional property schemas | High Churn (Capacities/Tana) | **New Build** | [03](./03-editor-polish-architecture-scale.md) |
| **6** | Native Calendar, Periodic Notes, time-blocking & Gantt | Top Split-Stack | **Leapfrog** (Native Calendar + Daily Notes) | [01](./01-databases-tasks-kanban-calendar.md) |
| **7** | In-place editable & foldable transclusions (synced blocks) | High Churn (Logseq/Roam) | **New Build** | [03](./03-editor-polish-architecture-scale.md) |
| **8** | Live multiplayer collaboration & Web client | High Full Churn (Teams) | **Defer** (Cloud/CRDT out of scope) | [04](./04-out-of-scope-and-watch-list.md) |
| **9** | First-class Multi-Window desktop architecture & sidebars | Chronic Annoyance (Multi-monitor) | **New Build** | [03](./03-editor-polish-architecture-scale.md) |
| **10** | Relational Bases, visual two-way Relations & Rollups | High Split-Stack (Notion/Anytype) | **Leapfrog** (Bases/DQL v2) | [01](./01-databases-tasks-kanban-calendar.md) |
| **11** | Full-text PDF/Office/OCR search & local semantic retrieval | Chronic Annoyance / Scaling Wall | **Leapfrog** (Rust/Tantivy backend) | [02](./02-visual-canvas-excalidraw-pdf.md) |
| **12** | Dynamic templates, interactive forms & folder auto-templates | High Churn ("Obsidian Fatigue") | **Leapfrog** (Native Templates) | [03](./03-editor-polish-architecture-scale.md) |
| **13** | True Outliner (subtree indent/move, hoisting/zoom, block DnD) | High Churn (Logseq/Workflowy) | **New Build** | [03](./03-editor-polish-architecture-scale.md) |
| **14** | Granular sharing, partial Publish auth & dynamic web views | High Full Churn (Sharing) | **Defer** (Consider static single-note export) | [04](./04-out-of-scope-and-watch-list.md) |
| **15** | Sync reliability, transparent limits & on-demand attachments | Chronic Annoyance | **Defer** (No hosted sync) | [04](./04-out-of-scope-and-watch-list.md) |
| **16** | Graph-connected Canvas, collapsible groups & keyboard branching | Moderate-High Churn (Heptabase) | **Leapfrog** (Native Canvas + WebGL Graph) | [02](./02-visual-canvas-excalidraw-pdf.md) |
| **17** | Progressive Live Preview in Callouts, rich Tables & formatting toolbar | High Churn (Bear/Craft) | **Leapfrog** (CM6 Editor) | [03](./03-editor-polish-architecture-scale.md) |
| **18** | Attachment lifecycle / orphan cleanup & publication-grade PDF/DOCX | Chronic Annoyance | **Advantage / Leapfrog** (`assets/` + `export/`) | [03](./03-editor-polish-architecture-scale.md) |
| **19** | Global OS Quick Capture hotkey & unified title-first Search | Chronic Annoyance | **New Build / Leapfrog** | [03](./03-editor-polish-architecture-scale.md) |
| **20** | Large-vault scale (10k–100k+) & runtime plugin sandboxing | Targeted Churn (HN/Linux/Power) | **Advantage** (Rust + WASM sandbox) | [03](./03-editor-polish-architecture-scale.md) |

---

## Three Strategic Wedges for Prioritization

Rather than spreading effort across all 20 items at once, pick one primary wedge per release cycle:

1. **Wedge 1 — "The Cohesive Power Vault" ([Doc 01](./01-databases-tasks-kanban-calendar.md)):**
   Unify inline tasks + inline fields + YAML inside Rust DQL/Bases, add 2D Kanban (swimlanes + persistent empty columns + WIP + inline editing), and expand Calendar/Daily Notes into full Periodic Notes + rolling views. *Target: Obsidian power users burned out by dead/fragmented Dataview, Kanban, Tasks, and Calendar plugins.*

2. **Wedge 2 — "The Visual & Research Studio" ([Doc 02](./02-visual-canvas-excalidraw-pdf.md)):**
   Ship out-of-process Rust PDF full-text indexing in Tantivy, native PDF highlighting/area-capture with drag-to-Canvas cards, and graph-connected keyboard-first Canvas (`Tab` branching, collapsible groups). *Target: Academics, engineers, and Heptabase/MarginNote prospects.*

3. **Wedge 3 — "The Zero-Fatigue Daily Driver" ([Doc 03](./03-editor-polish-architecture-scale.md)):**
   Eliminate everyday editing and workspace friction: in-place editable transclusions, progressive Callout editing, Object Schemas / strict enum properties, global OS Quick Capture, Folder Hoisting ("Vault Zones"), and multi-window sidebars. *Target: Users suffering from "Obsidian fatigue" considering Bear, Craft, Capacities, or Logseq.*
