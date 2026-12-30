use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use parking_lot::RwLock;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use crate::Vault;
use basalt_types::VaultPath;

/// Upper bound on how long a change may sit in the debounce window while more
/// events keep arriving. Without it, continuous churn starves the flush.
const MAX_BATCH_LATENCY: Duration = Duration::from_millis(400);
/// Quiet period after the last event before a pending batch flushes.
const DEBOUNCE_WINDOW: Duration = Duration::from_millis(100);

/// Whether a notify event kind can change vault contents. Everything else
/// — access reads, attribute churn, metadata-only updates — is noise that
/// would otherwise wake the pipeline for no observable change.
#[must_use]
pub fn is_content_event(kind: &EventKind) -> bool {
    matches!(
        kind,
        EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_)
    )
}

/// Whether a watched change must re-shape the tree handed to the UI.
///
/// A content-only edit of an already-indexed file leaves the tree structure
/// alone (same node, same children); a file that was not indexed before, or
/// one that no longer exists, changes the shape and needs a refresh.
#[must_use]
pub fn needs_tree_refresh(was_indexed: bool, still_exists: bool) -> bool {
    !was_indexed || !still_exists
}
/// Whether a change is worth processing, judged on the path RELATIVE to the
/// watch root. Testing absolute components hid every vault that lives under a
/// dot-directory (`~/.vaults/work`), silently disabling external-change
/// detection for the whole session.
#[must_use]
pub fn is_visible_path(path: &Path, root: &Path) -> bool {
    let relative = path.strip_prefix(root).unwrap_or(path);
    !relative.components().any(|c| {
        let s = c.as_os_str().to_string_lossy();
        (s.starts_with('.') && s != "." && s != "..") || s == "node_modules"
    })
}

pub struct VaultWatcher {
    shutdown_tx: std::sync::mpsc::Sender<WatchMsg>,
    // Store the thread handle so it doesn't drop
    _thread_handle: thread::JoinHandle<()>,
}

impl Drop for VaultWatcher {
    fn drop(&mut self) {
        let _ = self.shutdown_tx.send(WatchMsg::Shutdown);
    }
}

/// Visible directories under `root`, never descending into hidden folders
/// (`.git`, `.basalt`, `.obsidian`, `.trash`, ...) or `node_modules`.
fn visible_directories(root: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !is_visible_path(&path, root) {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                dirs.push(path.clone());
                stack.push(path);
            }
        }
    }
    dirs
}

/// Register non-recursive watches on `root` and each visible descendant
/// directory, returning the watched set. Watches inside ignored trees are
/// never registered, so `.git`/`node_modules` churn cannot exhaust inotify
/// descriptors or wake the pipeline.
fn watch_visible_tree(
    watcher: &mut RecommendedWatcher,
    root: &Path,
) -> notify::Result<HashSet<PathBuf>> {
    let mut watched = HashSet::new();
    watcher.watch(root, RecursiveMode::NonRecursive)?;
    watched.insert(root.to_path_buf());
    for dir in visible_directories(root) {
        if watcher.watch(&dir, RecursiveMode::NonRecursive).is_ok() {
            watched.insert(dir);
        }
    }
    Ok(watched)
}

/// Messages from the notify callback to the debounce worker. Notify errors
/// used to be discarded (`if let Ok(event) = res`), leaving the vault
/// silently desynced for the rest of the session (ADR-0140 §18): an
/// [`WatchMsg::Error`] instead flushes what was already noticed and fires
/// the caller's resync (the existing mtime-reconcile path).
enum WatchMsg {
    Event(Event),
    Error(String),
    Shutdown,
}

/// Forward one notify callback result to the worker, mapping backend
/// errors to [`WatchMsg::Error`] instead of dropping them.
fn forward_notify_result(res: notify::Result<Event>, tx: &std::sync::mpsc::Sender<WatchMsg>) {
    let msg = match res {
        Ok(event) => WatchMsg::Event(event),
        Err(error) => WatchMsg::Error(error.to_string()),
    };
    let _ = tx.send(msg);
}

