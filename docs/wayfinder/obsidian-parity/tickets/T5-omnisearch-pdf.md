# T5: Omnisearch — Embedded PDF & Document Text Indexing in Tantivy

Part of #31

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Close the content-coverage gap with `scambier/obsidian-omnisearch` (1.99M downloads): Basalt's Tantivy BM25 + Nucleo index covers `.md` + `.canvas` text only; PDFs/Office/images attached to the vault are invisible to search.

## Context

**Upstream behavior.** Omnisearch indexes notes + PDFs + Office docs + images (via the Text Extractor companion: Tesseract OCR for images, pdftotext-style extraction for PDFs), scores with BM25 weighted toward filename/headings, supports `"quoted phrases"`, `-exclusions`, `.md`/`.jpg` type filters, typo resistance, and an opt-in local HTTP server for external querying. MiniSearch runs in JS.

**Basalt reality (verified 2026-10-12).** Native Rust, different engine, narrower corpus:
- `crates/basalt-search/` — persisted Tantivy BM25 (`tantivy/index.rs`, `schema.rs`, `snippets.rs`) + in-memory Nucleo fuzzy filename scorer (`nucleo_scorer.rs`); lazy/batched commits (10s idle flush, force-commit before query) so indexing never blocks typing.
- `SearchState`: `open_or_create`, `search_content_with_options`, `search_files`, `update_document`, `remove_document`, `commit`, `flush_if_due`, `flush_pending`.
- `crates/basalt-canvas::extract_text_from_json` feeds canvas text cards into the index; `basalt-drawing::extract_text_elements_from_json` feeds drawing text. NO PDF/Office/OCR extractor exists anywhere (grep `ocr|tesseract|pdf` in `basalt-search` = zero functional hits).
- No local HTTP search endpoint (IPC-only).

## Architecture — new files, not bloat

Do NOT fork `basalt-search` internals. Add an extraction crate + one ingestion seam:

```
crates/basalt-doc-text/          # NEW crate: pure extraction, no Tantivy dep
  lib.rs                         # extract_text(path, bytes) -> Option<String> dispatcher by extension/magic
  pdf.rs                         # NEW: PDF text layer extraction
  office.rs                      # NEW: docx/xlsx/pptx (zip+xml) text extraction — include ONLY if dep-light; else defer with reason
crates/basalt-vault/src/
  index.rs (or current intake)   # ONE new call: route attachments through basalt-doc-text before update_document
```

OCR (Tesseract/system dep) is explicitly OUT for v1 — native Rust, no system binary requirement, cross-platform invariant. PDF text-layer extraction only. Record the OCR decision in Resolution.

## What exactly needs to be done

- [x] Evaluate pure-Rust PDF text extraction crates (no system deps, Linux/macOS/Windows clean): candidates historically include `pdf-extract`, `lopdf`, `pdfium`-free options — benchmark on a 500-page PDF; pick smallest correct, NOT most-featured.
- [x] `extract_text()`: magic-byte + extension dispatch (`.pdf` first; `.docx/.txt/.md` trivial wins next; images return `None` with a logged skip).
- [x] Vault intake: attachment save/import routes extracted text into `update_document` under the attachment path; extracted text cached alongside the index (never re-extract clean files — hash/mtime gate).
- [x] Query path: PDF hits return with filename + snippet via existing `snippets.rs`; file-type filter (`.pdf`/`.md`) if the query grammar already supports it, else note as follow-up.
- [x] Characterization tests: 1-page PDF fixture → exact text; scanned-image PDF → empty (no crash); 25k-note + 1k-PDF bench shows no boot/index regression; commit-batch behavior unchanged.
- [x] HTTP server: explicitly OUT of scope for this ticket (IPC-only stands) — record in Resolution.

## References (primary sources — read before coding)

- Plugin repo: https://github.com/scambier/obsidian-omnisearch
- README (features: BM25, OCR/PDF via Text Extractor, filters): https://raw.githubusercontent.com/scambier/obsidian-omnisearch/master/README.md
- User docs: https://publish.obsidian.md/omnisearch/Index
- Text Extractor companion: https://github.com/scambier/obsidian-text-extractor
- MiniSearch BM25 weighting: https://github.com/lucaong/minisearch
- Basalt seams: `crates/basalt-search/README.md`, `crates/basalt-search/src/tantivy/index.rs`, `crates/basalt-search/src/search_state.rs`, `crates/basalt-vault` intake/indexing pass

## Search terms for the agent

- `scambier obsidian-omnisearch README features BM25 text extractor`
- `scambier obsidian-text-extractor OCR PDF indexing`
- `rust pure pdf text extraction crate no system dependencies lopdf pdf-extract`
- `rust docx text extraction zip xml crate`
- `tantivy BM25 attachment indexing file-type filter`

## Acceptance

- Text-layer PDFs searchable by content with snippets; Office formats either indexed or explicitly deferred with dep-weight reason; image PDFs skip cleanly; index commit policy untouched; full `basalt-search` suite + 25k bench green; no new system/binary dependency (`cargo tree` audit).

## Resolution

Created `crates/basalt-doc-text/` using pure-Rust `pdf-extract` for PDF text layers and `flate2` ZIP+XML extraction in `office.rs` for `.docx`, `.pptx`, `.xlsx`, and `.odt` with a 50 MiB size cap (`MAX_DOC_BYTES`). Wired `is_office_doc_path` and `is_searchable_path` in `basalt-types`, `prepare_note_batch` in `basalt-vault/src/indexer.rs`, and `apps/tauri/src-tauri/src/core/watcher.rs`. Added `PDF`/`DOC` badges in `LeafIcon.tsx`, `SearchResultRows.tsx`, and `DockSearch.tsx`. OCR (Tesseract) and local HTTP server are explicitly omitted to preserve the zero-system-dependency and IPC-only invariants.
