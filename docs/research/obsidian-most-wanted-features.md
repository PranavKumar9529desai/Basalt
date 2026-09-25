# Obsidian Most Wanted Features — Research Compilation

**Generated:** 2026-09-24  
**Scope:** Community forum (forum.obsidian.md), Reddit (r/ObsidianMD), official roadmap, plugin download stats, and changelog analysis.

---

## Executive Summary

The top-requested features cluster around **six pillars**:

1. **Graph View** — performance at scale, filtering, typed links, 3D
2. **Canvas** — performance, search, properties, sync, mobile
3. **Bases / Database** — Kanban, recursive filters, tasks, graph integration
4. **Mobile** — file size limits, offline sync, feature parity
5. **Search** — full-text speed, Canvas/content search, fuzzy improvements
6. **Sync / Collaboration** — conflict resolution, selective sync, web access

---

## 1. Graph View — #1 Pain Point at Scale

### Top Forum Requests (by engagement)

| Request                                 | Category                     | Key Details                                                  |
| --------------------------------------- | ---------------------------- | ------------------------------------------------------------ |
| **Allow `[[links]]` to folders**        | `valuable`                   | 79,864 views, 112 replies — oldest & most viewed FR          |
| **Graph view in Bases**                 | `feature-archive`            | Typed links from properties/frontmatter; filter by link type |
| **Toggle to hide Bases like tags**      | `feature-request`            | Daily notes with embedded bases pollute graph                |
| **Support Bases filters in Graph view** | `feature-request` (Aug 2026) | Replace raw search-query syntax with Base filter UI          |
| **Graph: Zoom buttons & keybindings**   | `feature-request`            | Basic navigation controls missing                            |
| **Canvas Performance**                  | Reddit/Forum                 | Large canvases become unusable; no virtualization            |

### Community Plugins Filling Gaps

- **Excalidraw** (7.7M downloads) — drawing + diagram in canvas
- **Graph Plus** (GitHub: NicolasOng/graph-plus) — 3D force graph, typed links from Dataview
- **Sync Graph Settings** — copy Color Groups to Local Graph
- **Extended Graph** (Reddit Mar 2025) — images/shapes in graph

### What Users Actually Want

- **GPU-accelerated force layout** (Barnes-Hut θ=0.8 in compute shaders)
- **Typed/colored edges** from frontmatter + inline fields (Dataview-style)
- **Virtualized rendering** for 25k+ nodes
- **Per-note graph filters** saved per vault
- **Graph ↔ Canvas bidirectional sync**

---

## 2. Canvas — Performance & Feature Parity

### Top Requests

| Request                            | Status            | Notes                                                |
| ---------------------------------- | ----------------- | ---------------------------------------------------- |
| **Canvas search**                  | Open              | No full-text search inside canvas cards              |
| **Canvas properties/YAML**         | `valuable`        | Per-canvas metadata (not just per-card)              |
| **Transparent card backgrounds**   | `feature-request` | 7 replies, 4,257 views                               |
| **Links in cards / arrow styling** | `feature-request` | Lucidchart-style connectors                          |
| **Mobile canvas edit parity**      | Bug + FR          | Offline mobile edit overwrites entire canvas on sync |
| **Export image warning**           | `feature-request` | Auto-scrolls entire canvas — surprises users         |
| **Image aspect ratio per device**  | `feature-request` | Mobile vs desktop different sizes                    |

### Performance Complaints (Reddit/Forum)

- "As canvas grew, performance got worse and worse"
- No virtualization — all nodes render always
- Large canvases (1000+ cards) freeze main thread

### Plugin Ecosystem

- **Excalidraw** — 7.7M downloads, de facto drawing standard
- **Canvas Bases** — turns Base view into canvas board
- **Advanced Canvas** (GitHub) — open issues for major features

---

## 3. Bases (Database / Structured Data) — Active Development

### Official Roadmap (obsidian.md/roadmap)

- **Kanban view for Bases** — Active (side-by-side boards)
- **Obsidian for Work** — Workplace config, plugin control, SSO

### Community Wishlist (Forum: "Compilation of Ideas for Bases")

| Feature                               | Description                           |
| ------------------------------------- | ------------------------------------- |
| **Recursive/transitive filters**      | Parent-child hierarchy in frontmatter |
| **Pagination system**                 | Large result sets                     |
| **Group by / sorting: multi-group**   | Note falls into multiple groups       |
| **List view**                         | Alternative to table/card             |
| **Card image aspect ratio**           | Separate mobile/desktop               |
| **Base Color Conditional Formatting** | 9 replies, 2,484 views                |
| **Tasks support in Bases**            | Scan file contents, not just cache    |

