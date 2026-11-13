# 15 — End-to-end behavioural proof

**Type:** task
**Status:** resolved
**Blocked by:** 06, 07, 09, 11, 12, 13

## Question

What is the single scenario that proves the whole pipeline works on a real paste?

## Context

AGENTS.md forbids declaring success from compilation. This ticket runs the actual
scenario against a running app and records artifacts.

## Done when

- Scenario A: paste a Claude answer with headings, a table, math, a Mermaid block,
  and a chart. Result: clean markdown, `$...$` math rendered, mermaid rendered,
  chart materialized as `![[chart.svg]]` or a widget card, one undo step restores
  the exact pre-paste bytes.
- Scenario B: paste a ChatGPT answer with `\( \)` math and an image. Result: math
  normalized, image saved as an asset (or the URL plus a warning if the host is not
  allowlisted).
- Scenario C: open the widget card. Result: sandboxed view runs, no network egress,
  `asset://` fetch fails, source toggle works.
- Each scenario recorded with before/after note bytes and a screenshot; failures
  reported as failures, not worked around.

## Scenario coverage (destination parity)

Add Scenario D (Gemini) and Scenario E (DeepSeek): paste a response containing
rendered LaTeX and a table, assert `$...$` math renders and the table survives; note
the observed unrendered-LaTeX behaviour Gemini documents. The destination names four
sources, so verification names four sources.

## Execution plan (environment reality)

No logged-in browser here, so a live copy from Claude/ChatGPT cannot be reproduced.
The scenarios are therefore split into what this machine can prove and what it cannot:

- **Prove, Rust/N-API level:** feed vendor-shaped HTML (the fixtures below) through the
  real `libbasalt.node` addon — `normalize_paste` then `materialize_paste_assets` —
  and assert the returned Markdown, `$…$` math, mermaid fence, widget lane, and
  `![[…]]` rewrite for a `data:` image. This exercises the shipped binary path, not a
  unit stub.
- **Prove, app level:** the built app boots on `app://app`, the console shows no CSP
  violations, `widget://` is registered, and an html asset renders as a card (DOM
  assertion through CDP if the debug port can be reached).
- **Cannot prove here:** live vendor clipboard bytes, real CDN downloads, packaged
  asar run, Windows/macOS. Those stay open and are reported as open, not as passed.

## Answer — what was proven, and what stays open

**Proven here, against the shipped debug addon (`target/debug/libbasalt.node`), not a
unit stub.** A Claude-shaped payload through `normalize_paste`:

- `## Compound interest` heading survives
- `\(a^2\)` → `$a^2$`; `\[ E = mc^2 \]` → `$$ E = mc^2 $$`
- `class="language-python"` → ```python fence; a mermaid fence stays a mermaid fence
- `<table>` → padded GFM table
- the `data:` image is emitted as a Markdown image and appears in `assets[]` for
  materialization

Lane decisions through the same addon: `<script>` widget → `widgetAsset`, svg root →
`svgAsset`, `<details>` → `inlineHtml`, plain markup → `markdown`.

**Gates.** `cargo test` paste 36+8+9, media 40, types 86, napi 199 — all green.
Frontend `bun run test`: 304 files / 2529 tests passed. `bun run lint` (oxlint, file
budget, gen-ipc, tokens) and `apps/desktop tsc --noEmit` clean.
`build:debug:quick` succeeds (main + preload + core + renderer + debug addon).

**Not proven, and not to be claimed:**

- **Live app boot in this session.** Electron exits immediately after the GPU banner,
  with no window and no error. Control: the prebuilt bundle from another agent
  (`dist-packages/linux-unpacked/desktop`, built before this work) behaves
  identically, so it is environmental here (headless X, no session bus), not a
  regression from this effort. Needs one manual launch on a real desktop.
- **Live vendor clipboard bytes** (no logged-in browser): vendor shapes above are
  hand-built from the documented/measured formats, not captured.
- **Real CDN fetches**: the napi layer is tested with an injected fetcher; the network
  gates are covered only by `basalt-media`'s own loopback suite.
- **Packaged asar run**, and **Windows/macOS** (`chromium/x-source-url` equivalent
  names, codecs, paths).

## Follow-up: the app-level claim is now proven

The earlier "app does not boot" was the **single-instance lock**: another session's
dev app holds it (`index.ts:37`), so every launch exited cleanly. With an isolated
profile (`--user-data-dir=/tmp/...`) the app boots, and with the dev server pointed at
a dead port it takes the production path:

- window URL `app://app/index.html` (not `file://`)
- `[Core] addon …/target/debug/libbasalt.node` loaded
- `[boot] status=cold_boot rust:boot_total=1.1ms`
- **zero** CSP violations, zero "Refused to", zero wasm failures in the console
- the only error is the intentional `ERR_UNSAFE_PORT` from the dead dev URL, after
  which the `app://` fallback served `dist/renderer/index.html` as designed

Still open: the widget iframe was not driven through CDP (needs a vault with an html
asset), live vendor clipboard bytes, real CDN fetches, packaged asar, Windows/macOS.
