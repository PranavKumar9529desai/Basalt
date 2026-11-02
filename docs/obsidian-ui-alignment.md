# Obsidian UI Parity & CSS Inspection Guide

> Recipe for inspecting Obsidian's production styles, extracting `app.css`, and resolving UI/editor parity bugs in Basalt.

---

## 1. What is ASAR and Where Obsidian Lives

Obsidian is packaged as an Electron application. Electron bundles the entire frontend application (JavaScript, CSS, fonts, SVG icons) into an **ASAR** (Atom Shell Archive) file — essentially an uncompressed tar-like archive format optimized for fast random reads.

On different operating systems, the archive is located at:

| OS | Default Location |
|---|---|
| **Linux** (AUR / Arch) | `/opt/obsidian/resources/obsidian.asar` |
| **Linux** (Flatpak) | `~/.var/app/md.obsidian.Obsidian/data/.../obsidian.asar` |
| **Linux** (Snap) | `/snap/obsidian/current/resources/obsidian.asar` |
| **macOS** | `/Applications/Obsidian.app/Contents/Resources/obsidian.asar` |
| **Windows** | `%LOCALAPPDATA%\Obsidian\resources\obsidian.asar` |

---

## 2. How to Extract `app.css` with `asar`

You do **not** need to install extra global package managers. `bunx asar` or `npx asar` can inspect and extract files on demand directly into `/tmp`.

### Step 1: List the contents of the ASAR archive
To see what files are bundled inside:
```bash
bunx asar list /opt/obsidian/resources/obsidian.asar | grep -E "\.css|\.js"
```
You will find `app.css` at the archive root.

### Step 2: Extract `app.css` to `/tmp`
To pull out only `app.css` without unpacking the entire multi-megabyte app:
```bash
bunx asar extract-file /opt/obsidian/resources/obsidian.asar app.css /tmp/obsidian-app.css
```
*(Alternative if using npx: `npx @electron/asar extract-file /opt/obsidian/resources/obsidian.asar app.css /tmp/obsidian-app.css`)*

Now you have the full production Obsidian stylesheet (`/tmp/obsidian-app.css`, ~21,000 lines) available for instant search and inspection.

---

## 3. How to Use `app.css` to Diagnose and Fix UI Bugs

Obsidian uses CodeMirror 6 (CM6) for its editor under the selector `.markdown-source-view.mod-cm6`. When a widget, gutter, or layout behavior looks off in Basalt, compare it directly against Obsidian's exact CSS rules.

### Common Search Patterns

1. **CodeMirror Gutters & Folding**:
   ```bash
   grep -n -C 5 "\.cm-gutters" /tmp/obsidian-app.css
   grep -n -C 5 "collapse-indicator" /tmp/obsidian-app.css
   ```
   *Insight discovered*: Obsidian resets `.cm-gutters` to `background-color: transparent !important; border-right: none !important;` and positions fold indicators inside `.cm-line:hover .cm-fold-indicator` rather than relying on a separate permanent gutter bar.

2. **Properties / Frontmatter Block**:
   ```bash
   grep -n -C 5 "metadata-container" /tmp/obsidian-app.css
   grep -n -C 5 "metadata-properties" /tmp/obsidian-app.css
   ```
   *Insight discovered*: Obsidian renders frontmatter headers with `font-size: var(--font-ui-smaller); color: var(--text-muted);` and uses a 14px chevron icon with a 90-degree rotate transform when collapsed.

3. **Code Blocks & Language Badges**:
   ```bash
   grep -n -C 5 "HyperMD-codeblock" /tmp/obsidian-app.css
   grep -n -C 5 "code-block-flair" /tmp/obsidian-app.css
   ```
   *Insight discovered*: Code blocks use `font-family: var(--font-monospace); font-size: var(--code-size); padding: 0 16px;`.

4. **Callouts**:
   ```bash
   grep -n -C 5 "\.callout" /tmp/obsidian-app.css
   ```
   *Insight discovered*: Callouts use `border-left: 4px solid var(--callout-color); background-color: color-mix(in srgb, var(--callout-color) 10%, transparent); border-radius: var(--radius-m);`.

---

## 4. Translating Obsidian Variables to Basalt `--sat-*` Tokens

