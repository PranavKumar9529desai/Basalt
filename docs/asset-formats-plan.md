# Asset format coverage plan

> **Status: implemented.** Phases 0–2 landed; Phase 3 extraction is already in
> the indexer, with page anchors still open. The earlier pre-Electron
> measurements below are kept as the historical trigger, with the Electron
> re-measurement called out where the surface changed.
> Related: ADR-082 (document entry routing), ADR-027 (embed rendering),
> ADR-084 (capability table), ADR-091 (Electron runtime).

### Progress

- **Phase 0 — landed.** `crates/basalt-types/src/asset_format.rs` is the one
  table; `asset_index/file_type.rs` and `commands/assets/infer.rs` delegate to it
  (magic-byte sniffing extended to FLAC/Ogg/TIFF/AVIF/HEIC brands, so pasted
  assets stop becoming `.bin`); the TS copy is generated (`gen-asset-formats` +
  `bun run check:asset-formats`); `media.ts` exposes `classifyMediaExtension` /
  `assetSurface` / `isInAppAsset`. ADR-084 records the decision.
- **Phase 1 — landed.** `AssetViewer` renders an unsupported/failed panel with an
  "Open in system app" action (`ViewServices.openInSystem`); `resolveAsset` returns
  a URL only for `in-app` formats, so non-`in-app` media such as `![[clip.avi]]`
  falls back to the embed chip instead of a black player, and canvas nodes stop
  showing dead media frames.
