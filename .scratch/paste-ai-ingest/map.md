# Map: Paste from AI tools into Basalt

## Destination

A paste from Claude, ChatGPT, Gemini, or DeepSeek lands in a note as clean
Basalt Markdown plus materialized assets plus sandboxed widgets, with measured
provenance, zero-network paste by default (allowlisted media fetch being the
only exception), and no silent loss. Shipped on Electron 45 with evidence-backed
CSP and iframe contracts, and with the Tauri-era paste/HTML ADRs reconciled.

## Notes

- Skills every session should consult: `writing-for-agents` (docs), `code-review`,
  `security-reviewer` is a review agent, not a skill.
- Repo rules that bind this effort: `AGENTS.md` (pre-flight: read `CONVENTIONS.md`,
  run `bun run lint` as baseline), anti-shadow rule (delete the JS Turndown path in
  the same cutover, never ship two converters), behavioural probe contract (no
  "fixed" claims from compilation alone).
- Verified on this machine (Electron 45.2.1 / Chromium 156.0.8078.75, Linux X11):
  - `srcdoc` iframes inherit the embedder CSP; inline script blocked; cannot be relaxed.
  - Real-URL custom-scheme iframes do NOT inherit the parent CSP; the response CSP applies.
  - Parent `frame-src` must name the widget scheme or the frame is refused.
  - `sandbox="allow-scripts"` gives an opaque origin (`self.origin === "null"`), no
    storage, no parent DOM.
  - `frame-ancestors app:` is honoured; `'none'` blocks.
  - CORRECTED after review: the probe's "Cross origin requests are only supported
    for protocol schemes" error came from a target scheme registered with
    `corsEnabled: false`. The real invariant is: cross-origin `fetch()` to a custom
    scheme works when that scheme sets `corsEnabled: true` — which `asset://` does
    (`protocol.ts:11-18`), and the renderer relies on it. A widget's protection is
    `connect-src 'none'` alone, never the scheme list.
  - The shipped renderer runs on `file://` (`loadFile`, `main/index.ts:144`), so the
    probed `frame-ancestors app:` has no matching ancestor in the real app. Gated by
    ticket 16.
  - Electron main `clipboard.read()` exposes text/plain, text/html and raw OS formats;
    Linux Chromium writes the source URL as `chromium/x-source-url` (raw UTF-8).
  - The app currently has NO renderer CSP anywhere in `apps/desktop`.
- Evidence files from the probes: `/tmp/omp-probe-electron/results2.json`,
  `results3.json` (probe harness is throwaway, not committed).
- Paste entry (verified after review): `Cmd/Ctrl+V` is bound at app level
  (`keybindings.json:38`) and routed through `editor:paste` -> `routePaste()` in
  `shared/commands/editorCommands.tsx`, which today carries `text/plain` and image
  bytes but NOT `text/html`. The CM6 paste handler itself is synchronous; it reads
  the HTML, prevents default, then upgrades asynchronously. `packages/editor` is
  IPC-free and React-free inside CM6 widgets.
- Two independent reviews (structural + security) were run against this map on
  2026-11-13; their findings are folded into tickets 01/04-13/15/16/17. The map's
  measured-facts block above already reflects the corrected fetch/CSP claims.
- Parallelism cap: 4 concurrent agent worktrees. Heavy commands run under
  `scripts/with-limits.sh`.

## Decisions so far

- Destination fixed: Markdown-first paste with four lanes (markdown, inline HTML,
  small static; SVG asset; HTML widget asset). See `issues/05-lane-classifier.md`.
- Widget primitive fixed: `widget://` privileged scheme + `protocol.handle` response
  CSP + `sandbox="allow-scripts"`; `srcdoc` and `<webview>` rejected, `WebContentsView`
  reserved for a full pane. See `issues/10-widget-scheme-and-csp.md`.
- Widget placement: card in the note for v1, sandboxed view opens in the existing
  asset leaf (`app-shell/views/AssetView.tsx`). Inline iframe embed stays fog.
- Media policy: no network at paste except an allowlisted download
  (`claudeusercontent.com`, `images.openai.com`, `oaiusercontent.com`,
  `googleusercontent.com`, `ggpht.com`), content-addressed into the existing
  attachment placement rules. `images.openai.com` was added after the plain-text
  corpus showed ChatGPT images pointing at it; it is listed as a host, never as
  the whole `openai.com` domain.
- Paste conversion moves to Rust (`htmd`, the Turndown port) behind the host
  clipboard read; the JS Turndown path is deleted at cutover.
