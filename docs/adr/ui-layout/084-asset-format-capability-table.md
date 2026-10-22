# ADR-084: Asset format capability table

- **Status:** Accepted (2026-10-22); branch `feat/asset-formats`
- **Layer:** `crates/basalt-types` (table), `packages/ui` (generated copy),
  `crates/basalt-vault`, `apps/tauri/src-tauri/src/commands/assets`
- **Related:** ADR-082 (document entry routing — this ADR replaces the ad-hoc
  extension claim it references), ADR-027 (embed rendering), ADR-053 (CEF
  migration — its codec claim is corrected here), ADR-023 §2.5 (allocation-free
  hot paths)
- **Supersedes:** the three ad-hoc extension tables

## Context

Three tables answered "what is this extension" and disagreed with each other:

| Location                                            | Role before                                                 |
| --------------------------------------------------- | ----------------------------------------------------------- |
| `crates/basalt-vault/src/asset_index/file_type.rs`  | index facts (`FileType`, MIME)                              |
| `packages/ui/src/lib/media.ts`                      | `MEDIA_EXTENSION_GROUPS` → the only list that opened in-app |
| `apps/tauri/src-tauri/src/commands/assets/infer.rs` | save-side extension inference                               |

Measured consequences:

1. **The renderer cannot decode H.264/AAC.** The CEF distribution is the
   open-source-codec build (`archive.json` → `"type": "minimal"`), and
   `libcef.so` contains VP9/AV1/FLAC/Opus decoder identifiers with zero
   H.264/AAC ones. Obsidian is not "the same Chromium" — Electron ships
   proprietary codecs by default. `mp4`/`mov`/`m4a` were nevertheless claimed
   `in-app`, so a double-click produced a dead player with no explanation.
2. **Containers Chromium does not demux** (`avi`, `flv`, `wmv`, `mkv`) were
   claimed `in-app` for the same reason.
3. **`save/pipeline.rs` preferred magic bytes, then a 14-entry name whitelist,
   then `"bin"`** — so pasting `.avif`, `.tiff`, `.flac` or `.m4a` wrote
   `_attachments/*.bin`, which no view claims. This is one cause of "the asset
   is in the note but not in the file tree".
4. `FileType::Image` included `tiff`/`heic`/`heif`, which this renderer cannot
   display at all.

## Decision

One table, `crates/basalt-types/src/asset_format.rs`, is the single source of
truth. Every extension Basalt recognises is one row of
`ext → { kind, mime, surface }`, sorted by extension so lookups binary-search
without allocating.

- **`AssetKind`** (`image | audio | video | pdf | document | other`) answers
  _what is it_ — icons, grouping, viewer choice.
- **`Surface`** (`in-app | system`) answers _where does it open_. `system` means
  the OS default handler, and it is a first-class outcome, not an error.
- **PDF is `in-app`** because the capability is already in the binary we ship:
  `libcef.so` contains PDFium and Chromium's viewer extension, this CEF
  distribution's pack declares the viewer resources (`IDR_PDF_MANIFEST`,
  `IDR_PDF_INDEX_HTML`, `IDR_PDF_EMBEDDER_HTML`, …), and `tauri-runtime-cef`
  serves custom schemes through `http://<scheme>.localhost`, i.e. a
  standard-scheme response with `application/pdf` — the condition Chromium's
  viewer engages on. The asset leaf mounts an `<iframe>`; no Rust decoder, no
  bundled binary, nothing to package.
- The two are **independent**: TIFF is an `image` with surface `system`, MP4 is
  a `video` with surface `system`. Callers must never infer one from the other.
- **Unlisted extensions default to `Other` / `System`**, so nothing can claim a
  surface it cannot serve.
- `FileType` (the stored, serialized index enum) is unchanged; `Pdf` folds into
  `Document` via `AssetKind::file_type()` so `VaultDb` wire values and caches
  stay valid.

The frontend cannot read Rust at runtime — `packages/ui` and `packages/editor`
must never import Tauri — so the table is **generated** into
`packages/ui/src/lib/asset-formats.generated.ts` by
`cargo run -p basalt-types --bin gen-asset-formats`, and
`bun run check:asset-formats` regenerates, formats, and diffs it to catch drift.

Routing consumes it at two seams: `ASSET_VIEW_EXTENSIONS` (the asset leaf's
registry claim, which is exactly the `in-app` set) and
`useViewServices.resolveAsset` (which returns a URL only for `in-app` formats,
so the editor's embed surfaces fall back to their chip instead of rendering a
dead `<video>`).

`surface` is a claim about this specific engine build, verified by probe rather
than copied from another app's documentation. Rows backed by measurements:
H.264/AAC absence in `libcef.so`; no Chromium demuxer for `mkv`/`avi`/`flv`/`wmv`;
no decoder for `tiff`/`heic`/`jxl`.

## Consequences

### Positive

- One place to add a format; adding one is a row, not a three-file edit.
- No format is advertised with a surface the renderer cannot deliver.
- Pasted/dropped assets keep their real extension instead of becoming `.bin`.
- Drift between Rust and TypeScript is a build failure, not a silent routing bug.
- The Obsidian comparison is data (`OBSIDIAN_EXTENSIONS` + a parity test) rather
  than prose that rots.

### Negative / accepted

- The generated file must be regenerated when the table changes; the check script
  is the guard, and it is wired into the verification list.
- `lookup` binary-searches a table that a human must keep sorted — a unit test
  enforces the sort, so the failure is a red test rather than a miss.
- Formats stay `system` until a decoder exists; closing `.m4a`/video needs a
  codec-enabled CEF build (see `docs/asset-formats-plan.md` §Deferred), which is
  a packaging decision, not a table decision.

## Alternatives rejected

| Alternative                        | Why not                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| Keep three tables, patch each      | Triples the edit cost per format and leaves the drift bug class alive                   |
| Read the table over IPC at boot    | Violates the `packages/ui` "no Tauri" rule and adds a boot dependency to a pure lookup  |
| Claim everything Obsidian supports | Copies another app's engine capabilities onto ours; produces the dead-player bug        |
| Build codec-enabled CEF now        | 150 GB / 2–4 h per platform plus an AVC/AAC licensing decision — deferred, not rejected |
