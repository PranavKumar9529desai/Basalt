# Prompt-parity visual gate

State-pinned before/after screenshot harness for the prompt surfaces (command
palette, quick switcher, shared file picker, template picker, canvas pickers and
the Search modal header). It runs against the packaged `VITE_BENCH=1` binary
on a deterministic fixture vault, writes a per-state manifest, and diffs two
captures with the shared PNG/SSIM utility (`scripts/parity/diff.ts`).

## Commands

Run from the repo root. The packaged bench binary must exist at
`apps/desktop/dist-packages/linux-unpacked/desktop` (or pass `--binary`); build
it from the target commit with `bun run build:bench` before capturing. The
baseline artifacts live under `.basalt/artifacts/prompt-parity-gate/` (ignored
by git); the old `.basalt/artifacts/prompt-parity/` sets are reference-only.

```bash
# 1. Baseline (no product code changes; captures all 39 states)
bun scripts/parity/prompt-parity.ts capture --tag baseline

# 2. Candidate after a migration slice
bun scripts/parity/prompt-parity.ts capture --tag candidate

# 3. Compare — exits nonzero on missing states, dimension mismatches,
#    metadata drift, vault drift, or threshold breaches
bun scripts/parity/prompt-parity.ts compare \
  --baseline baseline --candidate candidate
# report: .basalt/artifacts/prompt-parity-gate/comparisons/baseline--candidate/{report.md,report.json}

# 4. Pure comparator selftest (no app launch)
bun scripts/parity/prompt-parity.ts selftest
```

Optional flags:

- `capture --root <dir>` — artifact root (default
  `.basalt/artifacts/prompt-parity-gate`).
- `capture --calibrate-css <css>` — inject calibration-only CSS into the
  capture page; recorded in the manifest as `calibration`. Comparison rejects
  any capture with calibration CSS so it cannot become a baseline or candidate.
- `capture --keep-profile` — keep the temporary isolated profile directory.
- `compare --out <dir>` — report directory; `--min-ssim`, `--max-changed-pct`,
  `--tolerance` override the default gate (any override needs a comment and
  human approval; the report records the thresholds used).

Exit codes: `0` all checks passed, `1` a state assertion/capture/comparison
failed, `2` CLI usage error (unknown command/flag, missing value, no command).

## What is pinned

Each capture:

1. Generates two deterministic fixture vaults under the tag directory:
   `vault/` (54 files: 12 primary notes + 30 reference notes, 5 templates,
   1 canvas, 6 assets) and `secondary-vault/` (one note). `env.vault.sha256`
   and `env.vault.fileCount` identify the pristine fixture.
2. Seeds state through the running app's own actions, then **relaunches** on the
   persisted workspace snapshot so every surface hydrates the same state:
   - 8 open tabs with `Projects/Project Atlas.md` active; MRU recents order
     `Project Atlas → Prompt Board.canvas → Beta Roadmap → Scratchpad →
     Reference Note 01 → Reading Queue → Meeting Notes → Alpha Plan`.
   - Template recents `Meeting.md → Weekly Review.md`.
   - Command recents `file:copy-relative-path → editor:save → search:open →
     templates:insert`.
   - Pins `Insert Template → Open Settings → Create New Note`.
   - A second registered vault with a deliberately long display name for the
     palette vault step and active-badge state.
   `env.seed` records the open tabs, active tab, MRU recent files, template
   recents, pinned commands, command recents, template list, template folder
   and canvas path.
3. Launches the packaged bench binary with an isolated temporary profile
   (`XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`), X11 background
   flags without focus/workspace activation, and `BASALT_CDP=1`.
4. Pins every state: explicit CSS viewport (`1280x900` wide, `520x760` narrow),
   device pixel ratio `1` (capture scale `2`), light/dark theme, emulated
   `prefers-reduced-motion`, fonts ready, settled finite animations, pointer
   moved neutral (`env.pointer.neutral` is `{x: 2, y: 2}`; hover states move
   to the row center and each state records its last pointer position), and a
   capture-only `caret-color: transparent` style.
