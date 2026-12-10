# Note-open paint isolation and lean state cache

- Status: accepted
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-11-27-editor-perf-after/

In the 25k benchmark, cached `warm-switch` note opens (`192–271 ms` p95, 18–34 slow LoAF frames) were slower than `open-cold` (`77–132 ms`) because swapping full expanded `PreviewBuild`s into `EditorView` triggered synchronous widget/layout cascades while `workspace:active-note-changed` and tab store updates fired 7–16 synchronous React commits and main-thread 1 MB word-count scans, and caching up to 10 full `EditorState`s per pane drove renderer RSS up.

We preserve Basalt's single-`EditorView`-per-pane model while isolating paint and bounding retained state: (1) cap per-pane hot `EditorState` caching at 3 recent documents with dormant decoration state cleared/reset to the visible slice on restore, dehydrating older notes into a 20-entry serialized undo-history + selection/scroll/folds ring and capping cached raw note bodies at `64 KB`; (2) batch mode, fold, properties collapse, and scroll restoration into a single synchronous pass; (3) coalesce tab-activation store updates into one React commit and defer all `dock` view updates (`Outline`, `Backlinks`, `FileExplorer` reveal) and lifecycle events until after the editor's first painted frame (skipping collapsed/hidden views); (4) move document word/character counting off the renderer main thread into the core process or a dedicated worker debounced at 200 ms.

## Considered Options

- **Per-tab hidden `EditorView` DOM pool:** Rejected for this cycle because keeping multiple mounted `EditorView` DOM trees per pane multiplies resident DOM/layout memory and complicates single-controller pane invariants; can be revisited selectively only if `warm-switch` misses its `< 33.34 ms` gate after paint isolation.
