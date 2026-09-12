# Browser Repro Harness — Headless-DOM Debugging for the Editor

> **Load when:** debugging a *visible / layout / scroll / geometry* defect in the
> editor (CodeMirror 6) — scroll jumps, viewport drift, block-widget height,
> fold/collapse reflow, click/typing/paste/DnD gestures whose outcome depends on
> real DOM. This is the reusable recipe; `packages/editor/tests/browser/` is the
> working reference implementation.
>
> **Why it exists:** unit tests (jsdom) have no real geometry, and `bun run dev`
> (Tauri window) is subjective and slow. This harness reproduces a bug once in
> headless Chromium and then asserts the regression forever — with
> *screen-space* verdicts (did the visible content move?) instead of raw numbers.

---

## 1. The technique — six mechanisms that make it work

| Mechanism | Why it exists | Where |
| --------- | ------------- | ----- |
| `bun build --define 'import.meta.env.DEV=false'` | Bundling the editor package *outside* Vite: `import.meta.env.DEV` throws at runtime (`preview/live-preview.ts`, `preview/collector.ts`, `preview/tag-marks.ts`). | build line in `run.sh` |
| rAF shim (`requestAnimationFrame → setTimeout(16)`) | `chromium --virtual-time-budget` advances timers but fires a real rAF **exactly once**. CodeMirror's measure loop is rAF-driven; routing frames through `setTimeout` makes virtual time advance through them. | top of every scenario (harness currently shims `window.on` before importing CM) |
| `--dump-dom` + `<pre id="repro-result">` JSON | No Playwright/Puppeteer in this repo. The page commits a typed JSON object into a `<pre>`; Chromium serializes it; the scanner extracts it. | end of scenario run |
| `scan.ts` extractor | `--dump-dom` HTML-escapes `<pre>` text; the extractor unescapes and parses it, then prints a verdict table. | `tests/browser/scan.ts` |
| one-command `run.sh` (server + Chromium in one bash invocation, always `kill $SRV`) | Background servers die when the bash tool call ends; keeping server, browser, and scan in a single script makes it reproducible. | `tests/browser/run.sh` |
| screen-space verdict + suite determinism | `scrollTop` can move ±100 px while the visible anchor is perfectly stable (CM re-anchors to its height map). Judge with *fold-glue* (`topY` drift ≤ 4 px), not raw `dScrollTop`. | `scan.ts` verdict + `repro.ts` measurement |

Console output from the page surfaces on stderr with
`--enable-logging=stderr --v=0` as `[INFO:CONSOLE(n)] "<text>", source: ...`.
This is how `console.log` debug lines are read without a devtools harness.

---

## 2. Reference implementation: the `</>` scroll-jump hunt

The matrix that this documentation was extracted from. Every defect-fix attempt
ran through it.

```
packages/editor/tests/browser/
├── repro.ts        scenario: 20 cases (table / dql / tasks / embed ×
│                   top / mid / midTopGap / bottomLast / bottomWithTail),
│                   mounts createEditorExtensions + fixed 600×900 pane,
│                   positions the fold, dispatches a real mousedown on
│                   .cm-code-btn-toggle, commits before/after JSON
├── index.html      page shell (host div + <script type="module" src=./dist/repro.js>)
├── scan.ts         dump-dom → #repro-result → verdict table (glued/clamp/JUMP!)
├── run.sh          ENTRY/CASE/PORT/BUDGET/CHROMIUM env knobs
└── dist/           build output (generated; rebuilding in run.sh)
```

How a case is structured (this shape is the template for new scenarios):

1. **Build a fixture document** around the block under test with `above` /
   `below` filler paragraphs so the fold can be positioned at a placement.
3. **Mount the real editor** with `createEditorExtensions(config)` + a
   deterministic size theme (`.cm-scroller { height: 100% }`, fixed pane).
   Stub the app-provided `runQuery` / `runTasksQuery` / `resolveAsset` /
   `onFetchLinks` etc.
4. **Wait for the widgets to fully render** (`waitHeightStable`: async DQL /
   tasks render loading stub → full result; a cold cache would otherwise leave
   the fold positioned against a mid-render height).
5. **Position the fold** (`setScroll`), measure `before` (scrollTop /
   scrollHeight / `view.coordsAtPos(block)` screen Y / viewport / clamp state).
6. **Drive the gesture** with a real DOM event (`dispatchEvent(mousedown)`).
7. **Settle** past the measure loop, measure `after`, commit
   `{ before, after, dScrollTop, topY drift, shrink, collapsed, clampAfter }`.
