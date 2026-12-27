import { SITE } from "./site";

export interface WorkspaceBeat {
  id: string;
  index: string;
  title: string;
  replaces: string[];
  summary: string;
  formatBadge: string;
  filePath: string;
  image: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  docsUrl: string;
  onDiskLabel: string;
  onDiskCode: string;
}

export const WORKSPACE_BEATS: WorkspaceBeat[] = [
  {
    id: "editor",
    index: "01",
    title: "Editor & Properties",
    replaces: ["Editing Toolbar", "Frontmatter patchwork"],
    summary:
      "One CodeMirror 6 renderer powers live preview, reading, source, search preview, and PDF export — with YAML properties, callouts, math, Mermaid, and a floating selection toolbar.",
    formatBadge: ".md + YAML",
    filePath: "Architecture/v5-Wire-Protocol.md",
    image: "/screenshots/workspace.png",
    imageAlt: "Basalt split workspace with frontmatter properties and live preview",
    imageWidth: 1878,
    imageHeight: 1018,
    docsUrl: `${SITE.docsBaseUrl}/docs/intro`,
    onDiskLabel: "Plain Markdown + YAML frontmatter",
    onDiskCode: `---
title: v5 Direct Wire Protocol
status: active
owner: core-runtime
tags:
  - architecture/wire
  - rust/napi
updated: 2026-12-27
---

# v5 Direct Wire Protocol

See [[Columnar VaultTreeIndex]] and [[WorkspaceDb Authority]].

> [!note] Zero mirror stores
> Plain Markdown files on disk remain the canonical source of truth.
> Delete Basalt at any time and every note stays intact.`,
  },
  {
    id: "bases",
    index: "02",
    title: "Bases & DQL",
    replaces: ["Dataview", "Database view plugins"],
    summary:
      "Native .base Table, Cards, List, and Kanban views plus Rust-executed Dataview DQL blocks with source push-down, projection analysis, formulas, summaries, and inline editing.",
    formatBadge: ".base + DQL",
    filePath: "Projects/Roadmap.base",
    image: "/screenshots/bases.png",
    imageAlt: "Basalt Bases table view with properties, filters, and summaries",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/bases`,
    onDiskLabel: "Plain .base config + DQL fence",
    onDiskCode: `filters:
  and:
    - file.hasTag("project")
    - status != "done"
properties:
  status:
    displayName: Status
  priority:
    displayName: Priority
views:
  - type: table
    name: Active Milestones
    order: [file.name, status, priority, due]

# Or inline inside any note:
\`\`\`dataview
TABLE file.folder AS Folder, status AS Status
FROM #project
WHERE status != "done"
SORT file.name
\`\`\``,
  },
  {
    id: "kanban",
    index: "03",
    title: "Kanban & Tasks",
    replaces: ["Kanban plugin", "Tasks plugin"],
    summary:
      "Obsidian-format .kanban.md boards with drag-and-drop and instant Markdown toggle, paired with native task statuses, priorities, recurrence, dependencies, and interactive query blocks.",
    formatBadge: ".kanban.md",
    filePath: "Sprints/Release-v0.9.kanban.md",
    image: "/screenshots/kanban.png",
    imageAlt: "Basalt native Kanban board stored as a plain Markdown file",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/kanban`,
    onDiskLabel: "Obsidian-compatible .kanban.md",
    onDiskCode: `---
kanban-plugin: board
---

## Ready

- [ ] Verify 25k graph force-step archive [[ADR-0148]]
- [ ] Publish Linux AppImage & macOS universal build

## In Progress

- [ ] Audit APCA contrast pairs across 11 OKLCH themes 📅 2026-12-30
- [ ] Run Stage-4 TTI verification suite ⏫

## Done

- [x] Ship columnar BTRE v4 VaultTreeIndex ✅ 2026-12-26`,
  },
  {
    id: "calendar",
    index: "04",
    title: "Full Event Calendar",
    replaces: ["Calendar", "Full Calendar", "Periodic Notes"],
    summary:
      "Month, Week, Day, and Events views with week numbers, drag-and-drop rescheduling, and linked notes — storing ICS-compatible VEVENT metadata directly inside plain Markdown files.",
    formatBadge: "VEVENT in .md",
    filePath: "Calendar/2026-12-28-Release-Cut.md",
    image: "/screenshots/calendar.png",
    imageAlt: "Basalt full event Calendar with Month, Week, Day, and Events views",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/calendar`,
    onDiskLabel: "ICS-compatible VEVENT inside Markdown",
    onDiskCode: `---
title: Release v0.9.0 Tag & Packaging
allDay: false
date: 2026-12-28
startTime: "10:00"
endTime: "11:30"
type: single
completed: false
linkedNote: "[[Release Checklist]]"
---

## Agenda
- Confirm \`bun run verify:release\` green on Linux, macOS, Windows
- Attach signed checksums to GitHub release`,
  },
  {
    id: "search-graph",
    index: "05",
    title: "Search Preview & WebGL2 Graph",
    replaces: ["Enhanced Search plugins", "Tag Wrangler"],
    summary:
      "Tantivy BM25 + Nucleo fuzzy search with a full reading-mode preview pane and cross-leaf hit highlighting, alongside a Rayon + WebGL2 knowledge graph with live tag and property filters.",
    formatBadge: "Tantivy + WebGL2",
    filePath: "Vault Index (Derived — Disposable Cache)",
    image: "/screenshots/search.png",
    imageAlt: "Basalt search modal with query results and a rendered note preview beside them",
    imageWidth: 1502,
    imageHeight: 814,
    docsUrl: `${SITE.docsBaseUrl}/docs/guides/search`,
    onDiskLabel: "Zero lock-in derived cache layout",
    onDiskCode: `# Your vault stays untouched plain files:
vault/
├── Notes/                  # Canonical .md + [[wikilinks]]
├── Diagrams/arch.excalidraw.md
├── Boards/sprint.kanban.md
├── Maps/system.canvas      # JSON Canvas 1.0
├── Views/roadmap.base
└── .basalt/
    └── workspace.redb      # Disposable derived state

# Tantivy BM25 + Nucleo index lives in OS app cache.
# Delete Basalt -> keep 100% of your files.`,
  },
];

