---
title: "Links and Embeds"
description: "Links connect notes, headings, blocks, and folders across the vault. Embeds transclude note content or render vault media inline."
section: guides
archetype: guide
order: 3
group: "Writing & Notes"
---
Embeds transclude note content or render vault media inline. Both share the same canonical link resolution in Rust, so the editor, reading view, search, backlinks, and renames agree on what a link points to.

---

## Wikilinks

Write internal links with double brackets:

| Syntax | Points to |
| :--- | :--- |
| `[[Note]]` | A note by name or path |
| `[[folder/Note\|Alias]]` | A note with display text after `\|` |
| `[[Note#Heading]]` | A heading inside the note |
| `[[Note#^block-id]]` | A block marked with a trailing `^block-id` on its line |
| `[[#Heading]]` | A heading in the same note (scrolls locally) |
| `![[Note]]` | An embed/transclusion rather than a link |

Typing `[[` opens the target picker; `|` enters the alias stage. Prefixing a
wikilink with `!` embeds it.

### Resolution rules

- Target matching is case-insensitive and Unicode-normalized; your typed
  spelling and alias remain as written.
- Resolution ranks an exact path, then path without extension, note name,
  name without extension, path stem, name stem, and finally path tail matches.
  More specific paths win over an ambiguous bare name.
- A leading `/` resolves from the vault root. `./` and `../` resolve relative
  to the current note.
- A trailing `/` links to a folder.
- An empty path with a subpath (`[[#Heading]]`) stays in the same note and
  reveals the heading or block with a brief highlight. An unresolved subpath
  falls back to the top of the note.
- Compound suffixes such as `.excalidraw` and `.excalidraw.md` are treated as
  the same leaf identity.

Markdown links also work: `[Target](/docs/guides/Note#Heading)` is indexed as an
internal link, and `http(s)://` links open in the system browser.

## Link Navigation

- Clicking a resolved link opens it in the current tab. `Cmd/Ctrl`-click opens
  a new tab, `Cmd/Ctrl+Alt`-click opens a split, and middle-click opens a new
  tab.
- Hovering an internal link shows a reading-mode preview of its target; `Esc`
  dismisses it.
- The context menu and command palette offer **Follow link under cursor**
  (`Alt+Enter`), **Open link under cursor in new tab** (`Cmd/Ctrl+Shift+Enter`),
  and **Open link under cursor in new split** (`Cmd/Ctrl+Alt+Enter`).
- **Add link** (`Cmd/Ctrl+L`, also `Cmd/Ctrl+K` in the editor) wraps the
  selection as a wikilink. **Add external link** (`Cmd/Ctrl+Shift+L`) inserts a
  Markdown link.

### Completion and creating notes

- Typing `[[` opens the link target picker from the vault's link index. It
  lists notes (`.md`/`.markdown` without extension), folders with a trailing
  `/`, and vault assets with their extension. Ambiguous notes show their full
  path.
- After a target, `#` completes headings and `^` completes block IDs in that
  note. `Tab` advances from target to subpath to alias; `|` jumps to the alias
  field; `Esc` closes the picker. Accepting a completion is one undo step, and
  an existing closing `]]` is reused rather than doubled.
- Typing `#` in ordinary note text suggests vault tags.
- When no target matches, the picker offers a **Create link** row. Unresolved
  links in the **Outgoing links** panel also create their target when clicked.
  New notes follow **Default location for new notes** (`Vault root`, `Same
  folder as current note`, or `Specified folder`) and open in edit mode.

### Renaming and moving notes

Renaming a note (`F2` or the rename command) validates the name and collision
rules, moves the file, and rewrites wikilinks in every backlinking note and
self-links in the renamed note, plus matching relative Markdown links. Open
workspace tabs repoint to the new path, and vault metadata refreshes.
`Rename attachments with note` (on by default) controls automatic attachment
renaming when their parent note is renamed or moved.

---

## Backlinks and Outgoing Links

Both panels live in the right dock and are opened with **Backlinks**
(`dock:open-backlinks`) and **Outgoing links** (`dock:open-outgoing-links`).
They pull on visibility and refresh on vault and link changes.

