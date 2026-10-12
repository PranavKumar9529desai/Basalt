# T6: Excalidraw — `.excalidraw.md` Dual Format & Note Transclusion Frames

Part of #31

- **Type**: task
- **Status**: open
- **Blocked by**: none

## Question

Close the interop + embedding gaps with `zsviczian/obsidian-excalidraw-plugin` (8.46M downloads): Basalt reads the `.excalidraw.md` shell but always writes its own shape; vaults round-tripped through Obsidian drift. And drawings cannot embed live markdown notes as transclusion frames.

## Context

**Upstream behavior.** The Excalidraw plugin stores drawings as dual-format `.excalidraw.md` Markdown notes (frontmatter + `EXCALIDRAW VIEW` notice + `# Excalidraw Data` + `## Text Elements` mirror + fenced `## Drawing` JSON/compressed-json block) so the file is BOTH a readable note and a drawing. Marquee features: live note transclusion (embed editable markdown inside drawing frames), Excalidraw automation scripts, SVG/PNG auto-export keep-in-sync, mindmap generation, presentation/laser mode.

**Basalt reality (verified 2026-10-12).** Format parsing is strong, writing + embedding are not:
- `crates/basalt-drawing/` — full Obsidian shell support: `parse_drawing_content` (shell vs raw dispatch), `obsidian::decompress_from_base64` (LZString `compressed-json` read-only), `serialize_obsidian_markdown` (surgical in-place `## Drawing` block replacement), `create_drawing_file` (canonical shell), `is_drawing_content` classifier, `extract_text_elements_from_json` for search.
- `apps/tauri/src-tauri/src/commands/drawing.rs` — `parse_drawing`, `serialize_drawing`, `read_drawing` (marker-authoritative), atomic writes.
- `apps/tauri/src/features/drawing/` — `@excalidraw/excalidraw` wrapper with transparent-canvas theming (`lib/scene.ts`), PNG/SVG export (`lib/export.ts`), bundled shape libraries (`lib/libraries/*.json`), image paste/drop.
- Extensions registered (`packages/ui/src/lib/paths.ts`): `.excalidraw.md`, `.drawing.md`, `.excalidraw`.
- Missing: write-path always emits Basalt's canonical shell shape (Obsidian-specific sections normalized away → diff noise on round-trip); NO note-transclusion frame element; NO script engine; NO auto-export sync.

## Architecture — new files, not bloat

Do NOT grow `lib.rs` or `scene.ts` further. Split shell fidelity from new element kinds:

```
crates/basalt-drawing/src/
  obsidian/roundtrip.rs  # NEW: byte-preserving shell writer (unknown sections pass through verbatim)
apps/tauri/src/features/drawing/
  transclusion/
    types.ts             # NEW: TransclusionFrame element { notePath, subpath?, width, height }
    loader.ts            # NEW: resolve note -> markdown -> rendered frame content (reuse preview pipeline)
    FrameNode.tsx        # NEW: Excalidraw custom element rendering the live note
```

Script engine + auto-export-sync + presentation mode are explicitly OUT (record in Resolution).

## What exactly needs to be done

- [ ] Byte-preserving shell round-trip: `serialize_obsidian_markdown` keeps EVERY non-`## Drawing` section byte-identical (frontmatter, `EXCALIDRAW VIEW` notice, `# Excalidraw Data` mirror, custom user sections); only the fenced block is replaced; missing hull sections synthesized once, never churned.
- [ ] Round-trip test: Obsidian-written `.excalidraw.md` → open → save untouched → `diff` empty except timestamp lines; `compressed-json` sources stay compressed unless the user edits (then plain `json` + note in Resolution).
- [ ] Transclusion frame MVP: new Excalidraw element kind storing `{ notePath, subpath }`; renders the referenced note's markdown (read-only v1, reuse `DrawingPreview`/preview pipeline); broken links render a clean missing-note card, never a crash.
- [ ] Frame persistence: transclusion refs serialize inside the scene JSON so Obsidian shows them as (unsupported-but-harmless) data rather than corrupting the file — verify by opening the saved file in Obsidian.
- [ ] Export path: frames rasterize to their rendered text in PNG/SVG export (no blank boxes).

## References (primary sources — read before coding)

- Plugin repo: https://github.com/zsviczian/obsidian-excalidraw-plugin
- Docs tree (API, embeds, scripts, releases): https://github.com/zsviczian/obsidian-excalidraw-plugin/tree/master/docs
- API intro: https://github.com/zsviczian/obsidian-excalidraw-plugin/blob/master/docs/API/introduction.md
- Excalidraw upstream: https://github.com/excalidraw/excalidraw
- Basalt seams: `crates/basalt-drawing/README.md`, `crates/basalt-drawing/src/obsidian/`, `apps/tauri/src-tauri/src/commands/drawing.rs`, `apps/tauri/src/features/drawing/lib/scene.ts`, `apps/tauri/src/features/drawing/lib/export.ts`, `packages/ui/src/lib/paths.ts`

## Search terms for the agent

- `zsviczian obsidian-excalidraw-plugin excalidraw.md dual format frontmatter`
- `obsidian excalidraw transclusion embed markdown note drawing`
- `obsidian-excalidraw-plugin compressed-json LZString decompressFromBase64`
- `excalidraw custom element embed extensibility API`
- `obsidian-excalidraw-plugin auto export SVG PNG keep in sync`

## Acceptance

- Untouched Obsidian `.excalidraw.md` round-trips with zero diff (minus timestamps); edited files preserve foreign sections; transclusion frame renders + exports + degrades cleanly; full `basalt-drawing` suite + drawing feature tests green; file opened in real Obsidian still loads.

## Resolution

Unresolved.