5. Asserts before every screenshot: dialog visible, input present and focused,
   listbox present, not loading, query, exact rendered row count, selection
   index, `aria-activedescendant`, exact/range `scrollTop`, plus
   state-specific checks (selected row/id/pin, highlight spans, create-row
   presence, ordered text, placeholder, pin pressed state, segmented-control
   value, dialog inside viewport). Any mismatch fails the run; states never
   silently skip.
6. Writes `screenshots/<state>.png` and `manifest.json` with state name,
   surface, selector, file, SHA-256, bytes, clip, viewport, scale, margin,
   theme, reduced motion, query, row count, selected index/row/height, active
   descendant, scrollTop, visible row ids, pointer position and expected
   assertions.

`manifest.env` records git HEAD/dirty flag, binary path + `bench-meta.json`
(`viteBench`, `gitHead`, `builtAt`), platform/arch/Bun, fixture fingerprint,
neutral pointer pin and the structured seed fixture. Capture fails if the
binary's `bench-meta.json` `gitHead` differs from the source git HEAD. A
comparison also fails if either capture is not from a `VITE_BENCH=1` binary,
if a binary provenance `gitHead` does not match its capture's git HEAD, if a
calibration capture is supplied, or if the two manifests' fixture fingerprints,
file counts, seed fields or neutral pointer pins differ.

## State matrix (39 states)

- **Command palette:** `palette-empty` (pinned + recent + tail ordering),
  `palette-filtered` (highlights/categories/shortcuts), `palette-pinned-selected`,
  `palette-hover-row` (pointer hover selects without scrolling),
  `palette-no-match`, `palette-step-vault-initial`,
  `palette-step-vault-filtered` (badge/highlight/category),
  `palette-step-vault-no-results`, `palette-step-vault-long-name`,
  `palette-far-down` (keyboard scroll/selection), `palette-narrow`,
  `palette-light`, `palette-reduced-motion`.
- **Quick switcher:** `switcher-empty` (MRU recents merge + cap),
  `switcher-filtered`, `switcher-partial-create-hidden`,
  `switcher-create-fallback` (selected create row),
  `switcher-collision-create-hidden`, `switcher-tab-drill` (Tab fills/reruns),
  `switcher-long-filename` (wrapped row), `switcher-far-down` (keyboard scroll),
  `switcher-narrow` (wrapped footer), `switcher-light`, `switcher-hover-row`.
- **Template picker:** `template-unfiltered` (recents ordering),
  `template-filtered` (highlight), `template-no-match`, `template-narrow`.
- **Search modal header:** `search-empty`, `search-results`, `search-narrow`.
- **Canvas note picker:** `canvas-note-unfiltered`, `canvas-note-filtered`,
  `canvas-note-no-match`.
- **Canvas asset picker:** `canvas-asset-all`, `canvas-asset-kind-image`,
  `canvas-asset-filtered`, `canvas-asset-no-match`, `canvas-asset-narrow`.

Loading/error states that cannot be triggered deterministically stay out of the
pixel matrix and remain covered by structural/agent tests.

## Gate thresholds and triage

Default failure thresholds (recorded in the manifest): `SSIM >= 0.9999` and
`changedPixels <= 0.01%` at pixel tolerance `3`. Missing state, unexpected
state, missing image, PNG dimension mismatch, metadata drift (selector,
viewport, theme, reduced motion, query, scale, margin, row count, selected
index, active descendant, scrollTop), vault fingerprint mismatch, seed/pointer
mismatch, binary provenance mismatch, calibration capture, or a missing PNG all
fail regardless of pixel thresholds.

A passing threshold is a detector, not sign-off: inspect before/after pairs for
every state after each slice. Any sub-threshold drift is still triaged.

## Calibration procedure

- Recapturing the same unchanged build under a second tag and comparing it with
  the first capture exercises the capture/compare path; inspect the report for
  per-state SSIM and changed-pixel values.
- Capturing with `--calibrate-css` exercises the pixel-diff detector on a
  deliberately altered layout. Calibration captures are tagged in the manifest
  and are rejected by `compare`.
- `selftest` has no app launch: it checks identity, changed pixel, missing/extra
  state, dimension mismatch, metadata mismatch (including row count, selected
  index, active descendant and scrollTop), missing image file, vault mismatch,
  seed mismatch, binary provenance mismatch and calibration rejection through
  `compareCaptures`.