export const BUILTIN_EXTRA_FORMATS = [
  { format: ".excalidraw.md", label: "Native Drawing & text indexing" },
  { format: ".canvas", label: "Bidirectional JSON Canvas 1.0" },
  { format: "#tags", label: "Previewed bulk rename/delete with undo" },
  { format: "Folder View", label: "Cards & List layouts with rich previews" },
  { format: "233 Commands", label: "Single typed command palette" },
] as const;

export interface EngineOperation {
  id: "keystroke" | "open-note" | "dql-query" | "graph-step";
  label: string;
  latency: string;
  summary: string;
  activeLayers: number[];
}

export const ENGINE_OPERATIONS: EngineOperation[] = [
  {
    id: "keystroke",
    label: "Keystroke",
    latency: "Target <16 ms",
    summary:
      "Viewport-bounded Lezer parse maps edits through ChangeDesc without re-walking offscreen lines or crossing into React.",
    activeLayers: [0, 1, 3],
  },
  {
    id: "open-note",
    label: "Open Note",
    latency: "10.9 ms (1.59 MB)",
    summary:
      "Binary open_note_bundle streams metadata + raw UTF-8 across the v5 direct wire straight from Rust Moka/disk cache.",
    activeLayers: [0, 1, 2, 3],
  },
  {
    id: "dql-query",
    label: "DQL / Search",
    latency: "≤5 ms scan target",
    summary:
      "Tantivy BM25, Nucleo fuzzy match, and DQL source push-down + top-K heaps run off the UI thread in native Rust.",
    activeLayers: [0, 1, 2],
  },
  {
    id: "graph-step",
    label: "25k Graph Step",
    latency: "13.6–14.0 ms/step",
    summary:
      "Rayon parallelizes 25k-node / ~180k-edge force ticks in the core process while WebGL2 draws frames on the GPU.",
    activeLayers: [0, 1, 2],
  },
];

export interface EngineStratum {
  index: string;
  name: string;
  tag: string;
  detail: string;
  adrLabel: string;
  adrHref: string;
}

