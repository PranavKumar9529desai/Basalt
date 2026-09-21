# How high-performance editors hit low open latency

> Research question: **what patterns do the fastest editors/note apps use to keep
> file/cold-note open at (or below) ~100-200ms at scale, and what role does Rust
> play?** Every claim is cited to a primary source (source code, official docs,
> team blog posts, staff forum answers). Secondary/inferred claims are marked
> `(inferred)`.

Context this research grounds in (Basalt, measured): a 100KB note cold-opens at
**~180ms p95** at 25k notes, with **~90ms of that window being main-thread-busy**
(React commit + GC), not disk or IPC — see `notes/note-open-trace.md` starve
probe. So the question is not "is the read slow" but "how do the fast editors
keep the renderer/UI thread idle while content lands."

---

## 1. The four patterns that make open feel instant

Across every fast editor, the same four mechanisms recur. Latency looks
"~instant" because:

1. **(a) A cache-hit reopen skips disk entirely** — content that was read once
   stays in memory keyed by path (Zed `BufferStore`, VS Code piece-tree buffers,
   Obsidian `cachedRead`).
2. **(b) The disk read never runs on the UI thread** — it executes on a
   background executor (Zed), async IPC (VS Code), or a single native
   non-JS process (Sublime).
3. **(c) You see text before full decoration** — first paint shows raw/low-fi
   content; parse/tokenize/links land after on the background or a low-priority
   pass.
4. **(d) Large-vault _navigation_ is an index hit, not a content hit** — the
   persisted cache holds metadata (headings, tags, links, filenames), while
   _bodies_ are read from disk. This is why Obsidian's quick-switcher is instant
   at 30k notes while its search (a full content scan) is slow.

---

## 2. Note apps (Obsidian, Logseq, Typora, Notion)

### Obsidian

