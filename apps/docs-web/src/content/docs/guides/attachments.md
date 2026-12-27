---
title: "Attachments"
description: "Attachments are vault files that are not Markdown notes: images, audio, video, PDFs, office documents, HTML widgets and anything else you paste or drop into the vault."
section: guides
archetype: guide
order: 5
group: "Writing & Notes"
---
Basalt stores them as ordinary files next to your notes and links them with embeds such as `![[path/to/file.png]]`.

This page covers how attachments are imported, where they are placed, how they
are named, and how they are previewed and searched.

---

## Adding attachments

Attachments enter the vault through one shared save pipeline, whether they come
from the clipboard, the operating system or a folder drop.

### Pasting into a note

The note editor's paste pipeline handles these content types in priority order:

1. **Image data on the clipboard** — encoded image bytes are saved through the
   attachment pipeline and an embed `![[path]]` is inserted. Multiple images in
   one paste insert multiple embeds. One paste is one undo step.
2. **Copied files (`file://` URIs)** — a file copied from the system file
   manager is copied into the vault through the same pipeline and embedded as
   `![[path]]`. Only regular files up to **256 MiB** are accepted; device nodes,
   directories and oversized files are rejected.
3. **Rich HTML** — the plain-text flavor lands immediately; Basalt converts the
   HTML to Markdown and replaces the provisional text as the same undo step.
   See [Rich paste](#rich-paste) below for lanes and images.
4. **Pasted URLs** — controlled by **Paste URLs as links** (`pastedUrlMode`:
   `always`, `smart`, `never`). In smart mode, a pasted URL can wrap selected
   text as a Markdown link.
5. **Plain text** — inserted with terminal artifacts cleaned. `Cmd/Ctrl+Shift+V`
   runs the format-paste reconstruction pass for flattened Markdown.

The active paste mode (**Settings → Files & links → Default paste mode**) is
`smart`, `keep-formatting` or `plain-text`. When a rich paste is ambiguous
between the two, a small Paste-As chooser appears at the cursor with **Keep
formatting** and **Plain text**; choosing one swaps the just-inserted text.

### Rich paste

Rich HTML goes through the native `basalt-paste` classifier into one of four
lanes:

| Lane | What selects it | What lands in the note |
| :--- | :--- | :--- |
| **Markdown** | Ordinary structured HTML, converted to Markdown | Cleaned Markdown. |
| **Inline HTML** | Static markup Markdown cannot express (for example `details`, `video`, `sup`, inline `svg`) | Sanitized inline HTML inside the note. |
| **SVG asset** | A single root `<svg>` payload | Saved as an `.svg` attachment and embedded with `![[path]]`. |
| **Widget asset** | Executable markup (`<script>` or a layout `<style>`) | Saved as an `.html` attachment and embedded with `![[path]]`; it opens in the sandboxed widget viewer. |

If a widget/SVG artifact cannot be saved, Basalt keeps the converted Markdown
and shows a warning instead of losing the paste. A paste may also carry paste
warnings for images that could not be fetched or widgets that could not be
materialized.

**Provenance:** when **Show paste source** (`pasteShowProvenance`, default on)
is enabled, the paste chooser is labeled with where the content came from —
for example "Pasted from Claude" or "Pasted from a web page" — based on the
source page URL supplied by the browser clipboard.

### Images referenced by pasted HTML

Images inside a pasted HTML fragment are handled after the Markdown lands:

- **Inline `data:` URLs** are decoded locally only for
  `data:image/(png|jpeg|gif|webp|avif);base64,...`, with a **10 MiB** decoded
  cap and magic-byte validation. Everything else under `data:` — SVG, HTML,
  oversized or mismatched bytes — stays a URL and is never written as a vault
  asset.
- **Remote `https://` images** are fetched only when **Fetch images from pasted
  content** (`pasteMediaFetch`, default `All HTTPS hosts`) allows it:
  - **All HTTPS hosts** — fetch every eligible HTTPS image.
  - **AI chats only** — fetch only images from known AI-chat hosts.
  - **Off** — keep every remote URL as written.
- A remote fetch goes through the host media policy: HTTPS allowlist, DNS
  pinning, redirect and response-body limits, a 10 MiB body cap, an 8-second
  deadline and at most four concurrent fetches. A non-allowlisted host is left
  as a pass-through URL; other failures keep the original URL and add a
  warning. Successful images are saved into the attachment folder and rewrite
  the Markdown image target to the vault path.
- Identical content saved into the same destination directory is de-duplicated
  by content hash, so pasting the same image twice reuses the existing file.

### Dropping files

Dropping files onto a Folder View (or a folder card in Folder View) imports
them into that folder: Markdown files become notes, and every other file goes
through the attachment pipeline and is then moved into the target folder. Name
collisions get `-1`, `-2`, … suffixes rather than overwriting. See
[Folder View](/docs/guides/folder-view).

---

## Where attachments are stored

Attachment placement rules live in one typed policy
(`crates/basalt-vault/src/attachment`). Defaults work out of the box, and every
part of the destination and filename can be configured in **Settings → Files &
links**.

### Basic settings

| Setting | Default | Notes |
| :--- | :--- | :--- |
| **Attachment folder path** (`attachmentFolder`) | `_attachments` | Used by the default flat layout and as the `${attachmentfolder}` token. Ignored while an attachment path template is set. |
| **Attachment organization** (`attachmentOrganization`) | `flat` | One of `flat`, `by_note`, `by_date`, `by_type`, `vault_root`, `same_folder`, `subfolder`. Ignored while an attachment path template is set. |
| **Attachment naming** (`attachmentNaming`) | `{original_name}` | One of `{original_name}`, `{note_name}-{n}`, `{date}-{original_name}`. Used when no explicit name template is set. |
| **Attachment path template** (`attachmentPathTemplate`) | empty | Vault-relative folder template. Takes precedence over organization. |
| **Attachment name template** (`attachmentNameTemplate`) | empty | Filename stem template (without extension). Takes precedence over naming. |
| **Attachment date format** (`attachmentDateFormat`) | `YYYYMMDD` | Format used by bare `${date}`. |
| **Rename attachments with note** (`renameAttachmentsWithNote`) | on | Moves owned attachments and updates embeds when their note is renamed or moved. |

### Template tokens

Both templates expand `${token}` placeholders. The same token set works in
the path template, name template and per-note overrides:

| Token | Expands to |
| :--- | :--- |
| `${notepath}` | Vault-relative directory of the owning note |
| `${notename}` | Owning note's filename without extension |
| `${parent}` | Name of the owning note's immediate parent folder |
| `${originalname}` | Incoming filename without extension (sanitized) |
| `${date}` | Current local date formatted with `attachmentDateFormat` |
| `${date:FORMAT}` | Current local date in an explicit format |
| `${md5}` | Content MD5 hash |
| `${extension}` | Resolved file extension without the dot |
| `${filetype}` | Directory bucket: `images`, `video`, `audio`, `documents` or `other` |
| `${attachmentfolder}` | The configured `attachmentFolder` value |

Date formatting supports `YYYY`, `YY`, `MM`, `M`, `DD`, `D`, `HH`, `H`,
`mm`, `m`, `ss`, `s` and `SSS`; wrap literal text in square brackets
(`[literal]`). Unknown `${tokens}`, lone `$` characters and unterminated
placeholders are copied through verbatim.

### Overrides and exclusions

Three hidden settings (edit as JSON in the settings store) refine the policy:

- **`attachmentOverrides`** — an object keyed by vault-relative note or folder
  path. Each value can set `pathTemplate`, `nameTemplate` and `dateFormat`.
  Precedence is: excluded extension → excluded path → exact note override →
  deepest ancestor folder override → global settings.
- **`attachmentExcludePaths`** — folder prefixes whose notes always use the
  global template (overrides skipped).
- **`attachmentExcludeExtensions`** — lowercase extensions (no dot) that always
  keep their original filename under the global path template.

### Collisions, sanitization and extensions

- The extension is taken from **magic bytes first**, then the incoming filename,
  then `bin` if neither identifies it. A JPEG named `photo.png` is saved as a
  JPEG extension.
- Path templates are resolved to vault-relative directories; `..` segments,
  drive letters, UNC prefixes and anything that escapes the vault are rejected.
- Each path segment is sanitized for filesystem safety. Windows reserved names
  (`CON`, `NUL`, `COM1`, …) are prefixed with `attachment-`, and an empty name
  becomes `attachment`.
- Files are reserved atomically with `create_new`; a colliding name gets
  `-1`, `-2`, … appended to the stem instead of overwriting.
- Saving updates the vault asset index and, when a source note is supplied,
  registers the embed against that note.

### Obsidian Attachment Management import

On vault open, if the native `attachmentPathTemplate` and
`attachmentNameTemplate` settings are both unset, Basalt performs a one-time,
read-only import from an Obsidian **Attachment Management** plugin config at
`.obsidian/plugins/attachment-management/data.json`. Once native templates
exist, the import is skipped, which also makes it idempotent.

### Renaming and deleting notes

- With **Rename attachments with note** on, renaming or moving a note moves
  attachments that the note owns when their resolved destination changes, and
  rewrites `![[...]]` embed targets in every note that references a moved
  attachment.
- Deleting notes or folders in the File Explorer checks for attachments that
  would become unreferenced. The confirmation dialog can add a checkbox such as
  **Also delete 3 unreferenced attachments?** with the affected path list. The
  option is off unless you tick it.

---

## Viewing and embedding attachments

### In-app previews

One format table (`crates/basalt-types/src/asset_format.rs`, mirrored into
`packages/utils/src/asset-formats.generated.ts`) is the source of truth for
which extensions open in Basalt and which go to the system handler.

| In-app surface | Extensions |
| :--- | :--- |
| **Images** | `png` `jpg` `jpeg` `jfif` `gif` `webp` `avif` `svg` `bmp` `ico` |
| **Audio** | `mp3` `wav` `ogg` `oga` `flac` `opus` `aac` `m4a` |
| **Video** | `webm` `mp4` `m4v` `mov` `mkv` (H.264/AAC; `.mkv` plays with H.264) |
| **PDF** | `pdf` |
| **HTML widget** | `html` |
| **Note leaves** | `md` `markdown`, `canvas`, `excalidraw` (and `.excalidraw.md`), `kanban` (`.kanban.md`), `base` |

Video playback uses Chromium's codecs: H.264 and AAC decode; HEVC (`hvc1`) in
MP4 does not, so such files show the load-failure fallback with **Open in
system app**.

Everything else is classified **System** and opens in the OS default app:
images such as `tif`, `tiff`, `heic`, `heif`, `jxl`; audio `wma`, `aif`,
`aiff`; video `avi`, `flv`, `wmv`, `ogv`, `3gp`, `mpeg`, `mpg`; and documents
`doc`, `docx`, `xls`, `xlsx`, `ppt`, `pptx`, `rtf`, `odt`, `odp`, `ods`,
`txt`, `csv`. Unknown extensions are also handed to the system.

The asset pane renders images, audio/video controls and PDFs inline. If a format
is not renderable in-app, or decoding fails, it shows **No in-app preview for
…** or **Could not load …** plus an **Open in system app** button.

### HTML widgets

Opening an `.html` attachment mounts a sandboxed widget:

- The host mints an opaque `widget://<id>/index.html` URL (never `asset://`).
- The iframe uses `sandbox="allow-scripts"` (no `allow-same-origin`) and the
  response carries a restrictive widget CSP: inline scripts and styles are
  allowed, images may use `data:`/`blob:`, and network connections are blocked.
  The header reads **HTML · Sandboxed · No network**.
- **Source / Preview** toggles raw file text and the live widget; **Reload**
  remounts the widget. Pressing `Escape` while the frame is focused returns
  focus to the header controls.
- Widgets are self-contained: no vault asset loading or bridge to the app.
  Files over the 5 MiB widget cap are rejected and fall back.

### Images in notes

- Use `![[image.png]]` or Markdown `![alt](image.png)`. Wikilink embeds accept
  a width suffix, for example `![[image.png|320]]`.
- In live preview, arrow keys can focus an image embed; `Space` opens the
  fullscreen lightbox for the focused image, and `Enter` edits its embed fields
  (`url`, `alias`, `width`; `Tab` cycles fields).
- The lightbox carries every image in the note in document order: left/right
  arrows move between images, `+`/`-` zoom, `0` resets, double-click toggles
  zoom, drag pans when zoomed, and the toolbar offers copy image and open in
  default app.
- Clicking an image in the asset pane also opens the fullscreen lightbox.
- `![[document.pdf]]` embeds the PDF viewer; unsupported embeds render as an
  embed chip linking to the file instead of breaking the note.

### Searchable PDFs and Office documents

PDF, `docx`, `pptx`, `xlsx` and `odt` files are indexed for full-text search
and appear in the quick switcher. They do **not** enter the graph or link
suggestions, and they still open through the system handler.

- Text extraction is panic-guarded and capped at **50 MiB** per file. PDFs are
  extracted page by page; Office/ODF files come from their ZIP/XML text.
- Files that are over the cap, malformed, or have no text layer (for example a
  scanned PDF) are skipped rather than failing indexing.
- Page anchors and surfacing extraction skip reasons are not wired into the
  search/reader UI yet, so search does not currently jump to a PDF page.

## Related

- [Editor](/docs/guides/editor) — paste, Markdown rendering and note embeds
- [Links and embeds](/docs/guides/links-and-embeds) — embeds, link resolution and attachments
- [Search](/docs/guides/search) — search across notes, PDFs and Office documents
- [Export & PDF](/docs/guides/export) — PDF export behavior
- [File formats reference](/docs/reference/file-formats) — asset and file format details