- Provenance is read, not guessed: host reads `chromium/x-source-url`
  (Linux) / `org.chromium.source-url` (macOS); class-name fingerprints are fallback only.
- Text lands immediately, rich upgrade is async, one undo step.

- Security review (independent, 2026-11-13) found four blockers now written into
  tickets 01/10/11/12: opaque widget ids (no decoded paths), `html` assets must never
  resolve to `asset://`, the `frame-ancestors` ancestor must be a real origin
  (ticket 16), and widget self-navigation must be intercepted.
- `asset://` today serves absolute paths and sets `bypassCSP`
  (`protocol.ts`), so it is both a pre-existing file-read primitive and a CSP
  escape hatch. Tickets 01/10 shrink it; fixing it fully is its own decision.

- Renderer origin decided: `app://` scheme, packaged renderer loaded from it, dev on
  the Vite server with a relaxed policy. See `issues/16-app-origin-decision.md`.

- Asset sniffer moved to `basalt-types` (ticket 17, commit 4a67eb28), so the media
  crate can reuse one table instead of duplicating magic-byte logic.

- Ingest crate landed with the fixed public surface and a parity baseline; tables
  are the one accepted deviation from Turndown (GFM table instead of flattened
  paragraphs). See `issues/03-paste-crate-parity.md`, commit `d5d03ff1`.

- ADR-105 (paste ingest) and ADR-106 (widget embedding) are accepted, and the
  Tauri-era ADRs (019/041/050/084) are amended rather than rewritten. See
  `issues/14-adr-and-doc-debt.md`, commit `22e7041d`.

- Renderer CSP is live on `app://` with hash-allowlisted boot scripts, `asset://`
  enumerated instead of `bypassCSP`, a dev-only relaxed policy, and a `will-navigate`
  guard. See `issues/01-csp-baseline.md`, commit `3aa5a6e8`.
- `asset://` reading is still possible from the renderer (`connect-src asset:`) for the
  Copy-image path; moving that read behind the host bridge is the follow-up that lets
  the directive tighten to `'self'`.

- Ingest is complete end to end: rules, classifier, media fetch, widget scheme.
  Commits `746b0fe4`, `75f699f5`, `5dc2d5b4`, `33e53418`.
- Media crate uses `ureq` (already in the workspace) rather than `reqwest`; the
  pinning resolver is the reason it works, and gzip is decoded by us so the byte cap
  counts decompressed bytes.
- Widget ids are process-lifetime: bounded to 256 and scoped to the active vault.

- Paste is wired end to end: host payload -> platform -> `normalize_paste` -> editor,
  Turndown deleted, one undo step. Commit `f0c40456`.
- Widget assets are first-class: card in the note, `resolveAsset` refuses `asset://`
  for html, mint transport in place. Commit `99fed280`.
- Remaining code paths: media materialization (09), the leaf (12), then the end-to-end
  proof (15).

- End-to-end proof at the N-API boundary: vendor-shaped HTML through the shipped
  addon yields the expected Markdown, math, fences, table and asset plan; all four
  lanes classify correctly. Full gates green (304 test files / 2529 tests, oxlint,
  gen-ipc, tokens, tsc, `build:debug:quick`). See `issues/15-integration-verification.md`.
- Open, explicitly not claimed: live app boot in this headless session (the prebuilt
  bundle from before this work fails identically, so it is environmental), live
  vendor clipboard bytes, real CDN fetches, packaged asar, Windows/macOS.

- Paste UX shipped (ticket 13): provenance, lane labels, one-line warnings, two
  settings via the `PastePolicy` seam. Commit `9dc1b756`.
- Implementation review ran and found four issues; all fixed in `b14378dc`
  (unconfined `file://` read, unconfined `asset://`, packaged `file://` fallback,
  widget serve-time escape) plus a dev-CSP origin compare. The SVG trust flag is now
  documented as intentionally unpersisted instead of silently unused (`13b6d841`).
- The two nits from that review are closed later in this map: the embed rewrite is
  scoped to the pasted span, and the widget navigation guard was measured in a
  live frame (and the claim corrected where the measurement disagreed).
- Repo incident: `.git` objects for the ticket-13 commit plus the branch ref were
  truncated to zero bytes mid-write. Ref restored to `2acc8ec9`, commit re-created;
  the worktree content was intact throughout.

- Review loop run as the user asked: `code-review` (Standards + Spec) and
  `ponytail-review`, after the security and structural passes. Nine fixes landed in
  `26acaf71`: the asset lanes finally materialize as files, the tree classifier's
  missing 16 KiB cap, alt text preserved on materialized images, math state across
  inline elements, the 0-byte reservation on a failed write, duplicate
  classification, banner/ticket/TODO comments, BMP sniffing unified, and embed
  rewrites scoped to the pasted note. ADR-105/106 corrected in `408328d9`.