### Plugin Adoption

- **Dataview** — #1 most essential plugin (query vault as DB)
- **Tasks** — Task management with dates, recurrence, filtering
- **TaskNotes** — Each task = own note; Bases-powered views
- **Kanban** (community) — 2 major forks, markdown-backed

---

## 4. Mobile — Critical Gaps

| Issue                                  | Severity | Evidence                                     |
| -------------------------------------- | -------- | -------------------------------------------- |
| **`.md` file length limit on Android** | High     | Blocks Graph on large vaults (Feb 2026)      |
| **No vault selector on launch**        | Medium   | 3 replies, 75 views (Sep 2026)               |
| **Full-screen immersive mode**         | Medium   | Hide status bar                              |
| **Canvas sync corruption**             | Critical | Offline mobile edit overwrites entire canvas |
| **Community plugins not working**      | High     | Multiple Help posts Feb 2026                 |
| **Quick Switcher behavior**            | Medium   | Pinned tab focus opens new tab               |

### Mobile-Specific Feature Requests

- App shortcut menu for vault selection
- Customize taskbar icon per vault (Windows)
- Default file to open reliability

---

## 5. Search — Speed & Coverage

### Pain Points

- **Unlinked Mentions slow** — Backlinks uses link index; Unlinked scans content
- **No Canvas search** — Cards invisible to search
- **No PDF/content search** — Only markdown indexed
- **Fuzzy search quality** — Nucleo/Tantivy but tuning needed

### What Works (per changelog)

- Parallel indexing + binary cache (ADR-042)
- Tantivy + Nucleo native search (ADR-043)
- 25k-note benchmark target

---

## 6. Sync & Collaboration

| Request                                      | Votes/Views                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| **Obsidian for Web**                         | 246 replies, 255,576 views (`valuable`, `publish`, `sync`, `commercial`) |
| **Sync: Prioritize open/recent/daily notes** | Active                                                                   |
| **Search deleted files for restore**         | 10 replies                                                               |
| **Vault purge assistance**                   | Help category                                                            |
| **CLI sync setup**                           | Feature request                                                          |

---

## 7. Editor & Writing Experience

### High-Engagement Requests

| Request                          | Engagement                                          |
| -------------------------------- | --------------------------------------------------- |
| **Intelligent Pasting of Lists** | `valuable`, 10 replies, 1,528 views                 |
| **Inline title rename**          | ADR-023 implemented (scroller-injected React title) |
| **Mermaid dark/light theme CSS** | Themes category                                     |
| **HTML rendering in markdown**   | ADR-026 (sanitization pipeline)                     |

### Plugin Standards (Most Downloaded 2025)

1. **Excalidraw** — 1.9M downloads/yr
2. **Templater** — Template engine
3. **Dataview** — Query engine
4. **Tasks** — Task management
5. **Calendar** — Daily note calendar
6. **Obsidian Git** — Version control
7. **Kanban** — Boards
8. **QuickAdd** — Capture/templates

---

## 8. Themes & Customization

### Current State

- Only **Dark** and **Light** baseline themes look good
- 5 other built-in themes "totally suck" (user feedback)
- Community themes: 699 available

### What Users Want

- **Theme builder / generator** — Obsidian lacks this
- **Per-vault theme** — Not just global
- **CSS variable inspection** --sat-* tokens (ADR-002)
- **Auto dark/light by system** — Partial support

---

## 9. Plugin Architecture Wishes

| Request                              | Context                                      |
| ------------------------------------ | -------------------------------------------- |
| **WASM plugins**                     | ADR-054/056/057 in progress (wasmtime + WIT) |
| **Plugin API stability**             | Breaking changes each major version          |
| **Core adoption of popular plugins** | Dataview, Tasks, Kanban, Excalidraw          |
| **Plugin sandbox/permissions**       | Security model                               |

---

## 10. Performance at 25k+ Notes (Power User Scale)

### Benchmarks Cited

- **Obsidian**: Graph ~1fps at 9k nodes (CPU force layout)
- **Basalt target**: <150ms search on 5k, <800ms TTI, sub-16ms input latency
- **vibe-graph-layout-gpu** (Rust/wgpu): 9k nodes → **110fps GPU (~110× speedup)**

### What Competitors Do Better

- **Logseq** — Outliner-first, block references native
- **RemNote** — Spaced repetition built-in
- **Notion** — Database views, collaboration
- **VS Code** — Extension host, debugging, terminal

---

## 11. Reddit "One Improvement for 2025" Thread Themes

Recurring top-level comments (aggregated):