- **Backlinks** lists notes that link to the active note with matching
  context. Clicking a backlink opens the source note at the matching line.
  Toggle **Unlinked mentions** to scan the vault for mentions of the note title
  that are not linked yet; **Link mention** inserts the wikilink.
- **Outgoing links** lists the active note's resolved and unresolved targets.
  Clicking a resolved target opens it at the subpath; clicking an unresolved
  target creates and opens the note. The panel also lists unlinked mentions —
  plain-text occurrences in the active note that name another note — and can
  convert a match into a link to the chosen candidate file.
- **Pinning** a panel leaf freezes its target note so navigation elsewhere
  does not change the panel. Unpinned panels follow the active note.

---

## Note Embeds

Write `![[...]]` with a note target to transclude its content:

- `![[Note]]` embeds the note body without its frontmatter.
- `![[Note#Heading]]` embeds that section.
- `![[Note#^block-id]]` embeds that block.
- `![[Note#[^footnote]]]` embeds a footnote definition.

Embedded notes render on a read-only reading surface: links remain clickable,
DQL blocks execute, tasks render, media resolves, and nested embeds appear
within the depth limit. The editor keeps embedded bodies in sync with the
source note's buffer and disk changes.

Nested note embeds are allowed up to **3 levels**. Cycles, depth-limit hits,
missing notes, and missing sections render fallback cards (**Embed cycle**,
**Embed depth limit**, **Note not found**, **Section not found**) rather than
looping or failing open. Whole-note embeds collapse into a titled card with an
**Open** button; while editing, placing the caret on the embed line reveals
the raw `![[…]]` source beside the rendered preview. Live editors mount embed
bodies only when they enter the viewport.

## Media, Drawings, and Other Embeds

- **Local images:** `![[image.png]]`, `![alt](path/to/image.png)`, or sized
  embeds such as `![[image.png|400x300]]`.
- **Audio, video, and PDF:** local vault targets render with native embed
  widgets.
- **Drawings:** `![[drawing.excalidraw]]` shows a theme-matched preview of the
  drawing; see [Drawing](/docs/guides/drawing).
- **HTML widgets:** `![[widget.html|Title]]` renders a one-row HTML card with
  an **Open** button; opening it hands the `.html` asset to the sandboxed
  widget view.
- **Remote images:** `![alt](https://…)` renders a remote-image chip instead of
  loading the image into the note, because remote image URLs are not fetched
  by the editor (CSP). The chip keeps the URL so you can open it.
- **Unresolved or unsupported targets:** `![[target]]` renders a typed embed
  chip with an icon instead of a broken embed.

### Attachments

Images and files pasted or dropped into a note are saved into the vault:

- **Attachment folder path** defaults to `_attachments` (ignored when a path
  template is set).
- **Attachment organization** controls placement: `Flat` (default), `By note`,
  `By date`, `By type`, `Vault root`, `Same folder as note`, or `Subfolder
  under note's folder`.
- **Attachment path template** and **Attachment name template** accept the
  tokens `${notepath}`, `${notename}`, `${parent}`, `${originalname}`,
  `${date}`, `${date:FORMAT}`, `${md5}`, `${extension}`, `${filetype}`, and
  `${attachmentfolder}`. Name collisions get `-1`, `-2`, … suffixes.
- **Attachment naming** selects built-in name patterns (`Original file name`,
  `Note name with counter`, `Date and original name`).
- **Rename attachments with note** (default on) moves/renames attachments when
  their note is renamed.

## Related

- [Editor](/docs/guides/editor) — editing modes, wikilink completion and embeds
- [Properties](/docs/guides/properties) — frontmatter Properties and inline fields
- [Attachments](/docs/guides/attachments) — attachment handling, previews and search
- [Search](/docs/guides/search) — full-text search and Quick Switcher navigation
- [Drawing](/docs/guides/drawing) — drawing embeds and transclusion
- [Graph view](/docs/guides/graph) — visualize links across the vault
- [Link resolution source](https://github.com/PranavKumar9529desai/Basalt/blob/main/crates/basalt-types/src/link_key.rs) — canonical link identity