impl VaultWatcher {
    /// Starts watching the visible directory tree non-recursively (one watch
    /// per visible directory). When a markdown file changes, it is read and
    /// parsed, updating the Vault.
    /// `on_change` is called ONCE PER BATCH with `(path, needs_tree_refresh)`
    /// pairs — the 100 ms debounce window already coalesces bursts, and the app
    /// side used to fire per-file search updates + IPC emits + plugin dispatch
    /// tasks out of this callback (and under the vault write lock).
    /// `on_resync` fires when the notify backend reports an error (ADR-0140
    /// §18): events were missed, so the caller must reconcile the vault
    /// against disk (the existing mtime-reconcile path) instead of trusting
    /// the watcher stream.
    pub fn watch<P, F, G>(
        path: P,
        vault_arc: Arc<RwLock<Vault>>,
        on_change: F,
        on_resync: G,
    ) -> notify::Result<Self>
    where
        P: AsRef<Path>,
        F: Fn(&[(PathBuf, bool)]) + Send + 'static,
        G: Fn() + Send + 'static,
    {
        let (tx, rx) = std::sync::mpsc::channel();
        let callback_tx = tx.clone();

        let mut watcher = notify::RecommendedWatcher::new(
            move |res| forward_notify_result(res, &callback_tx),
            Config::default().with_poll_interval(Duration::from_millis(500)),
        )?;

        let path_buf = path.as_ref().to_path_buf();
        let watched_dirs = watch_visible_tree(&mut watcher, &path_buf)?;

        let thread_handle = thread::spawn(move || {
            Self::run_loop(
                rx,
                path_buf,
                vault_arc,
                watcher,
                watched_dirs,
                &on_change,
                &on_resync,
            )
        });

        Ok(Self {
            shutdown_tx: tx,
            _thread_handle: thread_handle,
        })
    }

