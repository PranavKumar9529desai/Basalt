# Asset format coverage plan

> **Status: plan, not implemented.** Baseline: `bun run lint` clean on `main`.
> Supersedes nothing; narrows the scope proposed in the codec research thread.
> Related: ADR-082 (document entry routing), ADR-027 (embed rendering),
> ADR-053 (Tauri3-alpha + CEF migration — **contains a claim this plan corrects**).

### Progress (branch `feat/asset-formats`)

- **Phase 0 — landed.** `crates/basalt-types/src/asset_format.rs` is the one
  table; `asset_index/file_type.rs` and `commands/assets/infer.rs` delegate to it
  (magic-byte sniffing extended to FLAC/Ogg/TIFF/AVIF/HEIC brands, so pasted
  assets stop becoming `.bin`); the TS copy is generated (`gen-asset-formats` +
  `bun run check:asset-formats`); `media.ts` exposes `classifyMediaExtension` /
  `assetSurface` / `isInAppAsset`. ADR-084 records the decision.
- **Phase 1 — landed.** `AssetViewer` renders an unsupported/failed panel with an
  "Open in system app" action (`ViewServices.openInSystem`); `resolveAsset` returns
  a URL only for `in-app` formats, so `![[clip.mp4]]` falls back to the embed chip
  instead of a black player, and canvas nodes stop showing dead media frames.
- **Phase 2 — code landed, awaiting eyes on it.** `pdf` is `in-app` in the table
  and `AssetViewer` renders it in an `<iframe>` (Chromium's built-in PDFium
  viewer). Landing the code was a prerequisite for the smoke test: with `pdf`
  at `surface: system`, routing handed the file to the OS before the renderer
  was ever asked, so an external opener proved nothing about the viewer. If a
  PDF shows up blank in the leaf, revert the one table row and go to step 1's
  fallback below — the row is the switch.
- **Phase 3 — already existed.** `crates/basalt-doc-text/` (pure-Rust
  `pdf-extract` + ZIP/XML office extraction, 50 MiB cap; **panic containment
  still missing** — see §Known gaps) is wired into
  `basalt-vault/src/indexer.rs` and `core/indexing.rs` via `is_searchable_path`
  (ticket T5-omnisearch-pdf). What remains is page-level anchors and surfacing
  truncation — not extraction.

## Context

Basalt ships three extension tables that disagree with each other and with the
engine:

| Location                                            | Role                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `crates/basalt-vault/src/asset_index/file_type.rs`  | `infer_file_type_by_ext`, `infer_mime_type` — index facts                            |
| `packages/ui/src/lib/media.ts`                      | `MEDIA_EXTENSION_GROUPS` → `ASSET_VIEW_EXTENSIONS` — the only list that opens in-app |
| `crates/basalt-napi/src/commands/assets/infer.rs` | save-side extension inference, consumed by `save/pipeline.rs:44`                     |

Two measured facts decide the plan:

1. **The renderer cannot decode H.264/AAC.** The CEF distribution is the
   open-source-codec flavor (`.cache/tauri-cef/152.0.6/.../archive.json` →
   `"type": "minimal"`), and `libcef.so` contains VP9/AV1/FLAC/Opus decoder
   identifiers with **zero** H.264/AAC ones. Obsidian is not "the same
   Chromium": Electron ships proprietary codecs by default.
2. **PDFium is already linked.** `libcef.so` contains Chromium's PDF viewer
   extension id, yet `AssetView.tsx` explicitly bails out on `pdf` ("v1").

Also: `save/pipeline.rs` prefers magic bytes over the filename, then a 14-entry
whitelist, then `"bin"` — so pasting `.avif`, `.tiff`, `.flac` or `.m4a` writes
`_attachments/*.bin`, which no view claims. That is one cause of
"the asset is there but not browsable".

**Decision summary.** One capability table becomes the single source of truth;
every format is either `in-app` or `system`, and `system` is a first-class,
non-shameful outcome with a visible affordance. PDF moves to `in-app`.
PDF text moves into search (a real Obsidian differentiator). No video/audio
codec project; `.m4a` is an optional later shim.

## Non-goals

- Building or hosting a codec-enabled CEF (`proprietary_codecs=true`). Deferred,
  documented in §Deferred; the wiring (`CEF_DOWNLOAD_URL`, `CEF_PATH`) already
  exists and needs no code change if ever taken up.
- HEIC/HEIF in-app (`libheif` = LGPL + HEVC patent pool). OS handoff, same as Obsidian.
- In-app Office documents.
- Making `.avi`/`.flv`/`.wmv`/`.mkv` playable ever.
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
- `packages/editor/src/input/embed-media.ts`: `mediaKind()` currently defaults
  `other → image`, so `![[clip.mp4]]` renders an `<img>` pointing at video bytes —
  a broken-image icon. Unknown or non-`InApp` targets must produce
  `EmbedFallbackWidget` (already exists, with the `⚠ target` chip) rather than a
  media element.
- `apps/desktop/src/renderer/shared/useViewServices.ts`: `resolveAsset` stops returning `null`
  for unknown extensions and instead returns `null` **plus** the caller knows the
  surface; keep one predicate (`isInAppAsset(path)`) so the editor facet and the
  view registry cannot drift.

**Surface table after this phase** (the honest version — this is what the
implemented table contains):

