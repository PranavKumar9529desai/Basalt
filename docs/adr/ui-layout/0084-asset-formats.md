# Asset formats

- Status: accepted

One table in `crates/basalt-types/src/asset_format.rs` is the single source of truth: `ext → { kind, mime, surface }`, sorted by extension so lookups binary-search without allocating. `AssetKind` (`image | audio | video | pdf | document | other`) answers *what it is* — icons, grouping, viewer choice; `Surface` (`in-app | system`) answers *where it opens*, with `system` (the OS default handler) a first-class outcome, not an error. The two are independent: TIFF is an `image` with surface `system`, MP4 is a `video` with surface `in-app`; callers never infer one from the other. Unlisted extensions default to `Other` / `System`, so nothing claims a surface it cannot serve. `FileType` (the stored serialized index enum) is unchanged; `Pdf` folds into `Document` via `AssetKind::file_type()` so `VaultDb` wire values and caches stay valid. This supersedes the three ad-hoc extension tables in `basalt-vault`, `packages/ui` and `commands/assets/infer.rs`.

PDF is `in-app`: Electron's Chromium already contains PDFium and the viewer extension, `asset://` is registered as a standard secure scheme, and `AssetViewer` mounts the resolved URL in an `<iframe>` with **no** `sandbox` attribute (it is an extension-host page; a sandboxed frame never loads). The viewer honors the `#page=N` fragment. No Rust decoder, bundled binary or extra packaging.

The frontend cannot read Rust at runtime and `packages/ui`/`packages/editor` must never import a host runtime, so the table is generated into `packages/ui/src/lib/asset-formats.generated.ts` by `cargo run -p basalt-types --bin gen-asset-formats`; `bun run check:asset-formats` regenerates, formats and diffs to catch drift, and a unit test enforces sort order. Routing consumes it at two seams: `ASSET_VIEW_EXTENSIONS` (the asset leaf's registry claim, exactly the `in-app` set) and `useViewServices.resolveAsset` (returns a URL only for `in-app`, so embed surfaces fall back to their chip instead of rendering a dead `<video>`).

**Surface claims are engine capabilities measured by probe, not copied from another app's docs.** On Electron 45 / Chromium 156: H.264/AAC decode (`mp4`, `mov`, `m4v`, `m4a`, `aac`, H.264-in-Matroska `.mkv`); Matroska demuxes; HEVC (`hvc1`) is absent, so an HEVC-in-MP4 routes to the player and then fails, with the player's `onError` offering OS handoff. `avi`, `flv`, `wmv`, `ogv`, `3gp`, `mpeg`, `mpg` stay `system` because the renderer cannot open them; `tiff`, `heic`, `heif`, `jxl` have no decoder but stay classified as images. Clicking a format to `in-app` needs a decoder (bundled ffmpeg or a Rust codec), not a different Chromium build.

**Invariants:**
- `html` is a table row with one hard rule: it is **never** served over `asset://`. `resolveAsset` returns `null` for an `html` asset; the only URL ever produced for it is `widget://<minted-id>`, explicitly requested from the host. `asset://` serves absolute paths and is not a sandbox, so routing an executed document through it would extend the file-read primitive to code.
- Pasted/dropped assets keep their real extension — save-side inference never falls through to `_attachments/*.bin` for a known format.
- Plugin `ui/` bundles are installed code outside the vault and are not asset-table entries.
- Obsidian parity is data (`OBSIDIAN_EXTENSIONS` + a parity test), not prose that rots.

**Invariants (routing):** no format advertises a surface the renderer cannot deliver; the asset leaf's claim is exactly the `in-app` set; `system` is always a valid first-class outcome.

**Rejected — do not reintroduce:**
- Keeping three tables and patching each (triples edit cost, preserves drift); reading the table over IPC at boot (violates `packages/ui` no-host rule and adds a boot dependency to a pure lookup); claiming everything Obsidian supports (copies another engine's capabilities and produced the dead-player bug); building a codec-enabled Chromium now.
- `MEDIA_EXTENSION_GROUPS` or any second extension list in `packages/ui`.
- A loopback HTTP media server for embeds (ADR-084): `asset://` serves media directly; the server existed only for the pre-Electron webview.

**Non-goals:** codec-level routing (the table is container-level), `tiff`/`heic`/`jxl`/legacy-video playback until decoders exist, and a second file-serving path for HTML widgets. ADR-084's surviving embed rules are: table cells and live preview render real media; wikilink clicks resolve through shared link identity; extension-less stems resolve by unique filename; unresolved targets fall back to an editable chip.