export const ENGINE_STRATA: EngineStratum[] = [
  {
    index: "01",
    name: "Renderer · Vanilla TS + Single CM6",
    tag: "Zero first-party React · Zero mirror stores",
    detail:
      "One Lezer grammar and CodeMirror 6 renderer for live, reading, source, search preview, and PDF. Viewport-bounded parsing + cached decorations map ordinary edits via ChangeDesc.",
    adrLabel: "ADR-0122 / 0123",
    adrHref: `${SITE.githubUrl}/blob/main/docs/adr/editor/0123-viewport-bounded-syntax-parse.md`,
  },
  {
    index: "02",
    name: "v5 Direct Binary Wire · Node-API",
    tag: "(coreInstanceId, vaultEpoch) fenced",
    detail:
      "Binary note bundles (open_note_bundle) and columnar BTRE v4 VaultTreeIndex decode directly into typed columns with generation-fenced event ingress.",
    adrLabel: "ADR-0153",
    adrHref: `${SITE.githubUrl}/blob/main/docs/adr/vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md`,
  },
  {
    index: "03",
    name: "19 Native Rust Crates",
    tag: "Tantivy · Nucleo · Rayon · wasmtime",
    detail:
      "Indexing, BM25 + fuzzy search, DQL source push-down with top-K heaps, Bases mutations, task scanning, and 25k-node Rayon graph layout stay completely off the JS UI thread.",
    adrLabel: "ADR-0006 / 0148",
    adrHref: `${SITE.githubUrl}/blob/main/docs/adr/spatial-views/0148-native-graph-session.md`,
  },
  {
    index: "04",
    name: "Plain Disk + redb WorkspaceDb",
    tag: "Canonical write lane · Atomic CAS",
    detail:
      "Plain Markdown files on disk remain source of truth. redb WorkspaceDb persists derived vault state; every note mutation flows through one atomic CAS write lane.",
    adrLabel: "ADR-0152",
    adrHref: `${SITE.githubUrl}/blob/main/docs/adr/cache-storage/0152-workspacedb-persistence-authority.md`,
  },
];

export interface TelemetryEntry {
  surface: string;
  figure: string;
  context: string;
  status: "measured" | "trade" | "target";
}

export const TELEMETRY_LEDGER: TelemetryEntry[] = [
  {
    surface: "Stage-4 Webview TTI (25k notes)",
    figure: "602.8–688.9 ms",
    context:
      "Inside <800 ms target in Stage 4 final run. Latest post-remediation run recorded mixed 680.4–1020.8 ms (one off-workspace vsync wait) — quoted verbatim.",
    status: "measured",
  },
  {
    surface: "Binary note open (open_note_bundle)",
    figure: "10.88–10.95 ms",
    context: "Mean across 1.59 MB binary note payload in the latest 25k archive.",
    status: "measured",
  },
  {
    surface: "VaultTreeIndex decode + install (25k)",
    figure: "51.35–51.94 ms",
    context: "refreshVaultTree() mean; +2.537 MiB post-GC heap delta after one refresh.",
    status: "measured",
  },
  {
    surface: "Graph force step (25k nodes / ~180k edges)",
    figure: "13.57–13.95 ms/step",
    context: "Phase-1 release bench on Rayon core session; ADR-0148 final archive pending.",
    status: "measured",
  },
  {
    surface: "Editor typing (25k vault)",
    figure: "7/9 p95 ↓ · 8/45 trade",
    context:
      "Dispatch p95 improved on 7/9 rows while structural-cost cells rose on 8/45 — recorded honestly as a trade with open gates.",
    status: "trade",
  },
  {
    surface: "DQL engine (25k guide targets)",
    figure: "≤5 ms / ≤4 ms",
    context: "Guide targets: ≤5 ms scan/filter, ≤4 ms sort+limit, ≤15 ms flatten/group.",
    status: "target",
  },
];

export interface WitCapability {
  id: string;
  witInterface: string;
  functions: string[];
  enforcement: string;
  grantedByClipper: boolean;
}

export const WIT_CAPABILITIES: WitCapability[] = [
  {
    id: "vault:read",
    witInterface: "interface vault (read)",
    functions: ["read-note(path)", "list-notes(dir)", "path-exists(path)"],
    enforcement:
      "Host resolves vault-relative paths per call and rejects path traversal outside the active vault root.",
    grantedByClipper: true,
  },
  {
    id: "vault:write",
    witInterface: "interface vault (write)",
    functions: ["write-note(path, content)", "create-note(...)", "rename-note(...)"],
    enforcement:
      "Every plugin write routes through Rust's atomic CAS write lane — never direct std::fs access.",
    grantedByClipper: true,
  },
  {
    id: "storage:kv",
    witInterface: "interface storage",
    functions: ["get(key)", "set(key, value)", "delete(key)", "keys()"],
    enforcement:
      "Host namespaces all KV keys under the plugin's own id; two plugins can never read or collide with each other.",
    grantedByClipper: true,
  },
  {
    id: "net:http",
    witInterface: "interface net",
    functions: ["http-request(url, method, body, headers)"],
    enforcement:
      "Explicitly opt-in and runs off the UI thread. Undeclared guests receive an immediate host capability denial.",
    grantedByClipper: true,
  },
  {
    id: "ui:register",
    witInterface: "interface ui",
    functions: ["register-view(...)", "register-leaf(...)", "register-command(...)"],
    enforcement:
      "Plugin UI renders inside a sandboxed iframe leaf; plugins can only open leaves they registered themselves.",
    grantedByClipper: true,
  },
  {
    id: "editor:cm6",
    witInterface: "interface editor",
    functions: ["register-extension(extension-spec)"],
    enforcement:
      "Declarative specs only — host reconstructs real CM6 extensions; guests never inject arbitrary JS into the editor. Undeclared in Clipper -> fails closed.",
    grantedByClipper: false,
  },
];