8. **Verdict** (in `scan.ts`): `glued` = block's screen `topY` moved ≤ 4 px;
   `clamp` = expected near-bottom reflow (see §5); otherwise `JUMP!`.

---

## 3. Recipe for a NEW debugging task

1. **Copy the shape, not the code.** New scenario file
   `packages/editor/tests/browser/<scenario>.ts`; reuse `index.html`,
   `scan.ts`, `run.sh` (`ENTRY=<scenario>`). Only one `#repro-result` `<pre>`
   per page.
2. **Make a tiny, purely-internal config.** If the bug is inside the editor
   package, `createEditorExtensions` + a fixture is enough. If it spans a
   feature, stub the backend surface (`runQuery`, `resolveAsset`, …) with
   fixture responses — never open a Tauri IPC from the harness.
3. **Decide the bug predicate first.** What is a PASS? Prefer a screen-space
   predicate (e.g. "the line that was at fold-top stays within 4 px") over an
   implementation number (`scrollTop`). Write the verdict into the JSON and
   print it from a small scanner block so failures are one command away.
4. **Drive the real gesture.** `dispatchEvent(new MouseEvent("mousedown",
   { bubbles: true }))` works for toggle buttons; typing/paste need selection +
   `dispatchEvent(new InputEvent(...))` guarded by `ignoreEvent`. If the loop
   needs many frames (CM measure), the rAF shim is mandatory.
5. **Settle deterministically.** `settle(ms)` + `nextFrames(n)`; wrap any
   async rendering in the `waitHeightStable` pattern and pre-warm caches if
   ordering could differ between a single-case run and a full matrix.
6. **Single-case iterate, matrix-regress.** `CASE=<id>` filters the run while
   preserving the same warm-cache setup, so a one-line debug loop and the full
   matrix always agree (cold caches visibly disagreed before pre-warming).
7. **Keep it green and committed.** `bun run lint` + `bunx tsc --noEmit -p
   packages/editor/tsconfig.json` cover harness + source; the matrix is a
   regression suite, so keep the accepted behaviors explicit (a row labelled
   `clamp` is intentional, a `JUMP!` is not).

---

## 4. Running

```bash
cd packages/editor
./tests/browser/run.sh                     # full repro matrix
CASE=dql-bottomLast ./tests/browser/run.sh # one case
ENTRY=my-scenario ./tests/browser/run.sh   # another scenario file
CHROMIUM=/snap/bin/chromium ./tests/browser/run.sh   # non-default binary
PORT=8899 BUDGET=30000 ./tests/browser/run.sh        # ports/budgets
```

Reading the verdict table (columns): `dScrollTop` is the scrollbar delta;
`topY before→after` is the block's fold-relative screen Y; `dRef` is the
anchor line below the block (null when none); `shrink` is the measured widget
height that collapsed; `collapsed/caretAtStart` assert the gesture really
happened.

---

## 5. Known constraints & settled decisions

- **Bottom-of-doc collapse clamp is accepted behavior.** When a widget at max
  scroll collapses, the doc bottom is pinned (CM scrolled-to-bottom anchoring)
  and the browser clamps `scrollTop` — the fold-top reflows. This is standard
  CodeMirror/Obsidian behavior and is **not** fixable by scroll-anchor math
  (no scroll room below the fold). The harness marks it `clamp`, not `JUMP!`.
- **`scrollPastEnd()` must not be used** for adding bottom padding: in a
  fixed-height editor it collapses the drawn viewport to one line (CM issues
  #1200 / #964 family). Verified by measurement.
- `scrollSnapshot()` (capture → collapse → replay) is CodeMirror's sanctioned
  compensation for height-map-shifting transitions (fold/unfold, widget
  swap). It pins the fold for every in-body collapse; only the near-bottom
  clamp escapes it.
- **Cold vs warm async widgets.** DQL/tasks widgets render via an async
  cache; a fresh process (`ENTRY` while iterating) differs from a warmed one
  unless the scenario pre-warms caches and waits for height stability.
- **Chromium quirks:** `-o /dev/null` cannot be combined with `--dump-dom`
  ("Multiple targets are not supported in headless mode"); always keep
  `--no-sandbox --disable-gpu` for headless determinism; `--virtual-time-budget`
  needs to exceed the scenario's total `settle` time.

---

## 6. Where this knowledge lives

- Recipe + constraints: this file.
- Working implementation: `packages/editor/tests/browser/` (`repro.ts`,
  `scan.ts`, `run.sh`).
- Found-new-bug? Start at §3, keep the scenario as the regression test, and
  update this file with any new constraint you hit.