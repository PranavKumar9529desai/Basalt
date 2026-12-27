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

Typeset LaTeX inline like $E = mc^2$ or as full display equations, alongside live Mermaid diagrams that adapt automatically to your active theme.

## Scaled Dot-Product Attention

$$
\\operatorname{Attention}(Q, K, V) = \\operatorname{softmax}\\!\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right) V
$$

## Local-First Pipeline

\`\`\`mermaid
flowchart LR
  A[Markdown Files] --> B[Rust Index]
  B --> C[Live Preview]
  B --> D[Tantivy Search]
\`\`\`
`,
    initialCursorToken: "$E = mc^2$",
  },
  {
    id: "tables",
    filename: "Tables.md",
    title: "Tables",
    doc: `# Tables

Plain GFM Markdown tables render as crisp, theme-aware grids in live preview — click any cell to inspect or edit the underlying Markdown.

## Performance Targets

| Surface | Target | Engine | Status |
| --- | --- | --- | --- |
| Keystroke latency | < 16 ms | CodeMirror 6 | Active |
| Cold boot TTI | < 800 ms | Native Rust + Vite | Active |
| 25k-note search | < 150 ms | Tantivy + redb | Active |
| Theme switching | Instant | OKLCH tokens | Active |

## Supported Formats

| Format | Storage | Compatibility |
| --- | --- | --- |
| Notes | Plain \`.md\` files | 100% Obsidian |
| Diagrams | Fenced \`mermaid\` | Standard syntax |
| Queries | Fenced \`dataview\` | Live DQL engine |
`,
    initialCursorToken: "GFM Markdown",
  },
  {
    id: "dataview",
    filename: "Dataview.md",
    title: "Dataview",
    doc: `# Dataview (DQL)

Query your vault live with Dataview Query Language — powered natively by Basalt's Rust index with zero plugin overhead.

## Workspace Guides

\`\`\`dataview
TABLE area AS "Area", engine AS "Engine", ready AS "Ready"
FROM "Guides"
SORT file.name ASC
\`\`\`

Click any guide link in the table above to jump straight to that preview note.
`,
    initialCursorToken: "Dataview Query Language",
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
 * Dataview query blocks render real interactive tables without a VaultRuntime.
 */
export async function runPreviewDqlQuery(_query: string): Promise<QueryResult> {
  return {
    columns: [
      { name: "Guide", type: "link" },
      { name: "Area", type: "text" },
      { name: "Engine", type: "text" },
      { name: "Ready", type: "checkbox" },
    ],
    rows: [
      [
        { type: "link", name: "Welcome", path: "Welcome" },
        { type: "text", value: "Overview" },
        { type: "text", value: "CodeMirror 6" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Math & Mermaid", path: "Math & Mermaid" },
        { type: "text", value: "Math & Diagrams" },
        { type: "text", value: "KaTeX + Mermaid" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Tables", path: "Tables" },
        { type: "text", value: "Structured Data" },
        { type: "text", value: "GFM Table Widget" },
        { type: "checkbox", value: true },
      ],
      [
        { type: "link", name: "Shortcuts", path: "Shortcuts" },
        { type: "text", value: "Keyboard Flow" },
        { type: "text", value: "Host Keymap" },
        { type: "checkbox", value: true },
      ],
    ],
    total: 4,
  };
}
