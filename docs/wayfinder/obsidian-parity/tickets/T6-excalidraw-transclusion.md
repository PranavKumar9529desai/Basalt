# T6: Excalidraw — `.excalidraw.md` Dual Format & Note Transclusion Frames

Part of #31

- **Type**: task
- **Status**: closed (completed in `Basalt-wt3` on `feat/obsidian-parity`, commit `166e2128` — DO NOT TOUCH in `Basalt-wt4`)
- **Blocked by**: none

## Question

Close the note-embedding gap with `zsviczian/obsidian-excalidraw-plugin` (8.46M downloads): allow drawings to embed live markdown notes (`![[note]]` / `![[note#heading]]`) as transclusion frames and rasterize them in SVG/PNG exports.

## Context

**Upstream behavior.** The Excalidraw plugin stores drawings as dual-format `.excalidraw.md` Markdown notes (frontmatter + `EXCALIDRAW VIEW` notice + `# Excalidraw Data` + `## Text Elements` mirror + fenced `## Drawing` JSON/compressed-json block) so the file is BOTH a readable note and a drawing. Marquee features: live note transclusion (embed editable markdown inside drawing frames), Excalidraw automation scripts, SVG/PNG auto-export keep-in-sync, mindmap generation, presentation/laser mode.

**Basalt reality (verified 2026-10-13).** `.excalidraw.md` shell read/write interop already works; note transclusion frames are missing:
- `crates/basalt-drawing/` — full Obsidian shell support ALREADY implemented and verified: `parse_drawing_content` (shell vs raw dispatch), `obsidian::decompress_from_base64` (LZString `compressed-json`), `serialize_obsidian_markdown` (surgical in-place `## Drawing` block replacement that preserves frontmatter, `EXCALIDRAW VIEW` notice, `# Excalidraw Data`, `## Text Elements`, and custom sections byte-for-byte — covered by `test_serialize_obsidian_replaces_drawing_block_only`), `create_drawing_file` (canonical shell), `is_drawing_content` classifier, `extract_text_elements_from_json` for search. No `crates/basalt-drawing` changes needed.
- `crates/basalt-napi/src/commands/drawing.rs` — `parse_drawing`, `serialize_drawing`, `read_drawing` (marker-authoritative), atomic writes.
- `apps/desktop/src/renderer/features/drawing/` — `@excalidraw/excalidraw` wrapper with transparent-canvas theming (`lib/scene.ts`), PNG/SVG export (`lib/export.ts`), bundled shape libraries (`lib/libraries/*.json`), image paste/drop.
- Extensions registered (`packages/ui/src/lib/paths.ts`): `.excalidraw.md`, `.drawing.md`, `.excalidraw`.
- Missing: NO note-transclusion frame element (`![[note#heading]]` live markdown embed inside drawings + export rasterization); NO script engine; NO auto-export sync.

## Architecture — new files, not bloat

Keep `crates/basalt-drawing/` untouched (already Obsidian-compliant). Isolate transclusion frames in `apps/desktop/src/renderer/features/drawing/transclusion/`:

```
apps/desktop/src/renderer/features/drawing/
  transclusion/
    types.ts             # NEW: TransclusionFrame element { notePath, subpath?, width, height }
    loader.ts            # NEW: resolve note -> markdown -> rendered frame content + export text synthesis
    FrameNode.tsx        # NEW: Excalidraw overlay rendering the live note + missing-note fallback card
```

Script engine + auto-export-sync + presentation mode are explicitly OUT (record in Resolution).

## What exactly needs to be done

- [x] Byte-preserving shell round-trip: ALREADY satisfied by `crates/basalt-drawing/src/obsidian/serialize.rs` (`serialize_obsidian_markdown` replaces only `## Drawing` in-place; Obsidian natively reads `json` fences).
- [x] Transclusion frame MVP: new Excalidraw element kind storing `{ notePath, subpath }`; renders the referenced note's markdown (read-only v1); broken links render a clean missing-note card, never a crash.
- [x] Frame persistence: transclusion refs serialize inside the scene JSON so Obsidian shows them as (unsupported-but-harmless) data rather than corrupting the file.
- [x] Export path: frames rasterize to their rendered text in PNG/SVG export (no blank boxes).
## References (primary sources — read before coding)

- Plugin repo: https://github.com/zsviczian/obsidian-excalidraw-plugin
- Docs tree (API, embeds, scripts, releases): https://github.com/zsviczian/obsidian-excalidraw-plugin/tree/master/docs
- API intro: https://github.com/zsviczian/obsidian-excalidraw-plugin/blob/master/docs/API/introduction.md
- Excalidraw upstream: https://github.com/excalidraw/excalidraw
- Basalt seams: `crates/basalt-drawing/README.md`, `crates/basalt-drawing/src/obsidian/`, `crates/basalt-napi/src/commands/drawing.rs`, `apps/desktop/src/renderer/features/drawing/lib/scene.ts`, `apps/desktop/src/renderer/features/drawing/lib/export.ts`, `packages/ui/src/lib/paths.ts`

## Search terms for the agent

- `zsviczian obsidian-excalidraw-plugin excalidraw.md dual format frontmatter`
- `obsidian excalidraw transclusion embed markdown note drawing`
- `obsidian-excalidraw-plugin compressed-json LZString decompressFromBase64`
- `excalidraw custom element embed extensibility API`
- `obsidian-excalidraw-plugin auto export SVG PNG keep in sync`

## Acceptance

- Existing `basalt-drawing` `.excalidraw.md` round-trip tests remain green; transclusion frame renders + exports + degrades cleanly; drawing feature tests green; saved scene JSON remains valid in Obsidian.

## Resolution

Resolved in `Basalt-wt3` (`feat/obsidian-parity`, commit `166e2128`): verified `crates/basalt-drawing/src/obsidian/serialize.rs` already preserves non-`## Drawing` sections in-place; implemented Note Transclusion Frames in `apps/desktop/src/renderer/features/drawing/transclusion/` (`types.ts`, `loader.ts`, `FrameNode.tsx`), wired live overlay + `![[note#subpath]]` decoration in `ExcalidrawWrapper.tsx`, and added export text synthesis in `lib/export.ts` with 10 unit/component tests in `transclusion.test.tsx`. Script engine, auto-export-sync, and presentation mode remain out of scope.
