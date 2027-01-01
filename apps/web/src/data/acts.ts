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
  imageWidth: number;
  imageHeight: number;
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
    label: "Excalidraw",
    headline: "Infinite canvas with live Markdown embeds.",
    description: "Sketch diagrams in a native Excalidraw canvas and embed live vector previews right inside your notes.",
    replaces: "Excalidraw plugin",
    filePath: "Essays/Visual Notes.md",
    image: "/screenshots/drawing.png",
    imageAlt:
      "Basalt split workspace with a live Excalidraw drawing canvas on the left and its embedded preview inside Markdown on the right",
    imageWidth: 1878,
    imageHeight: 1018,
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
Prefix any Excalidraw link with \`!\` to render a live vector embed:

![[Local-First Flow.excalidraw.md]]

Edit the canvas on the left and every embedded preview stays in sync.`,
  },
  {
    id: "dataview",
    label: "Dataview",
    headline: "Live DQL queries over plain Markdown.",
    description: "Run live TABLE, LIST, and GROUP BY queries over your YAML properties off the UI thread.",
    replaces: "Dataview",
    filePath: "Queries/Dataview.md",
    image: "/screenshots/dataview.png",
    imageAlt:
      "Basalt same-file split of Dataview.md with raw DQL queries in Source Mode on the left and rendered live tables on the right",
    imageWidth: 1878,
    imageHeight: 1018,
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
    headline: "Vault-wide tasks without a plugin.",
    description: "Query, prioritize, and check off plain Markdown checkboxes across every note in your vault.",
    replaces: "Tasks",
    filePath: "Queries/Tasks.md",
    image: "/screenshots/tasks.png",
    imageAlt:
      "Basalt same-file split of Tasks.md with raw tasks query blocks in Source Mode on the left and the rendered native task table on the right",
    imageWidth: 1878,
    imageHeight: 1018,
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
    headline: "Boards stored as plain Markdown.",
    description: "Drag cards across lanes or flip straight to raw Markdown in one keystroke.",
    replaces: "Kanban",
    filePath: "Boards/Studio Sprint.kanban.md",
    image: "/screenshots/kanban.png",
    imageAlt: "Basalt native Kanban board stored as a plain Markdown file",
    imageWidth: 1502,
    imageHeight: 814,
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
    headline: "Full calendar stored in your vault.",
    description: "Month, week, day, and agenda views backed by standard ICS events inside Markdown.",
    replaces: "Full Calendar & Periodic Notes",
    filePath: "Calendar/Studio Schedule.calendar.md",
    image: "/screenshots/calendar.png",
    imageAlt: "Basalt built-in calendar view showing scheduled events in a clean month grid",
    imageWidth: 1502,
    imageHeight: 814,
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
    headline: "Live views over YAML frontmatter.",
    description: "Filter, sort, and edit notes as live tables, cards, or lists backed by portable .base files.",
    replaces: "Database plugins",
    filePath: "Projects/Roadmap.base",
    image: "/screenshots/bases.png",
    imageAlt: "Basalt Bases table view querying plain Markdown notes and YAML properties",
    imageWidth: 1502,
    imageHeight: 814,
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

export interface CoreMomentStep {
  id: string;
  label: string;
  image: string;
  imageAlt: string;
}

export interface CoreMoment {
  id: string;
  align: "media-right" | "media-left";
  mediaKind: "macro" | "wide";
  title: string;
  description: string;
  details?: string[];
  image: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  steps?: CoreMomentStep[];
  docsUrl?: string;
  docsLabel?: string;
}

/**
 * Section 3 (#features) — Four calm alternating editorial moments showcasing Basalt's
 * authoring craft, macro UI details, instant search, and WebGL2 graph.
 */
export const CORE_MOMENTS: CoreMoment[] = [
  {
    id: "rich-markdown",
    align: "media-right",
    mediaKind: "macro",
    title: "Edit right beside the render.",
    description:
      "Tables stay crisp, equations and Mermaid diagrams render inline, and clicking any block reveals its plain Markdown source right alongside a live updating preview.",
    details: ["Tables", "LaTeX Math", "Mermaid", "Image embeds"],
    image: "/screenshots/rich-markdown-1-rendered.png",
    imageAlt:
      "Close-up of Basalt's Markdown editor demonstrating live beside-source LaTeX editing alongside a table, Mermaid diagram, and embedded image",
    imageWidth: 920,
    imageHeight: 895,
    steps: [
      {
        id: "rendered",
        label: "Rendered",
        image: "/screenshots/rich-markdown-1-rendered.png",
        imageAlt: "Step 1: clean rendered Markdown document with Table, KaTeX equation, Mermaid diagram, and image embed",
      },
      {
        id: "click",
        label: "Click",
        image: "/screenshots/rich-markdown-2-click.png",
        imageAlt: "Step 2: clicking the equation reveals and highlights the raw LaTeX body above the live KaTeX preview",
      },
      {
        id: "edit",
        label: "Live edit",
        image: "/screenshots/rich-markdown-3-edit.png",
        imageAlt: "Step 3: typing inside the LaTeX source updates the rendered KaTeX preview underneath in real time",
      },
      {
        id: "done",
        label: "Done",
        image: "/screenshots/rich-markdown-4-done.png",
        imageAlt: "Step 4: moving focus away folds the raw syntax back cleanly with the updated equation rendered inline",
      },
    ],
  },
  {
    id: "quick-insert",
    align: "media-left",
    mediaKind: "macro",
    title: "Insert anything with /.",
    description:
      "Type /, filter straight to Table, pick your exact rows and columns visually, and drop a clean Markdown table right into the note.",
    image: "/screenshots/quick-insert-1-slash.png",
    imageAlt: "Close-up of Basalt's 4-step slash insert to table picker workflow",
    imageWidth: 860,
    imageHeight: 720,
    steps: [
      {
        id: "slash",
        label: "/",
        image: "/screenshots/quick-insert-1-slash.png",
        imageAlt: "Step 1: typing slash opens Basalt's native insert menu below the caret",
      },
      {
        id: "filter",
        label: "/table",
        image: "/screenshots/quick-insert-2-filter.png",
        imageAlt: "Step 2: typing /table filters the insert menu down to the Table command",
      },
      {
        id: "picker",
        label: "Pick grid",
        image: "/screenshots/quick-insert-3-picker.png",
        imageAlt: "Step 3: interactive table size grid highlighting 4 by 3 cells",
      },
      {
        id: "table",
        label: "Table",
        image: "/screenshots/quick-insert-4-table.png",
        imageAlt: "Step 4: generated Markdown table rendered cleanly inside the note",
      },
    ],
  },
  {
    id: "search-preview",
    align: "media-right",
    mediaKind: "wide",
    title: "Find any sentence in milliseconds.",
    description:
      "Full-text search across 25,000 notes with highlighted matches on the left and a live rendered reading preview right beside them.",
    image: "/screenshots/search.png",
    imageAlt: "Basalt instant search modal with highlighted matches and live rendered note preview",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/search`,
    docsLabel: "Search guide",
  },
  {
    id: "knowledge-graph",
    align: "media-left",
    mediaKind: "wide",
    title: "See how your notes connect.",
    description:
      "A GPU-accelerated knowledge graph that stays fluid from ten notes to twenty-five thousand, with live tag and folder filters.",
    image: "/screenshots/graph.png",
    imageAlt: "Basalt WebGL2 knowledge graph displaying linked notes across the showcase vault",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/graph`,
    docsLabel: "Graph guide",
  },
];

export type SpeedMetricId = "startup" | "index" | "memory";

export interface SpeedMetricDefinition {
  id: SpeedMetricId;
  title: string;
  detail: string;
  unit: string;
  ratioWord: string;
}

export const SPEED_METRICS: SpeedMetricDefinition[] = [
  {
    id: "startup",
    title: "Time to interactive",
    detail: "Navigation start → workspace layout ready",
    unit: "ms",
    ratioWord: "faster",
  },
  {
    id: "index",
    title: "First full index",
    detail: "Launch → search, links, and graph indexed",
    unit: "ms",
    ratioWord: "faster",
  },
  {
    id: "memory",
    title: "Memory after indexing",
    detail: "Total PSS across the whole app process tree",
    unit: "MB",
    ratioWord: "less memory",
  },
];

export interface BenchmarkRange {
  min: number;
  median: number;
  max: number;
}

export interface SpeedMeasurement {
  basalt: BenchmarkRange;
  obsidian: BenchmarkRange;
}

export interface SpeedTier {
  id: string;
  label: string;
  notes: string;
  notesCount: number;
  detail: string;
  measurements: Record<SpeedMetricId, SpeedMeasurement>;
}

export const SPEED_TIERS: SpeedTier[] = [
  {
    id: "small",
    label: "Small",
    notes: "621 notes",
    notesCount: 621,
    detail: "684 files · 16.6 MB · 11 community plugins",
    measurements: {
      startup: {
        basalt: { min: 260.5, median: 311.1, max: 351.3 },
        obsidian: { min: 1667.1, median: 1680.1, max: 1921.6 },
      },
      index: {
        basalt: { min: 719, median: 744, max: 759 },
        obsidian: { min: 4076.6, median: 4081.3, max: 4677.4 },
      },
      memory: {
        basalt: { min: 512.0, median: 517.2, max: 517.9 },
        obsidian: { min: 529.1, median: 529.8, max: 530.3 },
      },
    },
  },
  {
    id: "medium",
    label: "Medium",
    notes: "5,000 notes",
    notesCount: 5000,
    detail: "5,001 files · 1.0 MB generated fixture · Excalidraw plugin",
    measurements: {
      startup: {
        basalt: { min: 286.5, median: 312.5, max: 396.1 },
        obsidian: { min: 1570.1, median: 1584.5, max: 1874.9 },
      },
      index: {
        basalt: { min: 669, median: 746, max: 805 },
        obsidian: { min: 6592.0, median: 6709.4, max: 6798.8 },
      },
      memory: {
        basalt: { min: 479.3, median: 505.3, max: 517.9 },
        obsidian: { min: 647.5, median: 649.8, max: 650.3 },
      },
    },
  },
  {
    id: "large",
    label: "Large",
    notes: "25,039 notes",
    notesCount: 25039,
    detail: "25,042 files · 138.2 MB Markdown · Excalidraw plugin",
    measurements: {
      startup: {
        basalt: { min: 291.9, median: 365.5, max: 623.2 },
        obsidian: { min: 2646.1, median: 2683.6, max: 2905.3 },
      },
      index: {
        basalt: { min: 2595, median: 2728, max: 2980 },
        obsidian: { min: 28852.8, median: 30571.9, max: 30900.7 },
      },
      memory: {
        basalt: { min: 567.2, median: 577.25, max: 589.8 },
        obsidian: { min: 1511.1, median: 1515.1, max: 1518.8 },
      },
    },
  },
];

export const PRIMARY_TIER_ID = "large";
export const PARITY_RATIO_THRESHOLD = 1.1;

export interface EngineBenchmarkRow {
  label: string;
  value: string;
}

export const ENGINE_COLD_ROWS: EngineBenchmarkRow[] = [
  { label: "Parse 25,039 notes + frontmatter", value: "184–234 ms" },
  { label: "Build Tantivy full-text index", value: "950–1,130 ms" },
  { label: "Persist vault database", value: "102–104 ms" },
  { label: "Build 25k-node graph snapshot", value: "32.1–32.6 ms" },
  { label: "Tier-1 boot sync (scan + open)", value: "56.4–57.7 ms" },
  { label: "Vault cache net RSS", value: "19.26–19.70 MB" },
];

export const ENGINE_WARM_ROWS: EngineBenchmarkRow[] = [
  { label: "Hydrate vault from redb", value: "20.5–23.4 ms" },
  { label: "Open 1.59 MB binary note bundle", value: "10.88–10.95 ms" },
  { label: "Scoped search (task-todo:Gym)", value: "2.002–2.007 ms" },
  { label: "DQL table query", value: "4.43 ms" },
  { label: "Task panel query", value: "1.08 ms" },
  { label: "Bases filter + sort", value: "40.76 ms" },
];

export const OPEN_FORMATS = [
  { ext: ".md", label: "Markdown & YAML" },
  { ext: ".excalidraw.md", label: "Excalidraw & Embeds" },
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
  { keys: ["⌘", "⇧", "D"], label: "New Excalidraw" },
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
