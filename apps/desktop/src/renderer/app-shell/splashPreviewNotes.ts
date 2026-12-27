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

Switch between [[Markdown]] and [[Shortcuts]] in the file explorer on the left, or press \`Ctrl/⌘ + O\` whenever you are ready to open your own folder.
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