export const EXAMPLE_PLUGINS = [
  { name: "Clipper", desc: "Web & YouTube clipping into timestamped notes" },
  { name: "Views", desc: "Custom dock & workspace leaf contributions" },
  { name: "Metrics", desc: "Vault statistics via metadata:read" },
  { name: "Pomodoro", desc: "Status-bar timer + commands" },
] as const;

export interface ThemeMatrixItem {
  id: string;
  label: string;
  mode: "dark" | "light";
  image: string;
}

export const ARCHIVED_THEME_MATRIX: ThemeMatrixItem[] = [
  { id: "dark", label: "Basalt (Dark)", mode: "dark", image: "/theme-matrix/dark.png" },
  { id: "light", label: "Alabaster (Light)", mode: "light", image: "/theme-matrix/light.png" },
  {
    id: "obsidian-baseline-dark",
    label: "Obsidian Baseline",
    mode: "dark",
    image: "/theme-matrix/obsidian-baseline-dark.png",
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    mode: "dark",
    image: "/theme-matrix/catppuccin-mocha.png",
  },
  {
    id: "tokyo-night-light",
    label: "Tokyo Night Light",
    mode: "light",
    image: "/theme-matrix/tokyo-night-light.png",
  },
  { id: "nord", label: "Nord", mode: "dark", image: "/theme-matrix/nord.png" },
  { id: "gruvbox", label: "Gruvbox", mode: "dark", image: "/theme-matrix/gruvbox.png" },
  { id: "osaka-jade", label: "Osaka Jade", mode: "dark", image: "/theme-matrix/osaka-jade.png" },
  { id: "kanagawa", label: "Kanagawa", mode: "dark", image: "/theme-matrix/kanagawa.png" },
  {
    id: "flexoki-light",
    label: "Flexoki Light",
    mode: "light",
    image: "/theme-matrix/flexoki-light.png",
  },
  { id: "ayu-dark", label: "Ayu Dark", mode: "dark", image: "/theme-matrix/ayu-dark.png" },
  {
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    mode: "light",
    image: "/theme-matrix/catppuccin-latte.png",
  },
  {
    id: "everforest-light",
    label: "Everforest Light",
    mode: "light",
    image: "/theme-matrix/everforest-light.png",
  },
  {
    id: "horizon-dark",
    label: "Horizon Dark",
    mode: "dark",
    image: "/theme-matrix/horizon-dark.png",
  },
  {
    id: "matte-black",
    label: "Matte Black",
    mode: "dark",
    image: "/theme-matrix/matte-black.png",
  },
  { id: "monokai", label: "Monokai", mode: "dark", image: "/theme-matrix/monokai.png" },
  {
    id: "obsidian-things-dark",
    label: "Obsidian Things",
    mode: "dark",
    image: "/theme-matrix/obsidian-things-dark.png",
  },
  { id: "ristretto", label: "Ristretto", mode: "dark", image: "/theme-matrix/ristretto.png" },
  {
    id: "solarized-dark",
    label: "Solarized Dark",
    mode: "dark",
    image: "/theme-matrix/solarized-dark.png",
  },
  {
    id: "gruvbox-light",
    label: "Gruvbox Light",
    mode: "light",
    image: "/theme-matrix/gruvbox-light.png",
  },
];

export const QUICK_SHORTCUTS = [
  { keys: ["Cmd/Ctrl", "O"], label: "Quick Switcher" },
  { keys: ["Cmd/Ctrl", "P"], label: "233-Command Palette" },
  { keys: ["Cmd/Ctrl", "Shift", "F"], label: "Search with Preview" },
  { keys: ["Cmd/Ctrl", "Shift", "D"], label: "New Drawing" },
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