Obsidian defines CSS custom properties like `--text-normal`, `--background-primary`, and `--interactive-accent`. In Basalt, **all colors MUST use `--sat-*` tokens** per [ADR-001](adr/ui-layout/001-sat-css-theme-tokens.md). Never copy raw hex colors or Obsidian variable names into Basalt.

### Translation Matrix

| Obsidian Token | Basalt Token (`--sat-*`) |
|---|---|
| `--background-primary` | `var(--sat-surface-1)` |
| `--background-secondary` | `var(--sat-surface-2)` |
| `--background-secondary-alt` | `var(--sat-surface-3)` |
| `--background-modifier-border` | `var(--sat-layout-border)` |
| `--background-modifier-border-hover` | `var(--sat-text-muted)` |
| `--text-normal` | `var(--sat-text-primary)` |
| `--text-muted` / `--text-faint` | `var(--sat-text-muted)` |
| `--interactive-accent` | `var(--sat-accent-primary)` |
| `--interactive-accent-hover` | `var(--sat-accent-strong)` |
| `--font-text` / `--font-interface` | `var(--sat-font-sans)` |
| `--font-monospace` | `var(--sat-font-mono)` |
| `--radius-s` (4px) | `var(--sat-radius-sm, 4px)` |
| `--radius-m` (8px) | `var(--sat-radius-md, 6px)` |

For transparent tints (callouts, selection highlights, tag pills), use CSS `color-mix()`:
```css
/* ✅ Obsidian tint translated to Basalt: */
background-color: color-mix(in srgb, var(--sat-accent-primary) 12%, transparent);
```

---

## 5. CodeMirror 6 Specificity Gotchas in Basalt

When styling CM6 elements (like `.cm-scroller`, `.cm-content`, `.cm-line`, `.cm-gutters`), keep these structural constraints in mind:

1. **Theme Precedence**:
   CodeMirror 6 injects its own `<style>` tag dynamically into the `<head>` with auto-generated class names (e.g. `.ͼ1`, `.ͼ2`). Default rules like `&light .cm-gutters { background-color: #f5f5f5 }` have higher specificity than basic global classes. When overriding CM6 defaults from outside `EditorView.theme()`, you must either use `!important` or place the rule inside `packages/editor/src/styling/base.ts`.

2. **Inline Title / Sizer (`ADR-016`) — mirror Obsidian's DOM**:
   Obsidian detaches CM's `.cm-content` and `.cm-gutters` and re-parents them into
   `.cm-sizer > .cm-contentContainer`, placing the inline title (and its metadata
   block) directly in the sizer. That is why title, Properties, and line numbers
   share one left edge while body lines start after the gutter.
   Basalt does the same in `attachScrollHeader` (`packages/editor/src/scroll-header.ts`):
   `.cm-sizer` is centered at the readable width, the title is its first child, and
   `.cm-contentContainer` holds `[gutters, content]` as a row.
   This is only legal because `@codemirror/view` is patched
   (`patches/@codemirror%2Fview@6.39.15.patch`): upstream inserts gutters into
   `scrollDOM` and would throw `NotFoundError` on `setState` once content is nested.
   The patch inserts relative to `contentDOM.parentNode` instead.
   `--sat-gutter-width` is published from a ResizeObserver; the properties block
   breaks out over the gutter column (`margin-inline-start: -gutter-gap`) so it
   aligns with the title.
   Never remove or skip the CM patch while this DOM tree is in place; the
   `gutter-reparent` integration test pins the pair.

3. **Readable Line Length Centering**:
   Obsidian centers its editor content using `max-width: var(--file-line-width, 700px); margin-inline: auto;`.
   In Basalt, both `.cm-scroller-title` and `.cm-content` (and wide elements like `.cm-table-widget`) respect:
   ```css
   max-width: var(--sat-editor-readable-width, 70ch);
   margin-inline: auto;
   ```
   Tables break out to `max-width: 100%` when horizontal space is needed.

---

## 6. Verification Checklist Before Committing

After inspecting and implementing a style or widget change:
1. `bun run lint` — verify 0 errors and no hardcoded color rule violations.
2. `cd apps/desktop && bunx tsc --noEmit` — verify TypeScript types.
3. `bunx vitest run packages/editor/tests/` — verify that widget DOM tests and parsing pass.
4. Test in both **Dark Mode** and **Light Mode** to guarantee `--sat-*` token adaptability.
