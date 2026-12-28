import { SITE } from "./site";

export interface WorkspaceFeature {
  id: string;
  label: string;
  headline: string;
  description: string;
  replaces: string;
  filePath: string;
  image: string;
  imageAlt: string;
  docsUrl: string;
  onDiskCode: string;
}

/**
 * Section 2 (#workspace) — Native replacements for the Obsidian community plugin stack.
 * Every tab maps to a real workflow Obsidian users normally assemble from third-party plugins.
 */
export const WORKSPACE_FEATURES: WorkspaceFeature[] = [
  {
    id: "drawing",
    label: "Drawing",
    headline: "Full Excalidraw canvas with live Markdown embeds.",
    description:
      "Sketch diagrams directly in a native drawing pane and embed them inline with ![[diagram.excalidraw.md]] — theme-aware, searchable, and backed by plain Obsidian-compatible files.",
    replaces: "Excalidraw plugin",
    filePath: "Essays/Visual Notes.md",
    image: "/screenshots/drawing.png",
    imageAlt:
      "Basalt split workspace with a live Excalidraw drawing canvas on the left and its embedded preview inside Markdown on the right",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/drawing`,
    onDiskCode: `---
status: active
area: Craft
tags:
  - drawing
  - local-first
---

# Visual Notes

Diagrams live beside your writing as plain \`.excalidraw.md\` files.
Prefix any drawing link with \`!\` to render a live vector embed:

![[Local-First Flow.excalidraw.md]]

Edit the canvas on the left and every embedded preview stays in sync.`,
  },
  {
    id: "dataview",
    label: "Dataview",
    headline: "Live DQL tables, lists, rollups, and task queries.",
    description:
      "Run TABLE, LIST, TASK, GROUP BY, FLATTEN, and SORT queries natively off the UI thread — directly over your plain Markdown notes and YAML frontmatter.",
    replaces: "Dataview plugin",
    filePath: "Queries/Dataview.md",
    image: "/screenshots/dataview.png",
    imageAlt:
      "Basalt same-file split of Dataview.md with raw DQL queries in Source Mode on the left and rendered live tables on the right",
    docsUrl: `${SITE.docsBaseUrl}/docs/reference/dql-syntax`,
    onDiskCode: `### Active Projects

\`\`\`dataview
TABLE file.link AS "Note", status AS "Status", progress AS "%"
FROM "Projects" OR "Essays"
WHERE status != null
SORT progress DESC
LIMIT 4
\`\`\`

### By Area

\`\`\`dataview
TABLE key AS "Area", length(rows) AS "Notes", round(average(rows.progress)) AS "Avg %"
FROM "Projects" OR "Essays"
WHERE area != null
GROUP BY area
SORT length(rows) DESC
\`\`\``,
  },
  {
    id: "tasks",
    label: "Tasks",
    headline: "Vault-wide task queries with priorities, dates, and recurrence.",
    description:
      "Write ordinary Markdown checkboxes anywhere in your vault, then filter, group, sort, and check them off inside live tasks blocks.",
    replaces: "Tasks plugin",
    filePath: "Queries/Tasks.md",
    image: "/screenshots/tasks.png",
    imageAlt:
      "Basalt same-file split of Tasks.md with raw tasks query blocks in Source Mode on the left and the rendered native task table on the right",
    docsUrl: `${SITE.docsBaseUrl}/docs/reference/task-queries`,
    onDiskCode: `### Due This Week

\`\`\`tasks
not done
due this week
sort by priority
hide toolbar
\`\`\`

### Open by Note

\`\`\`tasks
not done
group by path
limit 6
hide toolbar
\`\`\``,
  },
  {
    id: "kanban",
    label: "Kanban",
    headline: "Visual boards that stay plain Markdown files.",
    description:
      "Drag cards across columns, track due dates and completion, or flip straight to raw Markdown in one keystroke — 100% Obsidian-compatible.",
    replaces: "Kanban plugin",
    filePath: "Boards/Studio Sprint.kanban.md",
    image: "/screenshots/kanban.png",
    imageAlt: "Basalt native Kanban board stored as a plain Markdown file",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/kanban`,
    onDiskCode: `---
kanban-plugin: board
---

## Up Next

- [ ] Curate starter notes for Reading Atlas
- [ ] Draft Q1 retrospective in Autumn Studio Notes

## In Progress

- [ ] Finalize prose pass on Local-First Software
- [ ] Review callout & code block typography

## Shipped

- [x] Verify full shortcut parity across views`,
  },
  {
    id: "calendar",
    label: "Calendar",
    headline: "Schedule events without leaving your vault.",
    description:
      "Month, week, day, and agenda views with color-coded events, drag-and-drop rescheduling, and linked notes — stored as standard ICS events inside Markdown.",
    replaces: "Calendar, Full Calendar & Periodic Notes",
    filePath: "Calendar/Studio Schedule.calendar.md",
    image: "/screenshots/calendar.png",
    imageAlt: "Basalt built-in calendar view showing scheduled events in a clean month grid",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/calendar`,
    onDiskCode: `---
calendar-plugin: calendar
---

\`\`\`ics
BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
SUMMARY:Design Critique
DTSTART:20261228T100000
DTEND:20261228T110000
X-BASALT-COLOR:accent
END:VEVENT
END:VCALENDAR
\`\`\``,
  },
  {
    id: "bases",
    label: "Bases",
    headline: "Live tables, cards, and views over plain YAML properties.",
    description:
      "Turn any set of notes into a live editable table, card grid, list, or board with filters, sorting, and summaries backed by portable .base files.",
    replaces: "Database view plugins",
    filePath: "Projects/Roadmap.base",
    image: "/screenshots/bases.png",
    imageAlt: "Basalt Bases table view querying plain Markdown notes and YAML properties",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/bases`,
    onDiskCode: `filters:
  file.hasProperty("status")
properties:
  status:
    displayName: Status
  area:
    displayName: Area
  progress:
    displayName: Progress
views:
  - type: table
    name: Studio Roadmap
    order: [file.name, status, area, priority, progress, tags]`,
  },
];

export interface CoreFeature {
  id: string;
  layout: "full" | "half" | "wide-split";
  kicker: string;
  title: string;
  description: string;
  image: string;
  imageAlt: string;
  docsUrl?: string;
}

/**
 * Section 3 (#features) — Core workspace features where Basalt pushes UI & ergonomic craft past parity.
 */
export const CORE_FEATURES: CoreFeature[] = [
  {
    id: "rich-markdown",
    layout: "full",
    kicker: "Rich Markdown & Beside-Source Preview",
    title: "Tables, Math, Mermaid, and live embeds — edit right beside the render.",
    description:
      "Click any Mermaid diagram, LaTeX block, or embed to reveal its raw source beside the live preview in the same note — paired with crisp upgraded tables and inline media.",
    image: "/screenshots/editor-rich.png",
    imageAlt:
      "Basalt single-pane Markdown editor showing an upgraded table, LaTeX math, live beside-source Mermaid preview, and an embedded image",
    docsUrl: `${SITE.docsBaseUrl}/docs/intro`,
  },
  {
    id: "insert-menu",
    layout: "half",
    kicker: "Native Slash Menu",
    title: "Type / to insert anything.",
    description:
      "A calm built-in insert menu for headings, callouts, math, Mermaid diagrams, drawings, and tables — no third-party slash plugin needed.",
    image: "/screenshots/insert-menu.png",
    imageAlt: "Basalt native slash insert menu floating cleanly inside a quiet Markdown note",
  },
  {
    id: "table-picker",
    layout: "half",
    kicker: "Interactive Table Picker",
    title: "Pick rows and columns visually.",
    description:
      "Drag across Basalt's built-in grid picker to choose exact table dimensions and drop a clean Markdown table straight into your note.",
    image: "/screenshots/table-picker.png",
    imageAlt:
      "Basalt interactive table size grid picker highlighting rows and columns before inserting a Markdown table",
  },
  {
    id: "search-preview",
    layout: "half",
    kicker: "Instant Search",
    title: "Full-text search with live reading preview.",
    description:
      "Find any phrase across 25,000 notes with highlighted matches on the left and a complete rendered note preview on the right.",
    image: "/screenshots/search.png",
    imageAlt: "Basalt instant search modal with highlighted matches and live rendered note preview",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/search`,
  },
  {
    id: "knowledge-graph",
    layout: "half",
    kicker: "WebGL2 Graph",
    title: "Explore your vault at full GPU speed.",
    description:
      "Global and local knowledge graphs powered by native parallel force layout and WebGL2 — pan, zoom, and filter without frame drops.",
    image: "/screenshots/graph.png",
    imageAlt: "Basalt WebGL2 knowledge graph displaying linked notes across the showcase vault",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/graph`,
  },
];

export interface SpeedMetric {
  value: string;
  unit?: string;
  label: string;
  detail: string;
}

export const SPEED_METRICS: SpeedMetric[] = [
  {
    value: "<16",
    unit: "ms",
    label: "Typing budget",
    detail: "Every keystroke stays smooth and immediate, even in long, link-heavy notes.",
  },
  {
    value: "10.9",
    unit: "ms",
    label: "Binary note load",
    detail: "10.88–10.95 ms mean for a 1.59 MB note bundle across our 25k-note archive.",
  },
  {
    value: "0",
    label: "Lock-in or accounts",
    detail: "Open your Obsidian folder directly. Delete Basalt anytime and keep every byte.",
  },
];

export const OPEN_FORMATS = [
  { ext: ".md", label: "Markdown & YAML" },
  { ext: ".excalidraw.md", label: "Drawings & Embeds" },
  { ext: ".base", label: "Live Databases" },
  { ext: ".kanban.md", label: "Kanban Boards" },
  { ext: ".canvas", label: "JSON Canvas 1.0" },
] as const;

export const FEATURED_THEME_IDS = [
  "dark",
  "amoled",
  "graphite",
  "espresso",
  "slate",
  "light",
  "paper",
  "stone",
] as const;

export const TRUST_PILLARS = [
  {
    title: "Plain files on disk",
    body: "Works directly on your existing Obsidian vault with zero import, sync lock-in, or proprietary database.",
  },
  {
    title: "Sandboxed extensions",
    body: "Optional WebAssembly plugins declare explicit permissions instead of running arbitrary JavaScript over your files.",
  },
  {
    title: "Native & open source",
    body: "MIT-licensed desktop app built with Rust for Linux, macOS, and Windows — offline from first launch.",
  },
] as const;

export const QUICK_SHORTCUTS = [
  { keys: ["⌘", "O"], label: "Quick Switcher" },
  { keys: ["⌘", "P"], label: "Command Palette" },
  { keys: ["⌘", "⇧", "F"], label: "Search with Preview" },
  { keys: ["⌘", "⇧", "D"], label: "New Drawing" },
] as const;

export const PLATFORM_DOWNLOADS = [
  {
    id: "linux",
    label: "Linux",
    detail: "AppImage · .deb",
    href: SITE.releasesUrl,
  },
  {
    id: "macos",
    label: "macOS",
    detail: "Apple Silicon & Intel",
    href: SITE.releasesUrl,
  },
  {
    id: "windows",
    label: "Windows",
    detail: "x64 Installer",
    href: SITE.releasesUrl,
  },
] as const;