- **Phase 2 — landed.** `pdf` is `in-app` in the table and `AssetViewer` renders
  it in an `<iframe>` (Chromium's built-in PDFium viewer). The table row is the
  switch: if a PDF shows up blank in the leaf, revert `pdf` to `System`.
- **Phase 3 — extraction landed; page anchors open.** `crates/basalt-doc-text/`
  (pure-Rust `pdf-extract` + ZIP/XML office extraction, 50 MiB cap; panic
  containment is covered in §Known gaps) is wired into
  `basalt-vault/src/indexer.rs` and `core/indexing.rs` via `is_searchable_path`
  (ticket T5-omnisearch-pdf). What remains is page-level anchors and surfacing
  truncation — not extraction.

## Context

Basalt ships three extension tables that disagree with each other and with the
engine:

| Location                                           | Role                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `crates/basalt-vault/src/asset_index/file_type.rs` | `infer_file_type_by_ext`, `infer_mime_type` — index facts                            |
| `packages/ui/src/lib/media.ts`                     | `MEDIA_EXTENSION_GROUPS` → `ASSET_VIEW_EXTENSIONS` — the only list that opens in-app |
| `crates/basalt-napi/src/commands/assets/infer.rs`  | save-side extension inference, consumed by `save/pipeline.rs:44`                     |

The original decision was made on the pre-Electron Chromium runtime (ADR-053). The trigger and the
current Electron 45 / Chromium 156 state:

1. **The pre-Electron Chromium host could not decode H.264/AAC.** The pre-Electron Chromium distribution was the
   open-source-codec flavor (the pre-Electron cache →
   `"type": "minimal"`), and the webview library contained VP9/AV1/FLAC/Opus decoder
   identifiers with **zero** H.264/AAC ones. That is no longer the runtime:
   Electron's Chromium ships H.264/AAC, so `mp4`/`mov`/`m4v`/`m4a`/`aac` and
   H.264-in-Matroska (`.mkv`) are now `in-app`. HEVC (`hvc1`) is still absent.
2. **PDFium ships with Chromium.** Electron's Chromium contains the PDF viewer
   extension, so `pdf` moves to `in-app` once the asset leaf mounts it in an
   `<iframe>`.

Also: `save/pipeline.rs` prefers magic bytes over the filename, then a 14-entry
whitelist, then `"bin"` — so pasting `.avif`, `.tiff`, `.flac` or `.m4a` writes
`_attachments/*.bin`, which no view claims. That is one cause of
"the asset is there but not browsable".

**Decision summary.** One capability table becomes the single source of truth;
every format is either `in-app` or `system`, and `system` is a first-class,
non-shameful outcome with a visible affordance. PDF moves to `in-app`.
PDF text moves into search (a real Obsidian differentiator). No video/audio
codec project; the remaining `system` containers (`.avi`/`.flv`/`.wmv`/
`.tiff`/`.heic`/`.jxl`) need decoders, not a different Chromium build.

## Non-goals

- Building a custom codec-enabled Chromium/Electron bundle for the remaining
  `system` containers. Electron already ships H.264/AAC; what is left needs
  per-format decoders (bundled ffmpeg or Rust crates), deferred in §Deferred.
- HEIC/HEIF in-app (`libheif` = LGPL + HEVC patent pool). OS handoff, same as Obsidian.
- In-app Office documents.
- Making `.avi`/`.flv`/`.wmv` playable ever.
- Rewriting the save/naming policy (`NATIVE_ATTACHMENT_POLICY_PLAN.md` owns that).

---

## Known gaps

### `pdf-extract` panics — **fixed**

Upstream treats malformed input as a panic condition rather than an error (58
panic issues; #125 is titled _"Panic as a feature instead"_; #147 is specifically
_"panic … when running multithreaded"_), and our own ZIP reader in `office.rs`
indexed raw bytes. Extraction runs inside `par_iter()` in
`basalt-vault/src/indexer.rs`, so an unwind took down the whole indexing batch,
not one document.

`crates/basalt-doc-text` now guarantees the opposite, with tests:

| Contract                  | Implementation                                                                                                                                                                                              | Test                                                                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Never unwinds             | every parser call goes through `guarded(...)` → `catch_unwind(AssertUnwindSafe(..))`, panic becomes `SkipReason::Malformed` with the panic message                                                          | `guard_turns_a_panic_into_data`, `malformed_pdfs_never_unwind_the_caller`, `truncated_office_zip_is_skipped_not_panicked` |
| Per-page text             | `extract_text_from_mem_by_pages` → `ExtractedDoc { pages }`, `joined_text()` keeps the indexed body byte-identical                                                                                          | `pages_stay_separate_instead_of_collapsing_into_one_string`                                                               |
| Nothing vanishes silently | `ExtractOutcome::{Extracted, Skipped{reason, detail}, Unsupported}`; `prepare_note_batch` returns `PreparedBatch { notes, unreadable }` and prints one `[index] skipped <path>: <reason>` line per document | `test_prepare_note_batch_reports_unreadable_documents_without_dropping_them`                                              |

A skipped document is still **indexed** (empty body) — it stays searchable by
name and visible in the graph; only its text is missing, and now that fact is
reported rather than implied.

### Still open

- **Reporting is stderr + data, not UI.** `PreparedBatch::unreadable` is returned
  so the indexing toast can show "N documents couldn't be read"; wiring that
  through `IndexingCompletePayload` → store → hook → `IndexingToast` is a separate
  small frontend slice, deliberately not bundled with the parser fix.
- **Partial documents are indistinguishable from short ones.** Upstream's
  `…_by_pages` stops at the first unreadable page and reports no error, so a
  mid-document failure yields fewer pages than the file has.
- **Recall on hard PDFs** (CID/CMap fonts, tiny text, multi-column order) is
  still ~8 points behind PDFium/Poppler in third-party corpora. That is the only
  remaining reason to change engines, and it should be decided on a measured run
  over real vault PDFs, not on vendor tables.

---

## Phase 0 — one capability table

**Change**

- New `crates/basalt-types/src/asset_format.rs`:

  ```rust
  pub enum AssetKind { Image, Audio, Video, Pdf, Document, Other }
  pub enum Surface { InApp, System }          // where a double-click lands
  pub struct AssetFormat {
      pub extensions: &'static [&'static str],
      pub kind: AssetKind,
      pub mime: &'static str,
      pub surface: Surface,
  }
  pub static ASSET_FORMATS: &[AssetFormat] = &[ /* one entry per row */ ];
  pub fn lookup(ext: &str) -> Option<&'static AssetFormat>;
  pub fn extension_for_name(name: &str) -> Option<&'static str>;
  ```

  `surface` is a claim about **this** renderer, verified in Phase 1's smoke test —
  not a copy of Obsidian's list.

- Re-point the existing seams at it and delete their own tables:
  - `crates/basalt-vault/src/asset_index/file_type.rs` → `FileType` derived from `kind`, `infer_mime_type` → `lookup(ext).mime`.
  - `crates/basalt-napi/src/commands/assets/infer.rs` → `extension_for_name`; magic-byte sniff expanded to AVIF (`ftyp avif`), FLAC (`fLaC`), Ogg (`OggS`), TIFF (`II*\0`/`MM\0*`), WebP already present.
  - `packages/ui/src/lib/media.ts` → `classifyMediaExtension` reads a generated table.
- **Codegen, not IPC.** `packages/ui` and `packages/editor` must never import the host runtime
  (AGENTS §2–3), so the table is emitted to
  `packages/ui/src/lib/asset-formats.generated.ts` by a small bin
  (`cargo run -p basalt-types --bin gen-asset-formats`), checked in, with
  `bun run check:asset-formats` failing on drift (wired into CI).

**Acceptance**

- Rust test: every extension in `ASSET_FORMATS` resolves exactly once; no duplicate across rows.
- TS test: generated file matches a re-run of the generator; `ASSET_VIEW_EXTENSIONS` contains exactly the `InApp` extensions.
- Paste `.avif`, `.tiff`, `.flac`, `.m4a` into a note → files land with their real extension, not `.bin`.
- `infer_file_type_by_ext("photo.tiff") == Image` still holds (existing `asset_index/tests.rs`).

---

## Phase 1 — honest routing and a way out

**Change**

- `packages/ui/src/components/asset-viewer/AssetViewer.tsx`: add
  `onOpenSystem?: () => void`; the existing `failed` state renders that action
  instead of only `Could not load {name}`.
- `apps/desktop/src/renderer/app-shell/views/AssetView.tsx`: pass the action; drop the
  `kind === "other"` bail-out (unreachable once the registry only claims `InApp`).
- `packages/editor/src/input/embed-media.ts`: `mediaKind()` previously defaulted
  `other → image`, so `![[clip.avi]]` rendered an `<img>` pointing at video bytes —
  a broken-image icon. Unknown or non-`InApp` targets must produce
  `EmbedFallbackWidget` (already exists, with the `⚠ target` chip) rather than a
  media element.
- `apps/desktop/src/renderer/shared/useViewServices.ts`: `resolveAsset` stops returning `null`
  for unknown extensions and instead returns `null` **plus** the caller knows the
  surface; keep one predicate (`isInAppAsset(path)`) so the editor facet and the
  view registry cannot drift.

**Surface table after this phase** (the honest version — this is what the
implemented table contains):

| Surface  | Extensions                                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `in-app` | image: png jpg jpeg jfif gif webp avif svg bmp ico · audio: mp3 wav ogg oga flac opus aac m4a · video: webm mp4 m4v mov mkv (H.264) · pdf                                  |
| `system` | image: tiff tif heic heif jxl · video: avi flv wmv ogv 3gp mpeg mpg · audio: wma aif aiff · document: doc docx xls xlsx ppt pptx rtf odt odp ods txt csv · everything else |

Container-level, not codec-level: an HEVC `.mp4` is routed `in-app` and then
fails to decode; the player's `onError` path offers the OS handoff.

**Acceptance**

- `![[clip.avi]]` and a `.docx` link render the fallback chip; no black player, no broken image.
- Tree double-click on `.avi`, `.tiff`, `.docx` → OS app (unchanged behaviour, now by table rather than by accident).
- `bun run test` (editor embed + `openEntry` suites) green; add one case per surface class.

---

## Phase 2 — PDF in-app

**Change**

1. **Smoke first (30 min, decides the design).** In an Electron dev build, mount
   `<iframe src="asset://localhost/<vault>/x.pdf">` from the asset leaf and from an
   embed. The host registers `asset://` as a standard, secure scheme and serves
   the file through `net.fetch(file://…)`; "should" is not a measurement — the
   seam is one iframe.
   - Works → keep `asset://`, ship the iframe.
   - Does not → register a second scheme handler that responds with
     `Content-Type: application/pdf` + `Accept-Ranges` and retry. Only if both fail
     does PDF fall back to `system` and Phase 3 loses its open-at-page target.

   **Evidence:** Electron 45 / Chromium 156 contains PDFium and the viewer
   extension, and `AssetViewer` mounts the resolved `asset://` URL in an
   `<iframe>`; opening a PDF from the tree and from an embed renders it. The
   remaining unknown is `Range`/seeking behaviour inside the leaf.

2. `AssetViewer`: add the `pdf` kind (iframe, `title` = filename) and a toolbar-free
   full-height layout; keep the `openInSystem` escape hatch.
3. `AssetView.tsx`: remove `kind === "pdf"` from the bail-out.
4. `registrations.ts`: `ASSET_VIEW_EXTENSIONS` now includes `pdf` by table, no code edit.
5. Embeds: `![[x.pdf]]` keeps the iframe path (ADR-027), now consistent with the leaf.

**Acceptance**

- Open a PDF from the tree, from a wikilink, and as `![[x.pdf]]` → renders, scrolls, seeks, searches.
- Same PDF opens from the embed and via `open_in_system`; a corrupt PDF shows the failure state with the OS action.
- Indexed PDF (in the tree but not yet in the asset index) still routes correctly — `classify_entry` is content-based, not index-based.

---

## Phase 3 — PDF text into search

Extraction already ships: `crates/basalt-doc-text/` (`pdf-extract` for PDFs,
`flate2` + ZIP/XML for `.docx/.pptx/.xlsx/.odt`, `MAX_DOC_BYTES` = 50 MiB) is
called from `basalt-vault/src/indexer.rs` for anything `is_searchable_path`, so
PDF and Office text is in Tantivy today. The remaining work is _where a hit
lands_, not _whether it is found_.

**Change**

- **Page-level anchors.** `extract_text` returns one flat string, so a hit can
  only be reported as a line of a virtual document. Extend
  `basalt-doc-text` to return `{ text, pages: Vec<PageRange> }` and store the
  matched page in the index so the snippet can read `PDF page 12` and the click
  can open the PDF leaf at that page (needs Phase 2).
- **Truncation is invisible today.** Over-cap documents index as empty text with
  no signal; expose `truncated` so the UI can say why a 200 MB PDF has no hits.
- **Boot path.** Extraction currently reads and parses inside
  `prepare_note_batch`; it must stay off the first-render path and be skipped for
  unchanged mtimes (the mtime/Tantivy skip already covers the warm-boot case —
  verify it with a 25k-vault measurement before adding a cache table).
- **Snippets.** `extract_file_matches` maps hits to line numbers of a text file;
  for extracted documents that mapping is meaningless and must be replaced by a
  page/chunk reference rather than a line number.

**Acceptance**

- A hit inside a PDF reports its page (`PDF page 12`) and opens at that page.
- Over-cap and scanned/image-only PDFs show _why_ nothing was found instead of
  silently returning no rows.
- A 25k-note vault: search open-cold and boot time unchanged from
  `docs/benchmark-stats.md`.
- Password-protected / malformed PDFs are skipped without an error toast storm.
  (Already true for extraction; keep it true for page mapping.)

---

## Phase 4 — optional, only on demand

| Item                                       | Trigger       | Crate       | Note                    |
| ------------------------------------------ | ------------- | ----------- | ----------------------- |
| `.jxl`                                     | users ask     | `jxl-oxide` | pure Rust, royalty-free |
| `.tiff`/`.tga`/`.dds` preview + thumbnails | after Phase 2 | `image`     | one decoder, no C       |

Nothing here blocks Phases 0–3, and each is a table-entry change plus one handler.

---

## Deferred — remaining codecs

H.264/AAC playback is not deferred: Electron's Chromium ships those codecs, and
`mp4`/`mov`/`m4v`/`m4a`/`aac`/H.264-in-`.mkv` are `in-app`. What remains is the
set Chromium cannot demux or decode: `.avi`, `.flv`, `.wmv`, the
`.ogv`/`.3gp`/`.mpeg`/`.mpg` containers, and `tiff`/`heic`/`jxl` images. Closing
those means shipping a decoder (bundled ffmpeg, or a Rust crate per format) and
taking the licensing/size decision, not building a different Chromium. Until
then, `system` is the correct surface, not a compromise.

Trigger to revisit: sustained user reports for a specific format. Add the row
first; the table is the switch.

---

## Docs updated

- **ADR-084** — capability table, codegen, and the Electron re-measurement.
  **Landed.**
- **ADR-082** — `surface` replaces the ad-hoc `MEDIA_EXTENSION_GROUPS` claim.
  **Landed.**
- **ADR-050** — Electron `asset://` scheme, iframe sandbox, and the fact that
  the host does not inject a CSP into plugin documents. **Landed.**
- **ADR-053** — superseded stub; the migration record lives in ADR-091, and
  the codec claim lives in ADR-084.
- **README `Accepted file formats`-equivalent** — a user-facing list that matches
  the table exactly. **Still open.**

## Verification (every phase)

```bash
bun run lint && bunx tsc --noEmit     # frontend
bun run lint:rust                      # clippy -D warnings + workspace tests
bun run test                           # vitest
bun run check:asset-formats            # new: generated table drift
```

Plus one manual smoke per phase in a real Electron window: paste an asset, double-click a
`system`-surface file, open a PDF from the tree and from an embed. Screen-level
behaviour is the deliverable; a green suite is not evidence for routing.

## Risks

| Risk                                                  | Impact                                  | Mitigation                                                                    |
| ----------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------- |
| Chromium's PDF viewer does not trigger for `asset://` | Phase 2 blocked                         | Smoke test is step 1; custom `application/pdf` scheme handler is the fallback |
| Indexing becomes slower than it was                   | violates the <800 ms TTI bar            | extraction strictly off the boot path, cached by content hash, size/page caps |
| Generated table drifts from Rust                      | silent routing bugs, the current defect | CI drift check + a generator test                                             |
| Route-registry and editor facet disagree              | "opens here, not there"                 | one predicate (`isInAppAsset`), one source                                    |
| PDF text extraction on hostile files                  | crash / hang                            | caps, timeout, skip-on-error, fuzz the parser crate                           |
