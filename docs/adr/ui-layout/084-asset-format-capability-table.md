# ADR-084: Asset format capability table

- **Status:** Accepted (2026-10-22); amended 2026-11-13 for Electron 45 / Chromium 156 after [ADR-091](../foundations/091-desktop-runtime-migration-electron-napi.md)
- **Layer:** `crates/basalt-types` (table), `packages/ui` (generated copy),
  `crates/basalt-vault`, `crates/basalt-napi/src/commands/assets`
- **Related:** ADR-082 (document entry routing — this ADR replaces the ad-hoc
  extension claim it references), ADR-027 (embed rendering), ADR-091 (Electron
  runtime — the engine this table is measured on), ADR-023 §2.5
  (allocation-free hot paths)
- **Supersedes:** the three ad-hoc extension tables

## Context

Three tables answered "what is this extension" and disagreed with each other:

| Location                                           | Role before                                                 |
| -------------------------------------------------- | ----------------------------------------------------------- |
| `crates/basalt-vault/src/asset_index/file_type.rs` | index facts (`FileType`, MIME)                              |
| `packages/ui/src/lib/media.ts`                     | `MEDIA_EXTENSION_GROUPS` → the only list that opened in-app |
| `crates/basalt-napi/src/commands/assets/infer.rs`  | save-side extension inference                               |

Measured consequences:

1. **The original trigger was the pre-Electron Chromium host's minimal-codec build.** The
   pre-Electron webview library had no H.264/AAC decoders, so `mp4`/`mov`/`m4a` were claimed
   `in-app` but produced a dead player. That runtime is gone (ADR-091). On
   Electron 45 / Chromium 156, H.264 and AAC decode: `mp4`, `mov`, `m4v`,
   `m4a`, `aac`, and H.264-in-Matroska (`.mkv`) are `in-app`. HEVC (`hvc1`) is
   still absent, so an HEVC-in-MP4 file fails even though its container is
   `in-app`.
2. **Some containers still do not play in this build.** `avi`, `flv`, `wmv`,
   `ogv`, `3gp`, `mpeg`, and `mpg` stay `system`: the renderer cannot open them.
3. **`save/pipeline.rs` preferred magic bytes, then a 14-entry name whitelist,
   then `"bin"`** — so pasting `.avif`, `.tiff`, `.flac` or `.m4a` wrote
   `_attachments/*.bin`, which no view claims. This is one cause of "the asset
   is in the note but not in the file tree".
4. `FileType::Image` included `tiff`/`heic`/`heif`, which the renderer cannot
   display. They remain `AssetKind::Image` (correct classification) with
   `Surface::System` (honest routing).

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
  Electron's Chromium contains PDFium and Chromium's viewer extension.
  `asset://` is registered as a standard, secure scheme, and `AssetViewer`
  mounts the resolved URL in an `<iframe>` (no `sandbox` attribute — the viewer
  is an extension-host page and a sandboxed frame would never load it). The
  viewer honours the `#page=N` fragment that Phase 3's search anchors will use.
  No Rust decoder, no bundled binary, nothing to package.
- The two are **independent**: TIFF is an `image` with surface `system`, MP4 is
  a `video` with surface `in-app`. Callers must never infer one from the other.
- **Unlisted extensions default to `Other` / `System`**, so nothing can claim a
  surface it cannot serve.
- `FileType` (the stored, serialized index enum) is unchanged; `Pdf` folds into
  `Document` via `AssetKind::file_type()` so `VaultDb` wire values and caches
  stay valid.

The frontend cannot read Rust at runtime — `packages/ui` and `packages/editor`
must never import the host runtime (`@workspace/platform`, Electron) — so the
table is **generated** into
`packages/ui/src/lib/asset-formats.generated.ts` by
`cargo run -p basalt-types --bin gen-asset-formats`, and
`bun run check:asset-formats` regenerates, formats, and diffs it to catch drift.

Routing consumes it at two seams: `ASSET_VIEW_EXTENSIONS` (the asset leaf's
registry claim, which is exactly the `in-app` set) and
`useViewServices.resolveAsset` (which returns a URL only for `in-app` formats,
so the editor's embed surfaces fall back to their chip instead of rendering a
dead `<video>`).

`surface` is a claim about this specific engine build, verified by probe rather
than copied from another app's documentation. Rows backed by measurements on
Electron 45 / Chromium 156: H.264/AAC present; Matroska demuxes; no Chromium
playback for `avi`/`flv`/`wmv`/`ogv`/`3gp`; no decoder for `tiff`/`heic`/`jxl`.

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
- `surface` is container-level, not codec-level: an HEVC `.mp4` routes to the
  player and then fails to decode. The player's `onError` path offers the OS
  handoff, so the failure has an escape hatch; expressing codec variants would
  require probing bytes, which the table deliberately does not do.
- Formats stay `system` until a decoder exists. Closing `.avi`/`.flv`/`.wmv`,
  `.tiff`/`.heic`/`.jxl` needs a decoder (a bundled ffmpeg or a Rust codec), not
  a different Chromium build. `.mp4`/`.m4a`/`.mkv` already play on Electron.

## Alternatives rejected

| Alternative                              | Why not                                                                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Keep three tables, patch each            | Triples the edit cost per format and leaves the drift bug class alive                                                            |
| Read the table over IPC at boot          | Violates the `packages/ui` no-host-import rule and adds a boot dependency to a pure lookup                                       |
| Claim everything Obsidian supports       | Copies another app's engine capabilities onto ours; produces the dead-player bug                                                 |
| Build a codec-enabled Chromium build now | Electron already ships H.264/AAC; the remaining containers need per-format decoders plus licensing/size — deferred, not rejected |

## Amendment — 2026-11-13

**The codec backstory is historical.** Context item 1 describes why the table
existed: the pre-Electron Chromium host (the CEF-family embedded browser) shipped
without H.264/AAC, so `mp4`/`mov`/`m4a` were claimed `in-app` and produced a dead
player. That runtime was replaced wholesale by Electron + Node-API
([ADR-091](../foundations/091-desktop-runtime-migration-electron-napi.md)); the
CEF codec build and its limits are history, not a current rationale. Every live
`surface` value is measured on Electron 45 / Chromium 156, and the decision above
is unchanged: one table, `system` first-class, nothing advertises a surface the
renderer cannot serve.

**New row constraint: `html`.** The table gains an `html` row (pasted or dropped
HTML that lands as a vault asset, [ADR-105](../editor/105-paste-ingest-and-normalization.md)
lane 4), and that row is **never served over `asset://`**. `resolveAsset` must
return `null` for an `html` asset; the only URL ever produced for it is a
`widget://<minted-id>` URL requested explicitly from the host
([ADR-106](../editor/106-html-widget-embedding.md) §8). `asset://` serves absolute
paths and is not a sandbox, so routing an executed document through it would
extend the file-read primitive to code. Plugin `ui/` bundles are installed code
outside the vault and are not asset-table entries ([ADR-050](../plugins/050-sandboxed-iframe-leaf-ui.md)).
