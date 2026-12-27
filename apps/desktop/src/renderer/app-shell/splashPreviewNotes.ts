import type { QueryResult } from "@workspace/editor";

export interface PreviewSampleNote {
  readonly id: string;
  readonly filename: string;
  readonly title: string;
  readonly doc: string;
  /** Substring inside `doc` where the initial caret lands (placed on syntax-bearing text). */
  readonly initialCursorToken: string;
}

export const PREVIEW_SAMPLE_NOTES: readonly PreviewSampleNote[] = [
  {
    id: "welcome",
    filename: "Welcome.md",
    title: "Welcome",
    doc: `# Welcome to Basalt

A calm, local-first workspace for Markdown notes built on plain files and a native Rust index.

Click any line below to inspect live preview — syntax reveals **only at the cursor**.

- Instant search across 25,000+ notes powered by \`redb\`
- Opens existing \`.obsidian\` vaults without modifying them
- [ ] Link connected thoughts with [[Knowledge Graph]]

> Everything you write stays readable Markdown on disk, styled with OKLCH surface tokens and bundled variable typography.

\`\`\`ts
// Zero lock-in: plain files in your own folder.
const workspace = await openVault("~/Notes");
await workspace.search("architecture");
\`\`\`

## Built for Speed

Explore [[Math & Mermaid]], [[Tables]], and [[Dataview]] in the file explorer on the left, or press \`Ctrl/⌘ + O\` whenever you are ready to open your own folder.
`,
    initialCursorToken: "**only at the cursor**",
  },
  {
    id: "markdown",
    filename: "Markdown.md",
    title: "Markdown",
    doc: `# Live Preview & Formatting

Write naturally without splitting your screen. Formatting renders inline while **bold**, *italic*, and \`inline code\` reveal raw tokens at the caret.

## Structure

- Nested task lists track progress cleanly
  - [x] Headings collapse and fold smoothly
  - [ ] Wikilinks jump straight to [[Shortcuts]]
- Blockquotes keep long-form notes airy and scannable

> Good tools disappear while you think.

\`\`\`rust
pub fn index_vault(path: &Path) -> Result<Summary> {
    let db = WorkspaceDb::open(path)?;
    db.sync_markdown_files()
}
\`\`\`
`,
    initialCursorToken: "**bold**",
  },
  {
    id: "math-mermaid",
    filename: "Math & Mermaid.md",
    title: "Math & Mermaid",
    doc: `# Math & Mermaid

Typeset inline LaTeX like $\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}$ or complexity bounds $O(n \\log n)$, display equations, and live theme-adaptive Mermaid diagrams.

## Equations & Matrices

$$
\\begin{aligned}
\\operatorname{Attention}(Q, K, V) &= \\operatorname{softmax}\\!\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right) V \\\\[6pt]
R(\\theta) &= \\begin{bmatrix} \\cos\\theta & -\\sin\\theta \\\\ \\sin\\theta & \\cos\\theta \\end{bmatrix}, \\qquad \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
\\end{aligned}
$$

## Zero-Latency Save & Index Flow

\`\`\`mermaid
sequenceDiagram
  autonumber
  participant E as Editor (CM6)
  participant A as Doc Authority
  participant R as Rust Lane
  participant I as Tantivy + redb

  E->>+A: Keystroke (< 16 ms)
  A-->>E: Instant local buffer update
  A->>+R: Atomic CAS commit
  R->>I: Incremental index delta
  I-->>R: Revision confirmed
  R-->>-A: Clean lease state
  deactivate A
\`\`\`

## Vault Lifecycle

\`\`\`mermaid
stateDiagram-v2
  [*] --> Splash
  Splash --> ActiveVault: Open or Drop Folder
  state ActiveVault {
    [*] --> LivePreview
    LivePreview --> ReadingView: Toggle Mode
    ReadingView --> LivePreview: Edit
  }
  ActiveVault --> FlushBarrier: Switch / Quit
  FlushBarrier --> Splash: Clean Flush
\`\`\`
`,
    initialCursorToken: "$O(n \\log n)$",
  },
  {
    id: "tables",
    filename: "Tables.md",
    title: "Tables",
    doc: `# Tables

GFM tables support left, centered, and right-aligned numeric columns alongside **bold**, *italic*, \`inline code\`, [[Wikilinks]], inline math, and ~~strikethrough~~ right inside cells.

## Performance & Architecture Matrix

| Surface | Target | Engine | Guide | Sync |
| :--- | :---: | :--- | :--- | ---: |
| **Keystroke latency** | $< 16\\text{ ms}$ | \`CodeMirror 6\` | [[Markdown]] | 0 ms |
| **Cold boot TTI** | $< 800\\text{ ms}$ | *Native Rust* + Vite | [[Welcome]] | 120 ms |
| **25k-note search** | $< 150\\text{ ms}$ | \`Tantivy\` + \`redb\` | [[Dataview]] | 42 ms |
| **Diagram render** | Instant | \`Mermaid\` + \`KaTeX\` | [[Math & Mermaid]] | 18 ms |
| **Storage model** | Local \`.md\` | ~~Cloud Lock-In~~ Plain FS | [[Shortcuts]] | 0 ms |

## Block Widget Support

| Construct | Fence / Syntax | Interactive | Theme-Aware |
| :--- | :--- | :---: | :---: |
| LaTeX Math | \`$...$\` and \`$$...$$\` | Yes | Yes |
| Diagrams | \`mermaid\` (sequence, state, flow) | Zoom + Pan | Yes |
| Live Queries | \`dataview\` (\`TABLE\`, \`LIST\`, \`TASK\`) | Clickable Links | Yes |
`,
    initialCursorToken: "GFM tables",
  },
  {
    id: "dataview",
    filename: "Dataview.md",
    title: "Dataview",
    doc: `# Dataview (DQL)

Query notes natively with \`TABLE\`, \`LIST\`, and \`TASK\` blocks — powered by Basalt's Rust index with rich typed cells (links, tags, numbers, dates, and checkboxes).

## TABLE — Workspace Guides

\`\`\`dataview
TABLE area AS "Area", tags AS "Tags", budget_ms AS "Budget (ms)", updated AS "Updated", ready AS "Ready"
FROM "Guides"
SORT budget_ms ASC
\`\`\`

## LIST — Quick Navigation

\`\`\`dataview
LIST
FROM "Guides"
SORT file.name ASC
\`\`\`

## TASK — Open Items

\`\`\`dataview
TASK
FROM "Guides"
WHERE !completed
\`\`\`
`,
    initialCursorToken: "TABLE",
  },
  {
    id: "shortcuts",
    filename: "Shortcuts.md",
    title: "Shortcuts",
    doc: `# Keyboard Flow

Every common action on the welcome screen is reachable without lifting your hands.

## Launcher

- Open folder or Obsidian vault — \`Ctrl/⌘ + O\`
- Create a new local vault — \`Ctrl/⌘ + N\`
- Jump to a recent vault — \`Ctrl/⌘ + 1\` through \`5\`

## Theme Picker

- Filter all themes by name as you type
- Arrow keys preview themes live on this workspace
- \`Enter\` commits your choice; \`Esc\` reverts cleanly

Return to [[Welcome]] whenever you are ready to open a folder.
`,
    initialCursorToken: "`Ctrl/⌘ + 1`",
  },
];

