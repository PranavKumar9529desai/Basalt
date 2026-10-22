# ADR-082: Document Entry Routing — Non-Documents Never Open in a Document Leaf

**Decision (TL;DR):** Rust answers two content facts for a vault path: its document surface (a closed `DocumentKind`, or `None`) and whether its bytes are text or binary (`ContentKind`). The view registry answers which view owns an extension, with declared priority. One dispatch (`openNote` → `routeEntry`) sends every open to exactly one outcome: a registered view, or the OS default app (`open_in_system`). No path defaults to markdown.

**Status:** Accepted (2026-10-21). Overrides ADR-044 §2.1 rule 5 and §2.3 step 4. Supersedes the `Custom(String)` arm of ADR-049 for `LeafKind`.
**Date:** 2026-10-21
**Extends:** ADR-044 (leaf-kind resolution), ADR-011 (registry-driven workbench), ADR-039 (drawing), ADR-042 (kanban), ADR-051 (calendar)
**Sources:** Obsidian (extension routing to the OS for unsupported types), VS Code (language registry, content detection only for ambiguous files), GitHub Linguist (single decision table, strict priority)

---

## 1. Context

Clicking an image in the File Explorer opened a tab titled with the file name, a markdown editor mounted, and the status `Open error: only .md, .canvas and .excalidraw files are supported`. The same happened for `.pdf`, `.docx`, `.json`, `.txt`.

Causes, all structural:

- `classify_leaf` returned a non-optional `LeafKind` whose catch-all was `Markdown` (ADR-044 §2.1 rule 5).
- The resolver's miss path returned `"markdown"` (ADR-044 §2.3 step 4).
- Tab-open and restore paths defaulted to markdown.
- There was no OS-handoff seam; `AssetsBrowser` invoked `open_vault_path`, which did not exist.

## 2. Decision

### 2.1 Rust: two content facts, closed vocabulary

- `DocumentKind` (basalt-types): closed `Markdown | Drawing | Canvas | Kanban | Calendar`. No `Custom` arm.
- `classify_document(path, content) -> Option<DocumentKind>` (basalt-vault): `None` for any path without a document surface. There is no markdown catch-all.
- `ContentKind` (`Text | Binary`) and `sniff_content(bytes)`: NUL byte ⇒ binary; otherwise UTF-8 valid after tolerating a truncated trailing multibyte sequence.
- `EntryFacts { document: Option<DocumentKind>, content: ContentKind }`, returned by the `classify_entry` command.
- For `.md`-suffixed paths, facts come from the full bytes. Binary or non-UTF-8 content yields `document: None`, so a binary `foo.md` or `x.kanban.md` never reaches the markdown or kanban leaf.
- Tree binary codec keeps the format version. Tags 0–5 map to the five kinds; any other tag decodes to `None`.

### 2.2 Frontend: registry answers ownership, dispatch answers routing

- `resolve(path, facts, associations)` in the view registry picks the owning view. A user association (`fileAssociations`, priority `option`) wins first. Among extension claims, the higher declared priority wins: plugin `default` overrides core `builtin` (ADR-049 plugin override model).
- `routeEntry(path, treeNodes)` maps facts to a `Route`: `{ kind: "view", type }` or `{ kind: "system" }`. `view://<type>` addresses a view directly.
- `openNote` performs facts → route → view-in-tab or `openInSystem(path)`. Tree click, graph, and benchmarks all go through it. It returns the tab id, or `null` for OS opens.
- Indexed `leafKind` is trusted only for paths that pass `isNotePath`. Otherwise the backend is asked.
- The asset leaf claims the extensions whose surface is `in-app` in the asset
  format capability table (ADR-084). PDF stays out until Phase 2 of
  `docs/asset-formats-plan.md` verifies the PDFium viewer over `asset://`.
  **Superseded text:** this line previously referenced `MEDIA_EXTENSION_GROUPS`,
  a second extension list in `packages/ui` that claimed formats the renderer
  cannot decode (H.264/AAC MP4, MKV, TIFF). That list no longer exists.

### 2.3 OS handoff is confined, and refuses executables

`open_in_system(path)` is the only OS seam. It:

- resolves the path inside the vault root (existing `resolve_vault_path`);
- refuses executable-capable extensions (`app, appimage, bat, cmd, com, desktop, exe, htm, html, jar, js, lnk, msi, ps1, scr, sh, vbs`) with `AppError::Validation`, case-insensitively;
- rejects non-UTF-8 paths rather than lossy conversion.

A vault can be synced or shared. Handing a `.sh` or `.html` to the OS default handler runs code, so refusal is the default and not a confirm dialog.

### 2.4 Save path verifies content

Drawing save decides by path for new files only. For an existing file it requires the drawing marker in the content. A prose `foo.excalidraw.md` is never overwritten by a drawing save.

### 2.5 Error categories

I/O errors convert via `From` into `AppError::Io`. Refusals are `Validation`. A read failure in `classify_entry` is an error, not `document: None`. Reporting `None` would send a missing file to the OS opener.

## 3. What does NOT change

- Leaf rendering stays registry-driven (ADR-011).
- Tree fast scan still sets `leaf_kind` only for deterministic non-`.md` extension contracts.
- The redb cache (ADR-052) and two-tier boot are unchanged.

## 4. Consequences

- Non-documents open in the OS or the asset leaf. They never open in markdown.
- ADR-049 plugin-registered `LeafKind::Custom` is removed. Plugin leaves register through the view registry, not through `DocumentKind`.
- Persisted tabs of non-documents are re-homed on restore rather than restored as markdown.
- Persisted cache rows with an unknown document string decode to `None` (field-level), not a cache failure.

## 5. Testing

- Rust: binary `foo.md`, binary `x.kanban.md`, invalid UTF-8 `.md`, prose `x.excalidraw.md` (markdown, not drawing), executable refusal case-insensitive, media and PDF not refused, drawing save guard on prose `.excalidraw.md` and new `.excalidraw/.drawing.md`.
- Frontend: registry priority cases, `routeEntry` for each facts shape, restore re-homing.
- Manual smoke: image, PDF, JSON, prose `.excalidraw.md`, renamed kanban, wikilink to an image.