- Rejected with reason: vendor data files (no captured defect justifies them;
  `tests/vendor_shapes.rs` pins the shapes), citations-to-footnotes (a `[^1]` without
  a definition renders literally), and the string scanner (kept as the parse-failure
  fallback).

- Second action round (the reviewer's open spec items, not rejected ones):
  - **List repair landed** (`rules/list_repair.rs`), HTML-derived pastes only:
    task-list checkboxes keep their state (`- [x]`), the marker gap closes to one
    space so the vault task scanner sees it, and a vendor `<li><p>` parent/sub-list
    pair stays tight while a genuine multi-paragraph item keeps its blank line.
    Fences come from the canonical `code_spans` splitter, and an indent that
    CommonMark reads as an indented code block is never joined.
  - **Remote-image chip landed**: a non-materialized `![](https://…)` is a chip with
    one explicit `Save` action (host allowlist, same endpoint); it never loads in
    place, and a refused host leaves the document unchanged.
  - **OOPIF answered by measurement** (Electron 45.2.1 on Linux X11, shipped
    scheme + CSP + `sandbox="allow-scripts"`): the widget frame runs in its own
    renderer process. Widget CPU cannot block the editor there; Windows/macOS and
    the packaged build remain unmeasured, so the claim is scoped to what was run.
  - **Embed rewrite scoped**: a rich paste reports the text it actually landed
    (`OnPasteLandedFn`), and the detached image upgrade rewrites only that span;
    an identical URL elsewhere in the note is left alone. Whole-note remains the
    fallback when the landing moved.
  - **Navigation guard measured in a live frame**: an unknown `widget://` id is
    cancelled by the host guard and the frame stays put; `http(s)` never reaches
    the guard because the renderer CSP blocks it (`ERR_BLOCKED_BY_CSP`, no
    request), leaving the frame on the blocked URL. A widget can blank its own
    leaf only. Guard claim and ADR-106 corrected.

- **Widget carving landed** (`crates/basalt-paste/src/carve/`): a paste whose
  lane would be `widgetAsset` is first split into Markdown plus small widget
  islands. Detection is structural (control/canvas/frame/custom element → its
  prose-free wrapper), not vendor-specific; task checkboxes stay Markdown. Each
  island is a standalone HTML document (`<!doctype html>` + document `<style>`
  blocks + owner subtree), written through the existing attachment policy, and
  the Markdown carries a `U+E001<index>U+E001` sentinel that the renderer swaps
  for `![[path]]` after the write. Fallbacks: a paste that is only a card stays
  a whole widget; external `<script src>`/`<link>`/`<iframe>` disqualifies an
  island; assets are planned after carving so island images are not downloaded.
  Probe at the N-API boundary: a Claude-shaped fixture (heading/table/details +
  two cards) → `lane: markdown`, 2 islands, text preserved, no whole artifact.
- **Diagrams and plain-lane images** (same round): a rendered `<svg>` with text
  or image semantics becomes an SVG island (`![[diagram.svg]]`); SVG tags joined
  the static routing list so a textless icon no longer forces the widget lane.
  In the plain lane, image links on `images.openai.com` become images, assets are
  planned from the converted Markdown, and generated SVG stylesheets are dropped
  (`css_noise`): the 43.8 KB ChatGPT plain sample shrank to 17.1 KB of real text
  with six image assets planned. The dev app must be restarted to load a rebuilt
  addon — the running instance predated every one of these changes.

## Not yet specified

- Inline widget embeds inside the note body (deferred until the card proves demand).
- Windows and macOS source-url format names, and whether real site copies always
  emit the flavour (Phase-0 corpus on those boxes).
- Chart spec to Basalt-native chart conversion (vs storing the widget HTML as-is).
- Obsidian interop: what an exported `.md` containing `![[x.html]]` looks like there.
- Widget re-paste semantics beyond immutable content-addressed assets (versioning UI).
- Whether the plugin iframe leaf (ADR-050) should move to its own CSP now or later.
- Whether `asset://` should stop serving absolute paths and drop `bypassCSP`
  (pre-existing weakness, multiplies every other finding).


## Out of scope

- Fetching arbitrary URLs at paste, or any allowlist beyond the four media hosts.
- Rendering untrusted widgets with a `postMessage` bridge back into the app (no
  vendor widget needs it; the bridge is a later, separate capability decision).
- Reworking the PDF asset preview path.