/**
 * Pure in-memory DQL query responder for the vault-free splash preview so
 * TABLE, LIST, and TASK query blocks render real interactive widgets without
 * a VaultRuntime.
 */
export async function runPreviewDqlQuery(query: string): Promise<QueryResult> {
  const head = query.trim().split(/\s+/)[0]?.toUpperCase() ?? "TABLE";

  if (head === "LIST") {
    return {
      columns: [{ name: "File", type: "link" }],
      rows: [
        [{ type: "link", name: "Welcome", path: "Welcome" }],
        [{ type: "link", name: "Markdown", path: "Markdown" }],
        [{ type: "link", name: "Math & Mermaid", path: "Math & Mermaid" }],
        [{ type: "link", name: "Tables", path: "Tables" }],
        [{ type: "link", name: "Shortcuts", path: "Shortcuts" }],
      ],
      total: 5,
    };
  }

  if (head === "TASK") {
    return {
      columns: [
        { name: "File", type: "link" },
        { name: "Task", type: "text" },
      ],
      rows: [
        [
          { type: "link", name: "Welcome", path: "Welcome" },
          { type: "text", value: "Link connected thoughts with Knowledge Graph" },
        ],
        [
          { type: "link", name: "Markdown", path: "Markdown" },
          { type: "text", value: "Wikilinks jump straight to Shortcuts" },
        ],
      ],
      total: 2,
    };
  }

  return {
    columns: [
      { name: "Guide", type: "link" },
      { name: "Area", type: "text" },
      { name: "Tags", type: "list" },
      { name: "Updated", type: "date" },
      { name: "Ready", type: "checkbox" },
    ],
    rows: [
      [
        { type: "link", name: "Welcome", path: "Welcome" },
        { type: "text", value: "Overview" },
        {
          type: "list",
          items: [
            { type: "text", value: "#local-first" },
            { type: "text", value: "#obsidian" },
          ],
        },
        { type: "date", value: "2026-12-27" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Math & Mermaid", path: "Math & Mermaid" },
        { type: "text", value: "Math & Diagrams" },
        {
          type: "list",
          items: [
            { type: "text", value: "#katex" },
            { type: "text", value: "#mermaid" },
          ],
        },
        { type: "date", value: "2026-12-27" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Tables", path: "Tables" },
        { type: "text", value: "Structured Data" },
        {
          type: "list",
          items: [{ type: "text", value: "#gfm" }],
        },
        { type: "date", value: "2026-12-27" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Shortcuts", path: "Shortcuts" },
        { type: "text", value: "Keyboard Flow" },
        {
          type: "list",
          items: [{ type: "text", value: "#keymap" }],
        },
        { type: "date", value: "2026-12-27" },
        { type: "checkbox", value: true },
      ],
    ],
    total: 4,
  };
}
