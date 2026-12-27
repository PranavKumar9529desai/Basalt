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

export const WORKSPACE_FEATURES: WorkspaceFeature[] = [
  {
    id: "write",
    label: "Write",
    headline: "Distraction-free Markdown with structured properties.",
    description:
      "Live preview, split panes, YAML frontmatter, callouts, math, Mermaid diagrams, and a quiet selection toolbar — all built on one fast editor.",
    replaces: "Editing Toolbar & Frontmatter plugins",
    filePath: "Essays/Field Notes on Local-First Software.md",
    image: "/screenshots/workspace.png",
    imageAlt: "Basalt split workspace with structured properties and live Markdown editing",
    docsUrl: `${SITE.docsBaseUrl}/docs/intro`,
    onDiskCode: `---
title: Field Notes on Local-First Software
status: writing
area: Craft
tags:
  - writing
  - local-first
updated: 2026-12-28
---

# Field Notes on Local-First Software

Good tools disappear once your hands hit the keyboard.
See [[Designing Calm Tools]] and [[Reading Atlas]].

> [!note] Plain files outlive apps
> Every note stays standard Markdown on disk —
> open the same folder in any editor, anytime.`,
  },
  {
    id: "bases",
    label: "Bases",
    headline: "Tables, cards, and queries directly over your notes.",
    description:
      "Turn any folder or tag into a live table, list, card grid, or board with inline editing, filters, formulas, and Dataview-compatible DQL.",
    replaces: "Dataview & database plugins",
    filePath: "Projects/Roadmap.base",
    image: "/screenshots/bases.png",
    imageAlt: "Basalt Bases table view querying plain Markdown notes and YAML properties",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/bases`,
    onDiskCode: `filters:
  and:
    - status != "archived"
properties:
  status:
    displayName: Status
  area:
    displayName: Area
  progress:
    displayName: Progress
views:
  - type: table
    name: Active Work
    order: [file.name, status, area, priority, progress]`,
  },
  {
    id: "kanban",
    label: "Kanban",
    headline: "Visual boards that stay plain Markdown files.",
    description:
      "Drag cards across columns, link directly to notes, track due dates and task status, or flip straight to raw Markdown in one keystroke.",
    replaces: "Kanban & Tasks plugins",
    filePath: "Boards/Studio Sprint.kanban.md",
    image: "/screenshots/kanban.png",
    imageAlt: "Basalt native Kanban board stored as a plain Markdown file",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/kanban`,
    onDiskCode: `---
kanban-plugin: board
---

## Up Next

- [ ] Finish [[Reading Atlas]] synthesis
- [ ] Review [[Autumn Studio Notes]]

## In Progress

- [ ] Polish [[Field Notes on Local-First Software]] 📅 2026-12-30
- [ ] Finalize [[Theme Palette Study]]

## Shipped

- [x] Ship [[Keyboard Navigation]] shortcuts ✅ 2026-12-27`,
  },
  {
    id: "calendar",
    label: "Calendar",
    headline: "Schedule events without leaving your vault.",
    description:
      "Month, week, day, and agenda views with drag-and-drop rescheduling and linked daily notes — stored as standard Markdown events on disk.",
    replaces: "Calendar, Full Calendar & Periodic Notes",
    filePath: "Calendar/Studio Schedule.calendar.md",
    image: "/screenshots/calendar.png",
    imageAlt: "Basalt built-in calendar view showing scheduled events linked to notes",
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
    id: "search",
    label: "Search",
    headline: "Find any sentence across 25,000 notes instantly.",
    description:
      "Full-text and fuzzy search paired with a live reading preview and highlighted matches — jump straight to the exact line without losing flow.",
    replaces: "Enhanced Search & Tag Wrangler",
    filePath: "Your Vault / Full-Text Search",
    image: "/screenshots/search.png",
    imageAlt: "Basalt instant search with live reading preview pane",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/search`,
    onDiskCode: `# Plain files on disk. Disposable local index.
vault/
├── Welcome.md
├── Essays/
│   ├── Field Notes on Local-First Software.md
│   └── Designing Calm Tools.md
├── Projects/
│   └── Roadmap.base
├── Boards/
│   └── Studio Sprint.kanban.md
└── Calendar/
    └── 2026-12-28-Design-Critique.md`,
  },
  {
    id: "graph",
    label: "Graph",
    headline: "Explore your thinking at full GPU speed.",
    description:
      "Global and local knowledge graphs powered by native force simulation and WebGL2 — filter by tags, folders, or properties without frame drops.",
    replaces: "Heavy graph & visualization plugins",
    filePath: "Your Vault / Knowledge Graph",
    image: "/screenshots/graph.png",
    imageAlt: "Basalt WebGL2 knowledge graph displaying linked notes and clusters",
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/graph`,
    onDiskCode: `# Links come straight from your [[wikilinks]] and #tags
[[Welcome]]
  ├── [[Field Notes on Local-First Software]]  #writing #local-first
  ├── [[Designing Calm Tools]]                 #design #craft
  ├── [[Reading Atlas]]                        #research
  └── [[Keyboard Navigation]]                  #design #shortcuts`,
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
    label: "Cold note open",
    detail: "Measured on 25,000-note vaults using a native Rust core instead of JS plugins.",
  },
  {
    value: "0",
    label: "Lock-in or accounts",
    detail: "Open your Obsidian folder directly. Delete Basalt anytime and keep every byte.",
  },
];

export const OPEN_FORMATS = [
  { ext: ".md", label: "Markdown & YAML" },
  { ext: ".base", label: "Live Databases" },
  { ext: ".kanban.md", label: "Kanban Boards" },
  { ext: ".canvas", label: "JSON Canvas 1.0" },
  { ext: ".excalidraw.md", label: "Hand-drawn Sketches" },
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
