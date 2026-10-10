

 Native

 N1 [correctness][med] — window creation can silently no-op. lib.rs:198-235: the entire builder chain sits inside if app.config().app.windows.iter().any(|w| w.label == "main") &&
 app.get_webview_window("main").is_none(), and if let Some(config) = config { … } has no else. Rename the label, flip create: true, or let anything else own "main" and the app runs with no window,
 WINDOW_READY never set, and no diagnostic. Fix: else { return Err(tauri::Error::Asset(...)) } / at minimum an eprintln!.

 N2 [correctness][med] — the "main" contract is implicit across three files. The label is only defaulted (default_window_label() -> "main" in tauri-utils-3.0.0-alpha.3/src/config.rs:2453, verified in the
 cargo registry) — tauri.conf.json never states it, lib.rs hardcodes the literal 3×, and main.tsx uses getCurrentWindow(). One rename breaks it silently. Fix: add "label": "main" to the window config.

 N3 [dead code + false comment][med] — main.tsx:11-15. requestAnimationFrame(() => { void getCurrentWindow().show(); }) under the comment "The window is created visible: false, so the native/CEF white
 first frame never reaches the screen". 15b957e9 flipped tauri.conf.json to "visible": true precisely because visible:false deadlocks CEF (its message: "main.tsx:22 — the only getCurrentWindow().show()
 call — never runs"). The call is a no-op on an already-visible window and the comment is now false. Fix: delete the rAF block.

 N4 [correctness][med] — preboot is the one uncancellable worker. lib.rs:239-241 spawns run_preboot, which holds the PREBOOT mutex and never checks indexing_generation. If it lands after a set_vault, it
 re-executes boot.rs:372-376: if let Ok(mut search_guard) = state.search.write() { *search_guard = None; } — wiping the live install set_vault just made, then spawning its own loader for whatever
 config.last_vault reads now. [INFERENCE on the interleaving window; code-derived that nothing blocks it.] Fix: capture the generation at preboot start and bail if it changed.

 N5 [correctness][low] — platform::detect_scale_factor (platform.rs:120-165) blocks on up to 3 un-timeouted subprocesses before CEF init. Gated off under Wayland (platform.rs:30-34, verified) so it's
 dead on the dev setup; on X11 a hung wlr-randr/kscreen-doctor stalls run() forever. ponytail: no std timeout for output(); keep and note the ceiling.

 N6 [security debt][low] — SandboxPolicy::Disabled + disable-gpu-sandbox (lib.rs:127-134). Correctly marked TEMP: with a root-cause note, but nothing forces tracking; the GPU process runs fully
 unsandboxed in any build. Fix: gate behind BASALT_DISABLE_GPU_SANDBOX so it must be opted into, and file the upstream issue.

 ────────────────────────────────────────────────────────────────────────────────

 Boot

 B1 [correctness][high] — a failed warm search open silently kills search for the session. boot.rs:237-241: if let Ok(search_state) = SearchState::open_fast(...) — no Err arm, no log. state.search stays
 None, and start_background_mtime_sync then reads search_arc → None → needs_tantivy_reindex = false (indexing.rs:288-296), so nothing ever reindexes. The cold twin of the same code does log
 (boot.rs:550-556, eprintln!("[set_vault] search index fast open failed: {e}")) — the asymmetry is the proof. User-visible: search modal opens empty, no log line, survives restarts. Fix: mirror the
 set_vault arm and fall through to start_background_indexing.

 B2 [dead code][med] — config::last_vault_path_from_disk (config.rs:39-56) has zero callers (grep over apps/tauri/src-tauri/src). It exists only for the pre-CefInitialize tree-walk thread that 359a3429
 removed; its doc comment still describes "the flat-tree walk starts before the Tauri builder exists". Deleting it also orphans const APP_IDENTIFIER (config.rs:31, only caller). Fix: delete both.

 B3 [dead code][low] — load_cached_vault_timed(…, timings: Option<&mut HashMap>) (cache.rs:54-98). The only caller passes None (cache.rs:51), so rust:cache_deserialize / rust:cache_populate_state are
 never emitted to any report. Speculative generality. Fix: inline it.

 B4 [structure][med] — boot.rs is 605 lines holding 5 jobs: PREBOOT cache+serve (16-165), the background cache loader (207-272), perform_boot (277-435), set_vault (440-590) and 2 commands (591-605).
 CONVENTIONS §2.4's test is cohesion, not line count, and here size tracks mixed jobs: set_vault re-implements perform_boot's two-mode branch (cache probe → loader spawn → tree publish → BootResult) in
 ~80 near-identical lines. Fix: set_vault → commands/vault/; the loader spawn → core/cache.rs, which already owns load_cached_vault.

 ────────────────────────────────────────────────────────────────────────────────

 Webview

 W1 [correctness][high] — the hydrate race produces a guaranteed empty sidebar. boot.rs:255 emits vault://cache-ready from the cache-loader thread; the listener that acts on it is registered in a mount
 effect (useVaultTree.ts:193-199). The repo's own record is explicit (05ff62a6): "it is emitted from the background loader ~100 ms into a warm vault — before the listener exists (React mounts at ~1.5s).
 Tauri does not replay missed events." The only mitigation is a 2000 ms setTimeout fallback (useVaultTree.ts:181-189), so:
 - warm first boot → empty tree for ~2 s, then hydrate;
 - cold vault switch → guaranteed ≥2 s empty tree: set_vault's cold branch publishes cached_tree synchronously (boot.rs:527-530) and never emits cache-ready;
 - warm vault switch → same hole, and the tree was in the command's hands the whole time: slim()'s own doc comment says "set_vault still returns the full tree — vault-switch is not on the TTI path", yet
   both branches return Ok(slim(boot_result)) (boot.rs:519, :585), discarding the walked tree at the IPC boundary.

 Fix (smallest correct change): return the un-slimmed result from set_vault, and add tree_published: bool to BootResult (read from state.cached_tree at serve time) so the mount effect refreshes
 immediately when the bytes are already there instead of arming the 2 s timer. Cold boot keeps the walk off the first-paint path because the bytes genuinely aren't there yet.

 W2 [correctness][low] — setTreeNodes is dead public API. useVaultTree.ts:23/:247; AppProvider.tsx:18 destructures 5 of the 6 return members and not this one. Fix: drop it from the interface and the
 returned object.

 W3 [standards][low] — main.tsx:6-7 hop out of the package with ../../../packages/ui/src/styles/globals.css. Every other @workspace/ui import goes through the export map (packages/ui/package.json
 exports), which has no ./styles/* entry — that's why the hop exists. Fix: add "./styles/*": "./src/styles/*.css" and import @workspace/ui/styles/globals.css.

 ────────────────────────────────────────────────────────────────────────────────

 Background

 G1 [correctness][high] — one-shot cache ⇒ full vault walk on every sidebar refresh. vault/mod.rs:60-93 consumes its cached bytes (guard.take(), ~:72) and never republishes — publish_cached_tree has
 exactly 4 call sites, all in the loader (boot.rs:254, :267, :499, :527). After the first hydrate, every get_vault_tree falls to fast_scan_flat_tree (:87), which CURRENT_WORK.md §1e measures at 340-450
 ms on 25k and which is a serial WalkBuilder::build() (tree/build.rs:115). Callers include useVaultController's refresh after create / rename / move / delete (8 refreshTree sites). Net: every note
 creation walks 25k files on a command thread. Fix: two lines — after the walk, re-encode and store into cached_tree; or serve from the in-memory vault with build_flat_tree (exactly what the loader does
 at boot.rs:251) and only walk when the vault is empty.

 G2 [correctness][high] — the #tag tokenizer exists in 3 byte-identical copies and disagrees with the parser. commands/common.rs:85, core/plugins/ports/vault.rs:34 (its comment says "mirrors
 commands/common.rs"), core/watcher.rs:65-72 — all split_whitespace().filter(|w| w.starts_with('#') && w.len() > 1). The authoritative scan (basalt-parser/src/metadata/headings_tags.rs) requires an
 ASCII-whitespace/line-start boundary and restricts the body to [alnum]_-. So an external edit pushes #tag, / #tag. / #-words inside code fences into Tantivy as tags, while the initial index doesn't —
 the same file returns different tag sets before and after a save. Fix: one fn inline_tags(content) next to prepare_note_batch, called by all three; ideally it delegates to extract_metadata so the four
 agree.

 G3 [correctness][high] — search_indexer.rs is a 147-line clone of indexing.rs. Same IndexingProgressPayload / IndexingCompletePayload structs (indexing.rs:33-47 vs search_indexer.rs:14-27), same
 COMMIT_INTERVAL_DOCS/YIELD_SLEEP_MS, same rayon double-buffer loop, same throttled emit, same final commit — single caller, reindex_vault. The mtime-sync tail (indexing.rs:353-405) is a third copy of
 the same tantivy batch loop. A commit-policy change has to be made in three places. Fix: extract one feed_tantivy(paths, state, app); the spawn functions keep only their own pre/post work.

 G4 [correctness][med] — start_search_flusher leaks a thread per vault switch. watcher.rs:22-31 is an unjoinable std::thread::spawn(move || loop { sleep(2s); … }); callers are boot.rs:365 and boot.rs:470
 (set_vault, i.e. every vault switch and create_new_vault). Threads never exit, and each acquires state.search.write() on its 2 s tick. Fix: it reads the shared slot, so one process-wide flusher is
 enough — spawn it once from setup() behind a OnceLock.

 G5 [correctness][med] — reindex_vault is synchronous and un-cancellable. vault/mod.rs:17-52 runs index_directory() (full walk+parse, seconds on 25k) inside the command thread, replaces state.vault,
 rewrites redb, and never touches indexing_generation (no reference in commands/vault/mod.rs). An in-flight fused indexer therefore isn't cancelled, and its tail prune_orphan_tags + persist_vault
 (indexing.rs:210-224) overwrites what reindex just persisted. Fix: bump the generation first and route through start_fused_indexing(paths) like every other path.

 G6 [perf, judgement][med] — the warm-boot background lane walks serially while the user types. indexing.rs:274 uses WalkBuilder::build() for the 25k mtime scan (the dominant cost of the warm background
 lane, against a sub-16ms input-latency target); build_parallel() exists in the same builder. Same shape in FolderSuggestionCache::get_or_scan (app_state.rs:19-34), which runs a full fast_scan_flat_tree
 on the first autocomplete keystroke after 2 s of idleness.

 ────────────────────────────────────────────────────────────────────────────────

 Plugin host

 P1 [correctness][med] — boot_blocking is check-then-act with the guard dropped before the work (core/plugins/mod.rs:255-278; the doc at :250-252 states it outright). dispatch_boot (:283-301, thread) and
 ensure_booted (:303-321, spawn_blocking) are both live on the warm path, so two boots for the same vault both pass the idempotency check and both compile every plugin — 2× wasm compile, one PluginHost
 discarded. Fix: a separate boot_lock: Mutex<()> held across the whole boot; not the host slot, because ports/events.rs:48 and ports/registry.rs:109 re-enter that slot from inside guest calls, so holding
 it across PluginHost::boot self-deadlocks a guest that emits or registers during init.

 P2 [correctness][med] — unbounded work per file change. dispatch_event_async (mod.rs:161-166) does tauri::async_runtime::spawn_blocking for every file-change event, called from the watcher callback
 (core/watcher.rs:107). A bulk external change (git checkout, a linter over 25k notes) queues one task per file, each locking the host slot in turn. The frontend coalesces its tree refresh with a 50 ms
 timer; the Rust side has no equivalent, even though crates/basalt-vault/src/watcher.rs::process_files already batches the paths. Fix: coalesce in process_files and dispatch once per batch.

 P3 [stale doc][low] — core/plugins/mod.rs:5-7 claims "registry/editor/search/events/metadata remain no-op", but build_context (:221-235) wires all ten ports to real adapters. A plugin author reading the
 module doc is told those seams are stubs. Fix: update the doc.

