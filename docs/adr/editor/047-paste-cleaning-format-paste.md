# ADR-047: Paste Cleaning and Format Paste — Terminal-to-Markdown on Insert

**Decision (TL;DR):** Terminal artifacts in pasted text are cleaned inside the
CM6 paste pipeline (pure TypeScript, zero deps); `Cmd/Ctrl+Shift+V` additionally
reconstructs terminal-flattened markdown.

**Status:** Accepted (2026-09-17)
**Date:** 2026-09-17
**Relates to:** [ADR-041](../foundations/041-clipboard-service-architecture.md) (clipboard
model this sits inside), [ADR-005](../foundations/005-typescript-rust-responsibilities.md)
(TypeScript/Rust split this re-affirms)

---

## Context

Notes carry terminal-copy artifacts. Coding agents (Claude Code, etc.) render
markdown as streams; copying a result back yields ANSI codes (`ESC[0;32m`),
spinner and truncation chrome (`✻ Cogitating…`, `… +47 lines`), status glyphs
(`⏺ ● ⎿`), terminal cycle-markers (`a.`/`b.`), quote bars (`▎`) in place of
`>`, line-numbered output, and word-wrap splits mid-sentence. Pasting that
into a note is noise and occasional corruption.

An earlier approach considered cleaning the text at the clipboard layer
(`shared/clipboardService.ts`). That is the wrong seam: the service is a pure
platform abstraction (ADR-041) that should never transform content, and any
single-surface clean would not cover every insert path.

## Decision

1. **Clean at the single choke point.** Every editor paste already funnels
   through the CM6 `pasteExtension` handler (keybindings prevent default
   Ctrl/Cmd+V → `editor:paste` → `clipboardService.readText()`, then a
   synthetic `ClipboardEvent`). One cleaned copy of the text is computed at
   the top of the handler and threaded into every branch (plain, HTML→md,
   URL wrap, attachment fallback) so flavors never disagree.

2. **Two levels, `cleanPaste(text, { format })`** in
   `packages/editor/src/input/paste-cleaner.ts` (pure, zero deps):
   - **safe** (always on, Ctrl/Cmd+V): mechanical artifact stripping that
     never reorders or drops content — CR/CRLF resolution, C0 controls, ANSI
     CSI/OSC/bare-ESC/orphaned SGR, unicode whitespace, zero-width/chrome
     glyph prefixes (⏺⏵⎿●○◉◆◇), trailing terminal padding, uniform dedent.
   - **format** (user-invoked, Ctrl/Cmd+Shift+V → `editor:paste-formatted`):
     additionally rebuilds structure the terminal destroyed — `▎` bars →
     `> `, line-numbered runs → fenced code, cycled list markers →
     numbered lists, message-run separation with blank lines, wrapped-prose
     reflow. Aggressive because the user asked for it; heuristic ceilings are
     marked `ponytail:` in code.

3. **TypeScript, not Rust or WASM.** The ADR-005 bar is not met — the
   workload is one bounded clipboard payload through a handful of linear
   regex passes (microseconds), while a Tauri IPC round trip costs ~1–5ms and
   the WASM bridge drains string-heavy transforms (measured: hand-tuned WASM
   JSON.parse was ~25% slower than V8; OpenUI measured 2.2–4.6× end-to-end
   after dropping WASM). The feature is also purely webview-integrated
   (CM6 pipeline). `graph_sim`, `frontmatter`, and search stay in Rust —
   this does not move anything.

4. **No new dependencies.** Node's `stripVTControlCharacters` is not
   available in a webview; `strip-ansi`/`ansi-regex` carry a ReDoS CVE
   (2021-3807) plus a 2025 supply-chain incident and cover one of the eight
   transforms. Hand-rolled linear regexes (no nested quantifiers) with a
   fast-skip pre-scan.

5. **Format selection rides the clipboard out-of-band.** `FORMAT_PASTE_MARKER`
   (`application/x-basalt-format-paste`) is set on the synthetic
   `DataTransfer` by `editor:paste-formatted`, mirroring the existing
   `RGBA_PASTE_DIMS_TYPE` pattern.

## Consequences

- Plain paste no longer inserts ANSI/UI garbage anywhere the editor pipeline
  applies; canvas and other surface pastes are out of scope.
- Format paste makes agent output paste as proper markdown — quotes, fenced
  file listings, numbered lists, readable paragraphs.
- `shared/clipboardService.ts` remains a pure abstraction; the whole feature
  lives in `packages/editor` (vitest-testable with no backend) plus two
  keybindings/command registrations.
- Trade-off accepted: heuristic passes (gutter detection, prose reflow) can
  misfire on rare inputs; because safe mode runs always but never rewrites
  content, the baseline is conservative, and the aggressive mode is opt-in
  per paste.