- **Architecture:** Electron + webview. Opening a note reads the _body_ from
  disk; the persisted workspace cache holds **metadata only** (filenames,
  headings, tags, links, YAML) — never note bodies.
  [How Obsidian stores data](https://github.com/obsidianmd/obsidian-help/blob/master/en/Files%20and%20folders/How%20Obsidian%20stores%20data.md)
  · [Vault plugin API](https://docs.obsidian.md/Plugins/Vault)
- **`cachedRead` is the sanctioned LRU read-cache:** plugin API caches file
  contents in memory, flushed on save/external mtime; plugins are told to prefer
  it for display reads.
  [Vault plugin API](https://docs.obsidian.md/Plugins/Vault)
- **Obsidian does NOT achieve a universal fast cold-open at scale either:**
  community reports of slow opens on huge vaults are common; staff have kept
  boot responsive by _deferring_ tab restoration ("26 tabs, 23 deferred").
  [slow loading, staff post](https://forum.obsidian.md/t/slow-loading-times-on-large-vault-on-mac/89217)
- **Metadata location:** Obsidian caches its metadata in IndexedDB and
  initially had firmware/dropbox sync worries turning it off on mobile.
  [metadata location & security](https://forum.obsidian.md/t/metadata-location-and-security/9219)

### Logseq

- **Architecture:** the entire graph is parsed into an in-memory DataScript DB
  at startup; page opens are DB queries, not file reads. That makes opens fast
  but **boot = parsing the whole graph** (minutes at scale).
  [CODEBASE_OVERVIEW](https://github.com/logseq/logseq/blob/master/CODEBASE_OVERVIEW.md)
  ·
  [slow initial load](https://discuss.logseq.com/t/very-slow-initial-load-ms-windows-11-home-large-local-graph-same-graph-opens-quickly-on-android/28667)
- Even with content in memory, first paint needed **pagination** (200-block caps)
  on big pages — content-in-RAM alone isn't enough; the _render_ must be bounded.
  [large-graph performance thread](https://discuss.logseq.com/t/very-slow-performance-with-large-local-graph/1484)

### Typora (native)

- **Architecture:** a single-file editor — one document open at a time, direct
  file read, no vault/index/DB to maintain. No framework renderer.
  [typora.io](https://www.typora.io/)
- **Caps, rather than scales:** refuses files >2MB _"because of parsing &
  rendering huge data"_, and degrades non-linearly past ~10k words.
  [2MB cap](https://github.com/typora/typora-issues/issues/1961)
  ·
  [large-doc degradation](https://github.com/typora/typora-issues/issues/6542)

### Notion

- **Architecture:** block DB on the server + local client cache. It migrated its
  client cache from IndexedDB to **WASM-SQLite** and races the cache against the
  network on navigation, claiming ~50% faster page loads.
  [faster page load navigation](https://www.notion.com/blog/faster-page-load-navigation)
  ·
  [wasm-sqlite in the browser](https://www.notion.com/blog/how-we-sped-up-notion-in-the-browser-with-wasm-sqlite)

---

## 3. Code editors (Zed, VS Code, Sublime)

### Zed (Rust, GPU)

- **`BufferStore` keeps buffers in memory keyed by path** — reopening a file is a
  cache hit; new files are loaded/deduped in the background.
  [buffer_store.rs](https://github.com/zed-industries/zed/blob/20a3f770/crates/project/src/buffer_store.rs)
- **I/O runs on a background executor, not the UI/foreground thread** — the
  foreground thread orchestrates; only the fast insert runs on it; parsing is
  backgrounded after a ~1ms synchronous budget.
  [executor.rs](https://github.com/zed-industries/zed/blob/c958a12b/crates/gpui/src/executor.rs)
  ·
  [language/src/buffer.rs](https://github.com/zed-industries/zed/blob/a0fa8a489bb4af98059e5a064c7fac2a77b49aff/crates/language/src/buffer.rs)
- **First frame is decoupled from full hydration** — a 1ms parse budget for the
  first frame, then background work; explicit 120Hz frame pacing.
  [zed 1.0](https://zed.dev/blog/zed-1-0)
  ·
  [120fps](https://zed.dev/blog/120fps)
  ·
  ["beat the lambo"](https://zed.dev/blog/120fps)
- **Key Rust lesson:** an owned client/server protocol + background executor =
  the UI thread stays free because the heavy work is never on it.

### VS Code (Electron)

- **In-memory text buffers (piece-tree) with etag caching** — `textFileEditorModel`
  uses `NotModifiedSince`/etag and `forceReadFromFile` to serve recent files
  from memory; streams create the model from chunks as they arrive.
  [textFileEditorModel.ts](https://github.com/microsoft/vscode/blob/ae7dce46/src/vs/workbench/services/textfile/common/textFileEditorModel.ts)
  ·
  [textModel.ts](https://github.com/Microsoft/vscode/blob/master/src/vs/editor/common/model/textModel.ts)
- **Reads arrive over async IPC; the renderer has no Node.** But decoding,
  tokenizing, and model-building still run on the renderer — so a giant IPC
  payload **does** freeze it; VS Code chunks anything ≥1MB via `setTimeout(0)`
  yields.
  [process sandboxing blog](https://code.visualstudio.com/blogs/2022/11/28/vscode-sandbox)
  ·
  [PR #332419 — chunking oversized IPC payloads](https://github.com/microsoft/vscode/pull/332419)
- **Binary sniffing is viewport-based** (first ~8KB only) to keep giant files
  usable; tokenize only the visible lines.
  [issue #152492](https://github.com/microsoft/vscode/issues/152492)
- **Instrumentation is the product:** official perf marks
  `code/will|didResolveTextFileEditorModel` gate their telemetry.
  [DEV Perf Tools wiki](https://github.com/microsoft/vscode/wiki/%5BDEV%5D-Perf-Tools-for-VS-Code-Development)

### Sublime Text (native C++, closed source)

- Single native process, no JS/bridge to cross; decode + buffer build + first
  render are straight-line C++ `(inferred)`; viewport-first rendering, lazy
  syntax highlighting `(inferred)`; GPU rendering since ST4 for scroll/paint.
  [ST4 announcement](https://www.sublimetext.com/)
  ·
  [CPU vs GPU frame times](https://github.com/sublimehq/sublime_text/issues/6199)
- No primary source exists for its internals (closed) — treat mechanics as
  inferred; its invariance is that there is no JS involvement at all.

---

## 4. Cross-app pattern table

| Dimension           | Note apps                                                                                                                                            | Code editors                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Content into memory | Obsidian: disk read + `cachedRead` LRU. Logseq: whole graph in RAM at boot. Typora: direct single-file read. Notion: server DB + client SQLite cache | Zed: path-keyed `BufferStore`. VS Code: piece-tree buffer cache + etag. Sublime: native read `(inferred)` |
| Who reads bytes     | Obsidian/Typora: main thread effectively. Logseq: at boot. Notion: async race                                                                        | Zed: background executor. VS Code: async IPC (renderer still decodes). Sublime: native, no bridge         |
| First frame         | Logseq needed pagination; Typora full-renders (freezes on big docs)                                                                                  | Zed: 1ms budget then background parse. VS Code: stream-in chunks, lazy tokenize. Sublime: viewport-first  |
| Large-vault scaling | Metadata index only; bodies from disk. Nobody ships universal <200ms cold open at 25k without pre-built indexes                                      | Cache-hit reopen ≈ instant; true cold read ~ms locally since no IPC wall to eat                           |
| Rust's role         | (E/Tauri)                                                                                                                                            | Zed = owned protocol + background executor; escaping browser-IPC entirely                                 |

---

## 5. Lessons for Basalt

Basalt is a Tauri v2 + React + CodeMirror 6 app; 100KB cold open p95 ≈ 180ms with
~90ms **main-thread-busy** (starve probe). Read through the above patterns:

1. **Attack the ~90ms of main-thread-busy, not the read.** Zed, VS Code, and
   Sublime all agree the read is the cheap part; the tail lives on the UI/render
   thread. Basalt already pushed the read to `spawn_blocking`; the remaining cost
   is React commit + GC + CM6 first-view, exactly the box the editors optimize.
2. **Reopen must be a path-keyed cache hit (the Zed `BufferStore` / VS Code
   piece-tree pattern).** Basalt already does this — per-tab `EditorState` cache
   in the controller survives switches with no re-read/re-parse. That is the
   single largest "open feels instant" lever, and it's already shipped.
3. **Obsidian's `cachedRead` LRU-with-mtime-flush is the legit, cheap cache** —
   and Basalt's controller already implements its local equivalent. A _global_
   boot-time content cache is the Logseq trap (boot = parsing 25k bodies).
   Recommended: skip.
4. **Paint first, decorate after.** Zed paints within a 1ms budget then
   backgrounds the tree; ST highlights lazily; VS Code streams chunks. Basalt
   currently gates the first frame on the full ADR-019 decoration walk for the
   doc. Rendering raw text on frame one and deferring decoration is the pattern
   that attacks the 90ms directly, with no memory/boot tradeoff.
5. **Don't route the payload through React.** VS Code's own bug report is that
   oversized IPC payloads deserialize on the renderer and freeze it. Basalt keeps
   the doc in CM6 (not React) — preserve that; the 100KB fixture is at the
   borderline where chunking becomes relevant.
6. **Instrument the split and hold p95 at 25k.** Mirror VS Code's
   `will|didResolveTextFileEditorModel`: paired marks for read vs React-commit vs
   CM6-first-view vs GC, enforced in CI at the 25k fixture. The starve probe is
   the first step; the repo's `note-open-trace` already gives the per-stage split.
7. **Rust's role is keeping the UI thread idle, not being faster at I/O.** Zed's
   async protocol is the proof; Basalt's `open_note → spawn_blocking` is already
   that in miniature.

---

## 6. Is the ~55ms React-commit/GC box "normal"? — No, it's a Long Task

Follow-up research (primary: web.dev, W3C, react.dev, React team blog, V8). The
measurement: opening a note in Basalt leaves the main thread busy ~90ms, of which
~55ms is not explained by the read/parse/CM6 work — React render/commit + GC.

**Verdict: 55ms is big, not average.**

- RAIL: _"process user input events within 50ms"_ — the click budget is 50ms total.
  [web.dev/rail](https://web.dev/articles/rail)
- W3C Long Tasks: an event-loop task **>50ms is formally a "long task"** causing
  janky input latency — so 55ms is over the spec's own threshold.
  [W3C Long Tasks](https://www.w3.org/TR/longtasks-1/)
- React team's own Profiler intro shows an **18.4ms** commit as the illustrative
  "worst to examine". [React Profiler blog](https://legacy.reactjs.org/blog/2018/09/10/introducing-the-react-profiler.html)
- Real-world after-fix commits: **3.6ms** (Kent C. Dodds),
  **12–17ms** (Sidorenko), **1–3ms** (facebook/react#6322). A commit over ~20ms
  on a small pane tree is a genuine defect, not framework stan dard.

**GC alone shouldn't be 55ms:** V8 incremental marking aims for steps **<5ms**;
a dropped 100KB string is ordinary churn, not an anomaly. It only bites if a
major GC lands inside the open window — measurable with a Memory/allocation
timeline, not assumed.
[v8.dev free-garbage-collection](https://v8.dev/blog/free-garbage-collection)

**Standard tooling (in order):**

1. React DevTools **Profiler** — flamegraph per commit, ranked commits,
   per-component render durations, "why did this render".
   [react.dev-performance-tracks](https://react.dev/reference/dev-tools/react-performance-tracks)
2. **react.dev Performance tracks** — Render / Commit / Effects now surface
   directly in the browser Performance panel; cascading updates are flagged as a
   regression pattern.
3. **why-did-you-render** (dev-only) — flags avoidable re-renders.
   [welldone-software/why-did-you-render](https://github.com/welldone-software/why-did-you-render)
4. Chrome/WebKit **Performance panel** — the non-React tail (layout, paint, GC);
   Memory panel + forced-GC for GC attribution.
   [Chrome memory-problems](https://developer.chrome.com/docs/devtools/memory-problems)

**Fix hierarchy (cheap→expensive):**

- Verify a **prod build** (dev-mode React is dramatically slower; official
  guidance). [Optimizing Performance](https://legacy.reactjs.org/docs/optimizing-performance.html)
- Move state **down / shrink the render blast radius**; split components whose
  local state should isolate siblings. [Before You memo](https://overreacted.io/before-you-memo)
- `React.memo` + stable object identity on heavy leaves.
  [react.dev memo](https://react.dev/reference/react/memo)
- **Context value churn is the #1 whole-shell suspect** — a provider whose value
  changes on every open re-renders ALL its consumers; memo doesn't stop context
  re-renders. Split contexts / isolate consumers.
  [react.dev useContext](https://react.dev/reference/react/useContext)
- `startTransition` / `useDeferredValue` for the non-urgent part of an open.
  [React 18](https://legacy.reactjs.org/blog/2022/03/29/react-v18.html)
- Kill effect→setState cascades (React names cascading updates a perf regression
  pattern).

**The sector's framing answer to "React is the most popular framework":**
the fastest editors deliberately keep React OUT of the hot surface.

- VS Code, Erich Gamma: _"we decided to not use any UI frameworks from the
  beginning… we want to be directly as close to the DOM as possible."_
  [The Register](https://www.theregister.com/2021/01/28/erich_gamma_on_vs_code) ·
  Monaco is vanilla TS, framework-agnostic.
- Obsidian: _"None, it's all custom"_ (core dev); chrome is custom DOM + CodeMirror
  - PIXI — no React/Svelte for app chrome.
    [Obsidian tech-stack thread](https://forum.obsidian.md/t/what-is-the-tech-stack-currently/833)
- Zed: GPUI, Rust/GPU, no JS. [gpui.rs](https://gpui.rs/)
- **Logseq is the control group:** the one React-based editor of the four
  ("React will dutifully refresh the screen") — and the one known for
  sluggishness on big graphs.
  [Logseq CODEBASE_OVERVIEW](https://github.com/logseq/logseq/blob/master/CODEBASE_OVERVIEW.md)

**Basalt implication:** the ~55ms is fixable with standard React tooling, not a
framework rewrite. First capture: React DevTools Profiler flamethrower during one
open → it names the components. Prime suspect given AppProvider's value changes
on every open: the whole-shell re-render through `useAppContext()` consumers
(FileExplorer, Backlinks, NoteProperties) — the context-churn case.

## Sources

Primary sources (full URLs): see inline citations above. Grouping:

- Obsidian help / plugin docs: `obsidianmd/obsidian-help`, `docs.obsidian.md`
- Logseq: `logseq/logseq` repo + discuss.logseq.com
- Typora: `typora/typora-issues` + typora.io
- Notion: notion.com engineering blog
- Zed: zed-industries/zed source + zed.dev blog
- VS Code: microsoft/vscode source + code.visualstudio.com blog + DEV Perf Tools wiki
- Sublime: sublimehq/sublime_text issues + sublimetext.com