| Surface  | Extensions                                                                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `in-app` | image: png jpg jpeg jfif gif webp avif svg bmp ico · audio: mp3 wav ogg oga flac opus (Ogg-encapsulated) · video: webm (VP8/VP9/AV1) · pdf (Phase 2)                                               |
| `system` | image: tiff tif heic heif jxl · video: mp4 m4v mov avi mkv flv wmv ogv 3gp mpeg mpg · audio: m4a aac wma aif aiff · document: doc docx xls xlsx ppt pptx rtf odt odp ods txt csv · everything else |

\* `mp4`/`mov`/`m4a` stay `system` until the codec decision (§Deferred) — claiming them
today is exactly the bug this plan fixes.

**Acceptance**

- `![[clip.mp4]]` and a `.docx` link render the fallback chip; no black player, no broken image.
- Tree double-click on `.mp4`, `.tiff`, `.docx` → OS app (unchanged behaviour, now by table rather than by accident).
- `bun run test` (editor embed + `openEntry` suites) green; add one case per surface class.

---

## Phase 2 — PDF in-app

**Change**

1. **Smoke first (30 min, decides the design).** In a CEF dev build, mount
   `<iframe src="asset://localhost/<vault>/x.pdf">` from the asset leaf and from an
   embed. Reasoning from the runtime patch (below) says this should already work,
   but "should" is not a measurement — the seam is one iframe.
   - Works → keep `asset://`, ship the iframe.
   - Does not → register a second scheme handler that responds with
     `Content-Type: application/pdf` + `Accept-Ranges` and retry. Only if both fail
     does PDF fall back to `system` and Phase 3 loses its open-at-page target.

   **Evidence gathered before the smoke (read-only, 2026-10-22):**
   `libcef.so` contains Chromium's PDF viewer extension id and `pdf/index.html`,
   so PDFium + the viewer are compiled in. And `patches/tauri-runtime-cef` does
   not serve custom schemes as unknown schemes: `webview.rs:800` picks
   `http`/`https` as `custom_protocol_scheme` and
   `request_context.rs:385` registers the scheme handler factory against
   `http://<scheme>.localhost`, so an `asset://` fetch is a **standard-scheme
   HTTP response** carrying the asset protocol's `mime_guess` content type
   (`application/pdf`). That is the same condition under which the viewer
   engages in a browser. Remaining unknowns are `Range`/seeking behaviour and
   whether the viewer's toolbar is acceptable inside a leaf.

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

| Item                                       | Trigger                          | Crate                       | Note                                                                                                           |
| ------------------------------------------ | -------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `.m4a` / ADTS `.aac` playback              | users complain about voice memos | `symphonia` (`aac` feature) | decode → WAV bytes served through the custom scheme; whole-file decode, audio-only, needs `Range` verification |
| `.jxl`                                     | users ask                        | `jxl-oxide`                 | pure Rust, royalty-free                                                                                        |
| `.tiff`/`.tga`/`.dds` preview + thumbnails | after Phase 2                    | `image`                     | one decoder, no C                                                                                              |

Nothing here blocks Phases 0–3, and each is a table-entry change plus one handler.

---

## Deferred — video/audio codecs

The only honest fix for `.mp4`/`.mov`/`.m4a` is a codec-enabled CEF build
(`proprietary_codecs=true ffmpeg_branding="Chrome"`), hosted per platform and
selected via `CEF_DOWNLOAD_URL` (or `CEF_PATH` locally) — both already supported
by `download-cef 3.0.0` / `cef-dll-sys` with **zero code change**. Precedent on
the same Tauri+CEF stack: openhuman's `scripts/cef-with-codecs`. Cost: ~150 GB
disk and 2–4 h per platform, plus an AVC/AAC patent-licensing decision. Note that
transcoding instead does **not** dodge that decision — any bundled ffmpeg decodes
H.264 too — while adding first-play latency, a cache directory and broken seeking.

Trigger to revisit: sustained user reports of unplayable video. Until then,
`system` is the correct surface, not a compromise.

---

## Docs to update

- **ADR-053 amendment (required).** Its "same codecs (AV1/HEVC)" line is false:
  HEVC is absent on this build and H.264/AAC are absent everywhere. The migration
  is still right; the codec claim must be corrected so it stops regenerating this bug class.
- **New ADR-084** — "Asset format capability table": one table, one `surface`, codegen'd
  to TS, `system` as a first-class outcome. **Landed.**
- **ADR-082** — note that `surface` replaces the ad-hoc `MEDIA_EXTENSION_GROUPS` claim.
- **README `Accepted file formats`-equivalent** — a user-facing list that matches the table exactly.

## Verification (every phase)

```bash
bun run lint && bunx tsc --noEmit     # frontend
bun run lint:rust                      # clippy -D warnings + workspace tests
bun run test                           # vitest
bun run check:asset-formats            # new: generated table drift
```

Plus one manual smoke per phase in a real CEF window: paste an asset, double-click a
`system`-surface file, open a PDF from the tree and from an embed. Screen-level
behaviour is the deliverable; a green suite is not evidence for routing.

## Risks

| Risk                                             | Impact                                  | Mitigation                                                                    |
| ------------------------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------- |
| CEF's PDF viewer does not trigger for `asset://` | Phase 2 blocked                         | Smoke test is step 1; custom `application/pdf` scheme handler is the fallback |
| Indexing becomes slower than it was              | violates the <800 ms TTI bar            | extraction strictly off the boot path, cached by content hash, size/page caps |
| Generated table drifts from Rust                 | silent routing bugs, the current defect | CI drift check + a generator test                                             |
| Route-registry and editor facet disagree         | "opens here, not there"                 | one predicate (`isInAppAsset`), one source                                    |
| PDF text extraction on hostile files             | crash / hang                            | caps, timeout, skip-on-error, fuzz the parser crate                           |