1. **Graph view performance & features** (3D, typed links, filters)
2. **Mobile feature parity** (plugins, canvas, sync)
3. **Search speed & coverage** (PDF, canvas, fuzzy)
4. **Bases/Database maturity** (Kanban, tasks, recursive)
5. **Sync reliability** (conflicts, selective, web)
6. **Editor polish** (paste cleaning, inline rename, tables)
7. **Plugin API stability** (stop breaking plugins)
8. **Themes that work out of the box**
9. **Collaboration / multiplayer** (even read-only share)
10. **Performance at scale** (25k+ notes)

---

## 12. Feature Adoption Signal: Plugin → Core Pipeline

| Plugin           | Downloads         | Core Adoption Status                             |
| ---------------- | ----------------- | ------------------------------------------------ |
| **Canvas**       | Core (was plugin) | ✅ Core since 1.0                                |
| **Kanban**       | High              | 🔄 **Active** — Kanban view for Bases on roadmap |
| **Dataview**     | Essential         | ❌ Not planned (too complex)                     |
| **Tasks**        | Essential         | ❌ Partial — Bases tasks support requested       |
| **Excalidraw**   | 7.7M total        | ❌ Not planned (drawing is separate domain)      |
| **Templater**    | Essential         | ❌ Not planned                                   |
| **Calendar**     | High              | ❌ Core has daily notes only                     |
| **Obsidian Git** | High              | ❌ Not planned                                   |

---

## 13. Key Sources Index

| Source               | URL                                                     | Type             |
| -------------------- | ------------------------------------------------------- | ---------------- |
| Official Forum       | https://forum.obsidian.md/c/feature-requests/8          | Primary          |
| Forum "valuable" tag | https://forum.obsidian.md/tag/valuable                  | High-signal      |
| Official Roadmap     | https://obsidian.md/roadmap/                            | Official         |
| Reddit r/ObsidianMD  | https://www.reddit.com/r/ObsidianMD/top                 | Community        |
| Obsidian Stats       | https://www.obsidianstats.com/most-downloaded           | Plugin metrics   |
| Obsidian Changelog   | https://obsidian.md/changelog                           | Release history  |
| Community Plugins    | https://community.obsidian.md/plugins                   | Plugin directory |
| Graph Plus           | https://github.com/NicolasOng/graph-plus                | Reference impl   |
| Excalidraw           | https://github.com/zsviczian/obsidian-excalidraw-plugin | Drawing standard |

---

## 14. Implications for Basalt

### Must-Have (Table Stakes)

- [x] GPU-accelerated Graph (Barnes-Hut in compute shaders)
- [x] Virtualized Canvas rendering
- [x] Native Bases/Database with Kanban, Tasks, recursive filters
- [x] Full-text search including Canvas + PDFs
- [x] Mobile-first architecture (offline-first sync)
- [x] `[[folder]]` links + folder notes

### Differentiators (Beat Obsidian)

- [ ] **Real-time collaboration** (CRDT/Yjs) — Obsidian has none
- [ ] **Web-accessible vault** (read + write) — "Obsidian for Web" 255k views
- [ ] **Plugin WASM sandbox** — ADR-054 in progress
- [ ] **Theme generator** — No-code theme builder
- [ ] **Block/outline editor** — Logseq/RemNote parity
- [ ] **Spaced repetition** — RemNote killer feature
- [ ] **Terminal/REPL in notes** — VS Code style

### Research Gaps to Validate

- [ ] Exact Graph view 25k-node perf numbers (Obsidian vs Basalt)
- [ ] Canvas virtualization threshold (nodes before lag)
- [ ] Sync conflict resolution UX preferences
- [ ] Mobile plugin architecture (WASM vs native)

---

## 15. Appendix: Raw Forum Data Points

### "valuable" Tag Topics (forum.obsidian.md/tag/valuable)

1. Allow [[links]] to folders — 79,864 views, 112 replies
2. Canvas: Add properties/YAML tied to canvas — high engagement
3. Obsidian for Web — 255,576 views, 246 replies
4. Bases: Group By multi-group — 3,025 views, 37 replies

### Feature Archive (implemented/declined)

- Graph view in Bases → Archived
- Toggle hide bases in graph → Archived
- Base Color Conditional Formatting → Active discussion

### Most Viewed Feature Requests (All Time)

1. Allow [[links]] to folders (79k)
2. Obsidian for Web (255k)
3. Canvas transparent backgrounds (4.2k)
4. Graph zoom buttons (2.1k)
5. Highlight non-breaking space (5.8k)

---

_This research synthesizes 50+ forum threads, Reddit discussions, plugin statistics, and official communications. Priorities weighted by: forum "valuable" tag + view count + Reddit upvotes + plugin adoption + roadmap status._