    /// Debounce worker: coalesce events, flush on silence or after
    /// MAX_BATCH_LATENCY, and on a backend error flush what was noticed
    /// then invoke `on_resync`.
    fn run_loop<F, G>(
        rx: std::sync::mpsc::Receiver<WatchMsg>,
        path_buf: PathBuf,
        vault_arc: Arc<RwLock<Vault>>,
        mut watcher: RecommendedWatcher,
        mut watched_dirs: HashSet<PathBuf>,
        on_change: &F,
        on_resync: &G,
    ) where
        F: Fn(&[(PathBuf, bool)]),
        G: Fn(),
    {
        // Debounce on silence, but never longer than MAX_BATCH_LATENCY: a
        // continuous stream (git checkout, rsync, cloud sync) resets a
        // silence-only timer forever, so the UI would never see the tree or
        // the search index update. With no pending batch the worker blocks
        // in `recv()` — zero periodic wakeups while the vault is idle.
        let mut pending_files = HashSet::new();
        let mut oldest_pending: Option<std::time::Instant> = None;
        let mut last_event_at: Option<std::time::Instant> = None;
        loop {
            let message = if pending_files.is_empty() {
                oldest_pending = None;
                last_event_at = None;
                match rx.recv() {
                    Ok(msg) => Some(msg),
                    Err(_) => break,
                }
            } else {
                let now = std::time::Instant::now();
                let debounce_left = last_event_at
                    .map(|t| DEBOUNCE_WINDOW.saturating_sub(now.saturating_duration_since(t)))
                    .unwrap_or(Duration::ZERO);
                let max_left = oldest_pending
                    .map(|t| MAX_BATCH_LATENCY.saturating_sub(now.saturating_duration_since(t)))
                    .unwrap_or(Duration::ZERO);
                let wait = debounce_left.min(max_left);
                if wait.is_zero() {
                    Self::flush_pending(&mut pending_files, &path_buf, &vault_arc, on_change);
                    oldest_pending = None;
                    last_event_at = None;
                    continue;
                }
                match rx.recv_timeout(wait) {
                    Ok(msg) => Some(msg),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                        Self::flush_pending(&mut pending_files, &path_buf, &vault_arc, on_change);
                        oldest_pending = None;
                        last_event_at = None;
                        None
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                        // Watcher dropped: deliver what was already noticed
                        // instead of discarding the last batch.
                        Self::flush_pending(&mut pending_files, &path_buf, &vault_arc, on_change);
                        break;
                    }
                }
            };
            let Some(message) = message else {
                continue;
            };
            match message {
                WatchMsg::Event(event) => {
                    Self::register_new_visible_directories(
                        &event,
                        &path_buf,
                        &mut watcher,
                        &mut watched_dirs,
                        &mut pending_files,
                    );
                    Self::handle_event(event, &path_buf, &mut pending_files);
                    if !pending_files.is_empty() {
                        let now = std::time::Instant::now();
                        if oldest_pending.is_none() {
                            oldest_pending = Some(now);
                        }
                        last_event_at = Some(now);
                        if oldest_pending
                            .is_some_and(|t| now.saturating_duration_since(t) >= MAX_BATCH_LATENCY)
                        {
                            Self::flush_pending(
                                &mut pending_files,
                                &path_buf,
                                &vault_arc,
                                on_change,
                            );
                            oldest_pending = None;
                            last_event_at = None;
                        }
                    }
                }
                WatchMsg::Shutdown => break,
                WatchMsg::Error(error) => {
                    eprintln!("[watcher] notify error; resyncing vault: {error}");
                    Self::flush_pending(&mut pending_files, &path_buf, &vault_arc, on_change);
                    oldest_pending = None;
                    last_event_at = None;
                    on_resync();
                }
            }
        }
    }

    fn flush_pending<F>(
        pending: &mut HashSet<PathBuf>,
        base_path: &Path,
        vault_arc: &Arc<RwLock<Vault>>,
        on_change: &F,
    ) where
        F: Fn(&[(PathBuf, bool)]),
    {
        if pending.is_empty() {
            return;
        }
        let files_to_process: Vec<PathBuf> = pending.drain().collect();
        Self::process_files(files_to_process, base_path, vault_arc, on_change);
    }

    /// Maintain `watched_dirs` as visible folders are removed, renamed, or
    /// created: evict removed/moved-away directories (and their descendants)
    /// first so a deleted-then-recreated folder gets a fresh watch, then
    /// register any newly visible directories non-recursively.
    fn register_new_visible_directories(
        event: &Event,
        root: &Path,
        watcher: &mut RecommendedWatcher,
        watched_dirs: &mut HashSet<PathBuf>,
        pending_files: &mut HashSet<PathBuf>,
    ) {
        if !is_content_event(&event.kind) {
            return;
        }
        if matches!(
            event.kind,
            EventKind::Remove(_) | EventKind::Modify(notify::event::ModifyKind::Name(_))
        ) {
            let unconditional = matches!(
                event.kind,
                EventKind::Remove(_)
                    | EventKind::Modify(notify::event::ModifyKind::Name(
                        notify::event::RenameMode::From
                    ))
            );
            let mut to_evict: Vec<PathBuf> = Vec::new();
            for path in &event.paths {
                if path == root || !is_visible_path(path, root) {
                    continue;
                }
                if unconditional
                    || !std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir())
                {
                    for watched in watched_dirs.iter() {
                        if watched != root && (watched == path || watched.starts_with(path)) {
                            to_evict.push(watched.clone());
                        }
                    }
                }
            }
            if !to_evict.is_empty() {
                for dir in to_evict {
                    watched_dirs.remove(&dir);
                    let _ = watcher.unwatch(&dir);
                }
            }
        }
        for path in &event.paths {
            if !is_visible_path(path, root) || watched_dirs.contains(path) {
                continue;
            }
            if !std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_dir()) {
                continue;
            }
            // Register the new directory and any visible descendants already
            // present (e.g. a folder moved in from outside the vault).
            let mut to_watch = vec![path.clone()];
            to_watch.extend(visible_directories(path));
            for dir in &to_watch {
                if watched_dirs.insert(dir.clone())
                    && watcher.watch(dir, RecursiveMode::NonRecursive).is_err()
                {
                    watched_dirs.remove(dir);
                }
            }
            // A folder created/moved in with files already inside can race
            // the new watch registration; queue those visible files now so
            // none are missed before the watch starts delivering events.
            Self::collect_visible_files(path, root, pending_files);
        }
    }

    fn collect_visible_files(dir: &Path, root: &Path, out: &mut HashSet<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !is_visible_path(&path, root) {
                continue;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_symlink() {
                continue;
            }
            if file_type.is_dir() {
                Self::collect_visible_files(&path, root, out);
            } else if file_type.is_file() {
                out.insert(path);
            }
        }
    }

    fn handle_event(event: Event, root: &Path, pending: &mut HashSet<PathBuf>) {
        if !is_content_event(&event.kind) {
            return;
        }
        for path in event.paths {
            if is_visible_path(&path, root) {
                pending.insert(path);
            }
        }
    }

    fn process_files<F>(
        files: Vec<PathBuf>,
        base_path: &Path,
        vault_arc: &Arc<RwLock<Vault>>,
        on_change: &F,
    ) where
        F: Fn(&[(PathBuf, bool)]),
    {
        let mut changed: Vec<(PathBuf, bool)> = Vec::with_capacity(files.len());
        // Resolve the vault-relative key and whether the path was indexed
        // under a short read lock, then release it BEFORE the filesystem
        // lstat (`exists`) so a slow disk never blocks the writer lane.
        let mut keys: Vec<(String, bool)> = Vec::with_capacity(files.len());
        {
            let vault = vault_arc.read();
            for path in files {
                let Ok(relative) = VaultPath::from_fs_path(base_path, &path) else {
                    continue;
                };
                let key = relative.into_inner();
                let was_indexed =
                    vault.metadata(&key).is_some() || vault.asset_index.get(&key).is_some();
                keys.push((key, was_indexed));
            }
        }
        for (key, was_indexed) in keys {
            let exists = base_path.join(&key).exists();
            let needs_refresh = needs_tree_refresh(was_indexed, exists);
            changed.push((PathBuf::from(key), needs_refresh));
        }

        if !changed.is_empty() {
            on_change(&changed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{CreateKind, MetadataKind, ModifyKind, RemoveKind};

    /// Constructible notify `Event` without a real filesystem session.
    fn event(kind: EventKind, paths: Vec<PathBuf>) -> Event {
        Event {
            kind,
            paths,
            attrs: Default::default(),
        }
    }

    #[test]
    fn visibility_is_judged_relative_to_the_watch_root() {
        let root = Path::new("/home/u/.vaults/work");
        // A vault living under a dot-directory must still be watched: the
        // hidden component belongs to the ROOT, not to the change.
        assert!(is_visible_path(
            Path::new("/home/u/.vaults/work/notes/a.md"),
            root
        ));
        // Hidden entries INSIDE the vault stay filtered.
        assert!(!is_visible_path(
            Path::new("/home/u/.vaults/work/.trash/a.md"),
            root
        ));
        assert!(!is_visible_path(
            Path::new("/home/u/.vaults/work/node_modules/a.md"),
            root
        ));
        // A path outside the root falls back to absolute components.
        assert!(!is_visible_path(Path::new("/home/u/.cache/x.md"), root));
    }

    #[test]
    fn only_content_events_wake_the_pipeline() {
        assert!(is_content_event(&EventKind::Create(CreateKind::File)));
        assert!(is_content_event(&EventKind::Create(CreateKind::Any)));
        assert!(is_content_event(&EventKind::Modify(ModifyKind::Data(
            notify::event::DataChange::Any
        ))));
        assert!(is_content_event(&EventKind::Modify(ModifyKind::Name(
            notify::event::RenameMode::Any
        ))));
        assert!(is_content_event(&EventKind::Remove(RemoveKind::File)));

        // Every Modify variant counts — the kind check is coarse on purpose:
        // a metadata-only Modify still wakes the pipeline (the alternative is
        // enumerating every platform's metadata kinds), it just usually ends
        // up a no-op content edit.
        assert!(is_content_event(&EventKind::Modify(ModifyKind::Metadata(
            MetadataKind::Any
        ))));

        // Noise that never changes contents.
        assert!(!is_content_event(&EventKind::Access(
            notify::event::AccessKind::Read
        )));
        assert!(!is_content_event(&EventKind::Other));
        assert!(!is_content_event(&EventKind::Any));
    }

    #[test]
    fn handle_event_queues_visible_paths_and_ignores_hidden() {
        let mut pending = HashSet::new();
        VaultWatcher::handle_event(
            event(
                EventKind::Create(CreateKind::File),
                vec![
                    PathBuf::from("/vault/note.md"),
                    PathBuf::from("/vault/img.png"),
                    PathBuf::from("/vault/.git/HEAD"),
                    PathBuf::from("/vault/node_modules/pkg/index.js"),
                ],
            ),
            Path::new("/vault"),
            &mut pending,
        );
        assert!(pending.contains(&PathBuf::from("/vault/note.md")));
        assert!(pending.contains(&PathBuf::from("/vault/img.png")));
        assert!(!pending.contains(&PathBuf::from("/vault/.git/HEAD")));
        assert!(!pending.contains(&PathBuf::from("/vault/node_modules/pkg/index.js")));

        let before = pending.len();
        VaultWatcher::handle_event(
            event(
                EventKind::Access(notify::event::AccessKind::Read),
                vec![PathBuf::from("/vault/other.md")],
            ),
            Path::new("/vault"),
            &mut pending,
        );
        assert_eq!(pending.len(), before, "access events must not queue");
    }

    #[test]
    fn visible_directories_skips_hidden_trees_and_node_modules() {
        let root = tempfile::tempdir().unwrap();
        for dir in [
            "visible",
            "visible/nested",
            ".git/objects",
            ".basalt/cache",
            ".obsidian/plugins",
            ".trash",
            "node_modules/pkg/lib",
        ] {
            std::fs::create_dir_all(root.path().join(dir)).unwrap();
        }
        let mut found: Vec<String> = visible_directories(root.path())
            .into_iter()
            .map(|p| {
                p.strip_prefix(root.path())
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        found.sort();
        assert_eq!(found, vec!["visible".to_string(), "visible/nested".to_string()]);
    }

    #[test]
    fn watcher_watches_visible_dirs_and_dynamically_registers_new_folders() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("visible")).unwrap();
        std::fs::create_dir_all(root.path().join(".git")).unwrap();

        let changed = Arc::new(std::sync::Mutex::new(Vec::<PathBuf>::new()));
        let resynced = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let changed_clone = Arc::clone(&changed);
        let _watcher = VaultWatcher::watch(
            root.path(),
            Arc::new(RwLock::new(Vault::new())),
            move |batch| {
                if let Ok(mut lock) = changed_clone.lock() {
                    lock.extend(batch.iter().map(|(path, _)| path.clone()));
                }
            },
            move || resynced.store(true, std::sync::atomic::Ordering::SeqCst),
        )
        .expect("start watcher");

        std::fs::write(root.path().join("visible/a.md"), "# A").unwrap();
        // A newly created visible folder must be watched dynamically so files
        // created inside it are noticed (non-recursive parent watch only sees
        // the folder creation itself). Write the file immediately too so the
        // registration race is covered by the initial visible-file scan.
        std::fs::create_dir_all(root.path().join("new-folder")).unwrap();
        std::fs::write(root.path().join("new-folder/note.md"), "# B").unwrap();

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        loop {
            let seen = {
                let lock = changed.lock().unwrap();
                lock.iter().any(|p| p == Path::new("visible/a.md"))
                    && lock.iter().any(|p| p == Path::new("new-folder/note.md"))
            };
            if seen {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "file in visible or dynamically created folder was not noticed"
            );
            thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn refresh_needed_only_for_shape_changing_events() {
        // Content edit of an indexed file: same tree shape.
        assert!(!needs_tree_refresh(true, true));
        // New file: it must appear in the tree.
        assert!(needs_tree_refresh(false, true));
        // Deletion of an indexed file: it must leave the tree.
        assert!(needs_tree_refresh(true, false));
        // Anything that is neither indexed nor present (create+delete in one
        // window) still triggers a refresh — the tree may never have shown it.
        assert!(needs_tree_refresh(false, false));
    }
    #[test]
    fn process_files_emits_vault_relative_paths() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("notes")).unwrap();
        std::fs::write(root.path().join("notes/a.md"), "# A").unwrap();
        let vault = Arc::new(RwLock::new(Vault::new()));
        let emitted = Arc::new(std::sync::Mutex::new(Vec::new()));
        let emitted_clone = Arc::clone(&emitted);
        VaultWatcher::process_files(
            vec![root.path().join("notes/a.md")],
            root.path(),
            &vault,
            &move |batch| {
                if let Ok(mut lock) = emitted_clone.lock() {
                    lock.extend(batch.iter().map(|(path, refresh)| (path.clone(), *refresh)));
                }
            },
        );
        let recorded = emitted.lock().map(|l| l.clone()).unwrap_or_default();
        assert_eq!(recorded, vec![(PathBuf::from("notes/a.md"), true)]);
    }

    #[test]
    fn notify_error_is_forwarded_instead_of_dropped() {
        let (tx, rx) = std::sync::mpsc::channel();
        forward_notify_result(Err(notify::Error::generic("boom")), &tx);
        match rx.recv().expect("error message") {
            WatchMsg::Error(message) => {
                assert!(message.contains("boom"), "got: {message}");
            }
            WatchMsg::Event(_) | WatchMsg::Shutdown => {
                panic!("an error must not become an event or shutdown")
            }
        }
    }

    #[test]
    fn worker_error_flushes_pending_batch_and_fires_resync() {
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("note.md"), "# A").unwrap();
        let vault = Arc::new(RwLock::new(Vault::new()));
        let (tx, rx) = std::sync::mpsc::channel::<WatchMsg>();
        let batches = Arc::new(std::sync::Mutex::new(Vec::new()));
        let resynced = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let batches_clone = Arc::clone(&batches);
        let resynced_clone = Arc::clone(&resynced);
        let root_path = root.path().to_path_buf();
        let watcher = RecommendedWatcher::new(|_| {}, Config::default()).unwrap();
        let handle = thread::spawn(move || {
            VaultWatcher::run_loop(
                rx,
                root_path,
                vault,
                watcher,
                HashSet::new(),
                &move |batch| {
                    if let Ok(mut lock) = batches_clone.lock() {
                        lock.extend(batch.iter().map(|(path, refresh)| (path.clone(), *refresh)));
                    }
                },
                &move || {
                    resynced_clone.store(true, std::sync::atomic::Ordering::SeqCst);
                },
            )
        });

        // Queue one real change, then inject a backend error (the automated
        // equivalent of Error injection): the worker must flush the noticed
        // batch and fire resync rather than dropping the error.
        tx.send(WatchMsg::Event(event(
            EventKind::Create(CreateKind::File),
            vec![root.path().join("note.md")],
        )))
        .unwrap();
        tx.send(WatchMsg::Error("backend exploded".to_string()))
            .unwrap();

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !resynced.load(std::sync::atomic::Ordering::SeqCst)
            && std::time::Instant::now() < deadline
        {
            thread::sleep(Duration::from_millis(10));
        }
        drop(tx);
        handle.join().expect("worker thread");

        assert!(
            resynced.load(std::sync::atomic::Ordering::SeqCst),
            "a notify error must trigger resync"
        );
        let recorded = batches.lock().map(|l| l.clone()).unwrap_or_default();
        assert_eq!(
            recorded,
            vec![(PathBuf::from("note.md"), true)],
            "the noticed batch flushes before the resync"
        );
    }

    #[test]
    fn deleted_then_recreated_folder_evicts_stale_watch_and_re_registers() {
        let root = tempfile::tempdir().unwrap();
        let sub = root.path().join("folder");
        std::fs::create_dir(&sub).unwrap();
        let mut watcher = RecommendedWatcher::new(|_| {}, Config::default()).unwrap();
        let mut watched_dirs = HashSet::new();
        watched_dirs.insert(root.path().to_path_buf());
        watched_dirs.insert(sub.clone());
        let mut pending = HashSet::new();

        // Remove folder on disk and emit a Remove event: watched_dirs must evict it.
        std::fs::remove_dir(&sub).unwrap();
        VaultWatcher::register_new_visible_directories(
            &event(EventKind::Remove(RemoveKind::Folder), vec![sub.clone()]),
            root.path(),
            &mut watcher,
            &mut watched_dirs,
            &mut pending,
        );
        assert!(
            !watched_dirs.contains(&sub),
            "deleted folder must be evicted from watched_dirs"
        );

        // Recreate folder with a note inside and emit Create: must re-watch and queue file.
        std::fs::create_dir(&sub).unwrap();
        let note = sub.join("fresh.md");
        std::fs::write(&note, "# Fresh").unwrap();
        VaultWatcher::register_new_visible_directories(
            &event(EventKind::Create(CreateKind::Folder), vec![sub.clone()]),
            root.path(),
            &mut watcher,
            &mut watched_dirs,
            &mut pending,
        );
        assert!(watched_dirs.contains(&sub));
        assert!(pending.contains(&note));
    }

    #[test]
    fn recreated_deleted_note_triggers_tree_refresh() {
        let root = tempfile::tempdir().unwrap();
        let note = root.path().join("reborn.md");
        std::fs::write(&note, "# Reborn").unwrap();

        let mut vault = Vault::new();
        vault.add_note("reborn.md", "# Old");
        vault.remove_note("reborn.md");
        // The path string remains interned in `vault.arena`, but the note is
        // no longer live in `vault.metadata`. Recreating it must request a tree refresh.
        let vault_arc = Arc::new(RwLock::new(vault));
        let emitted = Arc::new(std::sync::Mutex::new(Vec::new()));
        let emitted_clone = Arc::clone(&emitted);
        VaultWatcher::process_files(
            vec![note],
            root.path(),
            &vault_arc,
            &move |batch| {
                emitted_clone.lock().unwrap().extend_from_slice(batch);
            },
        );
        assert_eq!(
            *emitted.lock().unwrap(),
            vec![(PathBuf::from("reborn.md"), true)]
        );
    }

    #[test]
    fn remove_event_evicts_watched_dir_even_when_recreated_before_delivery() {
        let root = tempfile::tempdir().unwrap();
        let sub = root.path().join("swapped");
        std::fs::create_dir(&sub).unwrap();
        let mut watcher = RecommendedWatcher::new(|_| {}, Config::default()).unwrap();
        let mut watched_dirs = HashSet::new();
        watched_dirs.insert(root.path().to_path_buf());
        watched_dirs.insert(sub.clone());
        let mut pending = HashSet::new();

        // Simulate `rm -rf swapped && mkdir swapped` completing BEFORE the Remove
        // event is processed: `sub` already exists as a directory on disk.
        VaultWatcher::register_new_visible_directories(
            &event(EventKind::Remove(RemoveKind::Folder), vec![sub.clone()]),
            root.path(),
            &mut watcher,
            &mut watched_dirs,
            &mut pending,
        );
        // Eviction runs unconditionally on Remove, then the recreate on the same
        // path is re-watched cleanly (still in watched_dirs, never left dead).
        assert!(watched_dirs.contains(&sub));
    }

    struct DropProbe(Arc<std::sync::atomic::AtomicBool>);

    impl Drop for DropProbe {
        fn drop(&mut self) {
            self.0.store(true, std::sync::atomic::Ordering::SeqCst);
        }
    }

    #[test]
    fn dropping_watcher_stops_worker_and_drops_callbacks() {
        let root = tempfile::tempdir().unwrap();
        let dropped = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let probe = DropProbe(Arc::clone(&dropped));
        let watcher = VaultWatcher::watch(
            root.path(),
            Arc::new(RwLock::new(Vault::new())),
            move |_| {
                let _ = &probe;
            },
            || {},
        )
        .expect("start watcher");

        drop(watcher);
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        while !dropped.load(std::sync::atomic::Ordering::SeqCst)
            && std::time::Instant::now() < deadline
        {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(
            dropped.load(std::sync::atomic::Ordering::SeqCst),
            "dropping VaultWatcher must stop the worker and drop its callbacks"
        );
    }

    #[cfg(unix)]
    #[test]
    fn visible_directories_does_not_follow_directory_symlink_cycles() {
        let root = tempfile::tempdir().unwrap();
        let sub = root.path().join("real");
        std::fs::create_dir(&sub).unwrap();
        let cycle = sub.join("loop");
        std::os::unix::fs::symlink(root.path(), &cycle).unwrap();

        let dirs = visible_directories(root.path());
        assert_eq!(dirs, vec![sub]);
    }
}
