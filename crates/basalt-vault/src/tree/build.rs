use std::borrow::Cow;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use basalt_types::{DocumentKind, FileSortOrder, VaultPath};
use ignore::{ParallelVisitor, ParallelVisitorBuilder, WalkBuilder, WalkState};

use crate::leaf::classify_document;
use crate::Vault;

use super::types::{FlatTreeNode, NodeKind};

/// A file leaf queued under a [`DirNode`] before flattening. Separating files
/// from subdirectories avoids inserting 25k+ files into a `HashMap` (zero
/// per-file hashing, zero intermediate `String` clones for canonical vault
/// paths, and zero empty child maps allocated per file).
struct FileLeaf<'a> {
    name: Cow<'a, str>,
    /// Leaf kind for file nodes (ADR-044).
    leaf_kind: Option<DocumentKind>,
    mtime: Option<u32>,
    ctime: Option<u32>,
}

/// A folder node in the temporary tree we build before flattening.
struct DirNode<'a> {
    mtime: Option<u32>,
    ctime: Option<u32>,
    dirs: HashMap<Cow<'a, str>, DirNode<'a>>,
    files: Vec<FileLeaf<'a>>,
}

impl<'a> DirNode<'a> {
    fn new() -> Self {
        Self {
            mtime: None,
            ctime: None,
            dirs: HashMap::new(),
            files: Vec::new(),
        }
    }

    fn child_count(&self) -> usize {
        self.dirs.len() + self.files.len()
    }
}

/// Fast validation for the canonical vault-relative paths produced by the
/// vault. Returns `true` only when `VaultPath::new(raw)` would return the same
/// string unchanged, so warm-tree lookups avoid allocating a `String` per
/// note. Anything unusual falls back to the full validator.
fn is_canonical_vault_path(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.is_empty() || bytes[0] == b'/' || (bytes.len() >= 2 && bytes[1] == b':') {
        return false;
    }
    if raw.contains('\\') || bytes.iter().any(|&b| b >= 0x80) {
        return false;
    }
    for segment in raw.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." || segment.len() > 255 {
            return false;
        }
        if segment.bytes().any(|b| {
            b < 0x20 || b == 0x7f || matches!(b, b'<' | b'>' | b':' | b'"' | b'|' | b'?' | b'*')
        }) {
            return false;
        }
    }
    true
}

fn resolve_warm_path<'a>(raw: &'a str, vault_root: &Path) -> Option<Cow<'a, str>> {
    if is_canonical_vault_path(raw) {
        return Some(Cow::Borrowed(raw));
    }
    if let Ok(vp) = VaultPath::new(raw) {
        let path = vp.into_inner();
        return (!path.is_empty()).then_some(Cow::Owned(path));
    }
    VaultPath::from_fs_path(vault_root, Path::new(raw))
        .ok()
        .map(|vp| vp.into_inner())
        .filter(|path| !path.is_empty())
        .map(Cow::Owned)
}

pub fn path_timestamps(path: &Path) -> (Option<u64>, Option<u64>) {
    path.metadata()
        .ok()
        .map(|m| {
            let mtime = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs());
            let ctime = m
                .created()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs());
            (mtime, ctime)
        })
        .unwrap_or((None, None))
}

#[inline]
fn secs_to_u32(value: Option<u64>) -> Option<u32> {
    value.and_then(|secs| u32::try_from(secs).ok())
}

/// Walk every active document path from `Vault` metadata, build a sorted
/// directory tree in memory, then emit a pre-order DFS flat array.
///
/// Sorting rules (applied at every level):
///   1. Folders come before files.
///   2. Within each group, entries are sorted case-insensitively (A-Z).
///
/// The returned `Vec` is ready for the frontend to render directly — the only
/// state the frontend needs to maintain is a `Set<path>` of open folders.
/// Build a flat tree with zero filesystem I/O, deriving folders purely from the
/// indexed note and asset paths and using cached timestamps from memory.
///
/// Guaranteed <10ms latency on 25k notes. Used during warm boot, background
/// publish, and graph snapshot generation (ADR-038 / ADR-052).
pub fn build_flat_tree_warm(vault: &Vault, vault_root: &Path) -> Vec<FlatTreeNode> {
    build_flat_tree_impl(vault, vault_root, false, FileSortOrder::NameAsc)
}

pub fn build_flat_tree_warm_sorted(
    vault: &Vault,
    vault_root: &Path,
    sort_order: FileSortOrder,
) -> Vec<FlatTreeNode> {
    build_flat_tree_impl(vault, vault_root, false, sort_order)
}

/// Walk every active document path from `Vault` metadata, build a sorted
/// directory tree in memory, then emit a pre-order DFS flat array.
pub fn build_flat_tree(vault: &Vault, vault_root: &Path) -> Vec<FlatTreeNode> {
    build_flat_tree_impl(vault, vault_root, true, FileSortOrder::NameAsc)
}

pub fn build_flat_tree_sorted(
    vault: &Vault,
    vault_root: &Path,
    sort_order: FileSortOrder,
) -> Vec<FlatTreeNode> {
    build_flat_tree_impl(vault, vault_root, true, sort_order)
}

fn build_flat_tree_impl<'a>(
    vault: &'a Vault,
    vault_root: &Path,
    scan_empty_dirs: bool,
    sort_order: FileSortOrder,
) -> Vec<FlatTreeNode> {
    let mut root = DirNode::new();
    let expected_notes = vault.note_count();
    let mut maybe_dupes = false;
    // The tree surface is every indexed note plus every indexed asset that is
    // not already a note. Walk those two owners directly: the general
    // candidate seam computes format capabilities and sorts a duplicate Vec,
    // which is pure overhead for the Tree scope.
    let mut insert_candidate =
        |abs_path: &'a str,
         leaf_kind: Option<DocumentKind>,
         known_timestamps: Option<(Option<u64>, Option<u64>)>| {
            // Warm candidates are already vault-relative; validate directly so
            // the warm tree performs zero `canonicalize()` filesystem syscalls.
            // Only non-relative/legacy paths fall back to filesystem resolution.
            let Some(rel_path) = resolve_warm_path(abs_path, vault_root) else {
                // Absolute path outside vault_root or escaping root: ignore.
                return;
            };
            if matches!(rel_path, Cow::Owned(_)) {
                maybe_dupes = true;
            }
            let rel_str = rel_path.as_ref();
            let (mtime, ctime) = if let Some((m, c)) = known_timestamps
                .or_else(|| vault.get_timestamps(rel_str))
                .or_else(|| vault.get_timestamps(abs_path))
            {
                (secs_to_u32(m), secs_to_u32(c))
            } else if scan_empty_dirs {
                let (m, c) = path_timestamps(
                    &VaultPath::new(rel_str)
                        .expect("resolved warm path is a VaultPath")
                        .to_fs_path(vault_root),
                );
                (secs_to_u32(m), secs_to_u32(c))
            } else {
                (None, None)
            };
            insert_file(&mut root, rel_path, leaf_kind, mtime, ctime);
        };
    for (id, path, meta) in vault.notes() {
        insert_candidate(path, meta.leaf_kind(), vault.timestamps_for_id(id));
    }
    for asset in vault.asset_index.iter() {
        if vault.metadata(asset.path.as_str()).is_some() {
            continue;
        }
        insert_candidate(asset.path.as_str(), None, None);
    }
    drop(insert_candidate);
    // Include on-disk directories too, so empty folders are visible.
    if scan_empty_dirs && vault_root.is_dir() {
        insert_disk_dirs(&mut root, vault_root);
    } else {
        for dir in vault.empty_dirs() {
            insert_dir(&mut root, Cow::Borrowed(dir));
        }
    }

    let mut out = Vec::with_capacity(
        expected_notes + vault.asset_index.len() + vault.empty_dirs().size_hint().0 + 16,
    );
    flatten_children(&mut root, "", 0, sort_order, maybe_dupes, &mut out);
    out
}

/// Maximum directory nesting depth for the filesystem walk. Guards against
/// pathological nesting / symlink recursion (symlinks are never followed).
const MAX_SCAN_DEPTH: usize = 64;

/// Walk the vault on disk and emit the flat tree directly — no `Vault` and no
/// graph state required (ADR-038 Tier 1 / `get_vault_tree`).
/// Semantics mirror `build_flat_tree` so the tree is identical whether it is
/// sourced from the index or from the filesystem:
///   - `.md`/`.markdown`, `.canvas`, and `.excalidraw*` files become file
///     nodes (the same set `index_directory` ingests);
///   - every on-disk directory (including empty ones) becomes a folder node;
///   - symlinks are not followed (`follow_links: false`) and depth is capped
///     at `MAX_SCAN_DEPTH` (ADR-038 edge-case table);
///   - folders before files, alphabetical within each group.
///
/// Cost is a single `getdents64`-backed walk; no file contents are read.
pub fn fast_scan_flat_tree(vault_root: &Path) -> Vec<FlatTreeNode> {
    fast_scan_flat_tree_sorted(vault_root, FileSortOrder::NameAsc)
}

/// Parallel cold scan of the vault with the requested sort order applied
/// during flattening (no extra global re-sort pass in boot callers).
pub fn fast_scan_flat_tree_sorted(
    vault_root: &Path,
    sort_order: FileSortOrder,
) -> Vec<FlatTreeNode> {
    struct Entry {
        rel_path: String,
        is_dir: bool,
        leaf_kind: Option<DocumentKind>,
    }

    struct Collector {
        local: Vec<Entry>,
        shared: Arc<Mutex<Vec<Entry>>>,
        root: Arc<std::path::PathBuf>,
    }

    impl Drop for Collector {
        fn drop(&mut self) {
            if !self.local.is_empty() {
                if let Ok(mut shared) = self.shared.lock() {
                    shared.append(&mut self.local);
                }
            }
        }
    }

    impl ParallelVisitor for Collector {
        fn visit(&mut self, entry: Result<ignore::DirEntry, ignore::Error>) -> WalkState {
            let Ok(entry) = entry else {
                return WalkState::Continue;
            };
            if entry.depth() == 0 {
                return WalkState::Continue;
            }
            let path = entry.path();
            let Ok(rel) = path.strip_prefix(self.root.as_path()) else {
                return WalkState::Continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            if rel_str.is_empty() {
                return WalkState::Continue;
            }
            let Some(ft) = entry.file_type() else {
                return WalkState::Continue;
            };
            if ft.is_file() {
                // Fast scan reads no content: `.md` leaves stay unclassified
                // until indexed metadata supplies their content kind.
                let leaf_kind = classify_document(path, None);
                self.local.push(Entry {
                    rel_path: rel_str,
                    is_dir: false,
                    leaf_kind,
                });
            } else if ft.is_dir() {
                self.local.push(Entry {
                    rel_path: rel_str,
                    is_dir: true,
                    leaf_kind: None,
                });
            }
            WalkState::Continue
        }
    }

    struct CollectorBuilder {
        shared: Arc<Mutex<Vec<Entry>>>,
        root: Arc<std::path::PathBuf>,
    }

    impl<'s> ParallelVisitorBuilder<'s> for CollectorBuilder {
        fn build(&mut self) -> Box<dyn ParallelVisitor + 's> {
            Box::new(Collector {
                local: Vec::new(),
                shared: Arc::clone(&self.shared),
                root: Arc::clone(&self.root),
            })
        }
    }

    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2)
        .clamp(1, 4);
    let shared = Arc::new(Mutex::new(Vec::new()));
    let root = Arc::new(vault_root.to_path_buf());
    WalkBuilder::new(vault_root)
        .follow_links(false)
        .max_depth(Some(MAX_SCAN_DEPTH))
        .threads(threads)
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            !(entry.file_name().to_string_lossy() == "node_modules"
                && entry.file_type().is_some_and(|t| t.is_dir()))
        })
        .build_parallel()
        .visit(&mut CollectorBuilder {
            shared: Arc::clone(&shared),
            root: Arc::clone(&root),
        });

    let entries = std::mem::take(&mut *shared.lock().unwrap_or_else(|e| e.into_inner()));
    let mut total_entries = 0usize;
    let mut root_node = DirNode::new();
    for entry in entries {
        total_entries += 1;
        if entry.is_dir {
            insert_dir(&mut root_node, Cow::Owned(entry.rel_path));
        } else {
            insert_file(
                &mut root_node,
                Cow::Owned(entry.rel_path),
                entry.leaf_kind,
                None,
                None,
            );
        }
    }
    let mut out = Vec::with_capacity(total_entries);
    flatten_children(&mut root_node, "", 0, sort_order, false, &mut out);
    out
}

/// Fill files whose fast-scan `leaf_kind` is pending (`.md` paths) from the
/// indexed metadata. Existing kinds are kept; files with no indexed metadata
/// stay `None` rather than falling back to a filename guess.
pub fn hydrate_leaf_kinds(
    tree: &mut [FlatTreeNode],
    mut indexed_kind: impl FnMut(&str) -> Option<DocumentKind>,
) {
    for node in tree {
        if node.kind == NodeKind::File && node.leaf_kind.is_none() {
            node.leaf_kind = indexed_kind(&node.path);
        }
    }
}

fn descend_dir<'a, 'b>(mut node: &'b mut DirNode<'a>, dir_path: &Cow<'a, str>, end: usize) -> &'b mut DirNode<'a> {
    match dir_path {
        Cow::Borrowed(full) => {
            for seg in full[..end].split('/') {
                if seg.is_empty() {
                    continue;
                }
                node = node.dirs.entry(Cow::Borrowed(seg)).or_insert_with(DirNode::new);
            }
        }
        Cow::Owned(full) => {
            for seg in full[..end].split('/') {
                if seg.is_empty() {
                    continue;
                }
                if !node.dirs.contains_key(seg) {
                    node.dirs.insert(Cow::Owned(seg.to_owned()), DirNode::new());
                }
                node = node.dirs.get_mut(seg).expect("dir inserted");
            }
        }
    }
    node
}

/// Insert a vault-relative file path under `root`.
/// Root-level files push straight into `root.files` with zero `HashMap`
/// lookups or intermediate `String` allocations.
fn insert_file<'a>(
    root: &mut DirNode<'a>,
    rel_path: Cow<'a, str>,
    leaf_kind: Option<DocumentKind>,
    mtime: Option<u32>,
    ctime: Option<u32>,
) {
    let trimmed_start = rel_path.len() - rel_path.trim_start_matches('/').len();
    let trimmed_end = rel_path.trim_end_matches('/').len();
    if trimmed_start >= trimmed_end {
        return;
    }
    let last_slash = rel_path[trimmed_start..trimmed_end]
        .rfind('/')
        .map(|idx| trimmed_start + idx);
    let (target, name) = match last_slash {
        None => {
            let name = match rel_path {
                Cow::Borrowed(s) => Cow::Borrowed(&s[trimmed_start..trimmed_end]),
                Cow::Owned(s) => {
                    if trimmed_start == 0 && trimmed_end == s.len() {
                        Cow::Owned(s)
                    } else {
                        Cow::Owned(s[trimmed_start..trimmed_end].to_owned())
                    }
                }
            };
            (root, name)
        }
        Some(slash) => {
            let target = descend_dir(root, &rel_path, slash);
            let name = match rel_path {
                Cow::Borrowed(s) => Cow::Borrowed(&s[slash + 1..trimmed_end]),
                Cow::Owned(s) => Cow::Owned(s[slash + 1..trimmed_end].to_owned()),
            };
            (target, name)
        }
    };
    target.files.push(FileLeaf {
        name,
        leaf_kind,
        mtime,
        ctime,
    });
}

/// Insert a vault-relative directory path under `root`.
fn insert_dir<'a>(root: &mut DirNode<'a>, rel_path: Cow<'a, str>) {
    let trimmed_end = rel_path.trim_end_matches('/').len();
    if trimmed_end == 0 {
        return;
    }
    let _ = descend_dir(root, &rel_path, trimmed_end);
}

/// Walk on-disk subdirectories of `disk_path` and merge any that are missing
/// from `node` into the tree. This ensures empty folders show up. Skips hidden
/// directories (names starting with `.`) and `node_modules` so `.basalt`,
/// `.git`, etc. stay invisible.
fn insert_disk_dirs(node: &mut DirNode<'_>, disk_path: &Path) {
    let entries = match std::fs::read_dir(disk_path) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        if !node.dirs.contains_key(name.as_str()) {
            node.dirs.insert(Cow::Owned(name.clone()), DirNode::new());
        }
        let child = node
            .dirs
            .get_mut(name.as_str())
            .expect("disk directory inserted or present");
        insert_disk_dirs(child, &entry.path());
    }
}
/// Case-insensitive natural ordering comparator matching JS `numeric: true, sensitivity: 'base'`.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();
    let mut i = 0;
    let mut j = 0;

    while i < a_bytes.len() && j < b_bytes.len() {
        let ba = a_bytes[i];
        let bb = b_bytes[j];
        if ba.is_ascii_digit() && bb.is_ascii_digit() {
            let a_start = i;
            let mut a_num = 0u64;
            let mut a_overflow = false;
            while i < a_bytes.len() && a_bytes[i].is_ascii_digit() {
                if let Some(next) = a_num
                    .checked_mul(10)
                    .and_then(|v| v.checked_add((a_bytes[i] - b'0') as u64))
                {
                    a_num = next;
                } else {
                    a_overflow = true;
                }
                i += 1;
            }
            if a_overflow {
                a_num = std::str::from_utf8(&a_bytes[a_start..i])
                    .unwrap_or("0")
                    .parse::<u64>()
                    .unwrap_or(0);
            }
            let b_start = j;
            let mut b_num = 0u64;
            let mut b_overflow = false;
            while j < b_bytes.len() && b_bytes[j].is_ascii_digit() {
                if let Some(next) = b_num
                    .checked_mul(10)
                    .and_then(|v| v.checked_add((b_bytes[j] - b'0') as u64))
                {
                    b_num = next;
                } else {
                    b_overflow = true;
                }
                j += 1;
            }
            if b_overflow {
                b_num = std::str::from_utf8(&b_bytes[b_start..j])
                    .unwrap_or("0")
                    .parse::<u64>()
                    .unwrap_or(0);
            }
            match a_num.cmp(&b_num) {
                std::cmp::Ordering::Equal => {}
                ord => return ord,
            }
        } else {
            let a_char = ba.to_ascii_lowercase();
            let b_char = bb.to_ascii_lowercase();
            if a_char != b_char {
                return a_char.cmp(&b_char);
            }
            i += 1;
            j += 1;
        }
    }
    (a_bytes.len() - i).cmp(&(b_bytes.len() - j))
}

fn compare_entries(
    name_a: &str,
    mtime_a: Option<u32>,
    ctime_a: Option<u32>,
    name_b: &str,
    mtime_b: Option<u32>,
    ctime_b: Option<u32>,
    sort_order: FileSortOrder,
) -> std::cmp::Ordering {
    // Explicit ASCII case-insensitive natural comparator (documented parity contract).
    match sort_order {
        FileSortOrder::NameAsc => natural_cmp(name_a, name_b),
        FileSortOrder::NameDesc => natural_cmp(name_b, name_a),
        FileSortOrder::MtimeDesc => mtime_b
            .unwrap_or(0)
            .cmp(&mtime_a.unwrap_or(0))
            .then_with(|| natural_cmp(name_a, name_b)),
        FileSortOrder::MtimeAsc => mtime_a
            .unwrap_or(0)
            .cmp(&mtime_b.unwrap_or(0))
            .then_with(|| natural_cmp(name_a, name_b)),
        FileSortOrder::CtimeDesc => ctime_b
            .unwrap_or(0)
            .cmp(&ctime_a.unwrap_or(0))
            .then_with(|| natural_cmp(name_a, name_b)),
        FileSortOrder::CtimeAsc => ctime_a
            .unwrap_or(0)
            .cmp(&ctime_b.unwrap_or(0))
            .then_with(|| natural_cmp(name_a, name_b)),
    }
}

pub fn sort_flat_tree(nodes: Vec<FlatTreeNode>, sort_order: FileSortOrder) -> Vec<FlatTreeNode> {
    if nodes.len() <= 1 || sort_order == FileSortOrder::NameAsc {
        return nodes;
    }
    let mut by_parent: std::collections::HashMap<String, Vec<FlatTreeNode>> =
        std::collections::HashMap::new();
    for node in nodes {
        let parent = node
            .path
            .rsplit_once('/')
            .map(|(p, _)| p.to_string())
            .unwrap_or_default();
        by_parent.entry(parent).or_default().push(node);
    }
    fn emit(
        parent: &str,
        by_parent: &mut std::collections::HashMap<String, Vec<FlatTreeNode>>,
        sort_order: FileSortOrder,
        out: &mut Vec<FlatTreeNode>,
    ) {
        let Some(mut children) = by_parent.remove(parent) else {
            return;
        };
        let (mut folders, mut files): (Vec<_>, Vec<_>) =
            children.drain(..).partition(|n| n.kind == NodeKind::Folder);
        folders.sort_unstable_by(|a, b| {
            compare_entries(
                &a.name, a.mtime, a.ctime, &b.name, b.mtime, b.ctime, sort_order,
            )
        });
        files.sort_unstable_by(|a, b| {
            compare_entries(
                &a.name, a.mtime, a.ctime, &b.name, b.mtime, b.ctime, sort_order,
            )
        });
        for folder in folders {
            let path = folder.path.clone();
            out.push(folder);
            emit(&path, by_parent, sort_order, out);
        }
        out.extend(files);
    }
    let mut out = Vec::new();
    emit("", &mut by_parent, sort_order, &mut out);
    out
}

fn dedup_files(files: &mut Vec<FileLeaf<'_>>) {
    if files.len() <= 1 {
        return;
    }
    files.sort_unstable_by(|a, b| a.name.as_ref().cmp(b.name.as_ref()));
    let mut write = 0usize;
    for read in 1..files.len() {
        if files[write].name == files[read].name {
            if files[read].leaf_kind.is_some() {
                files[write].leaf_kind = files[read].leaf_kind;
            }
            if files[write].mtime.is_none() {
                files[write].mtime = files[read].mtime;
            }
            if files[write].ctime.is_none() {
                files[write].ctime = files[read].ctime;
            }
        } else {
            write += 1;
            if write != read {
                files.swap(write, read);
            }
        }
    }
    files.truncate(write + 1);
}

fn flatten_children(
    node: &mut DirNode<'_>,
    parent_rel: &str,
    depth: u32,
    sort_order: FileSortOrder,
    maybe_dupes: bool,
    out: &mut Vec<FlatTreeNode>,
) {
    if maybe_dupes {
        dedup_files(&mut node.files);
    }

    let mut folders: Vec<(Cow<'_, str>, DirNode<'_>)> = node.dirs.drain().collect();
    folders.sort_unstable_by(|(name_a, a), (name_b, b)| {
        compare_entries(
            name_a.as_ref(),
            a.mtime,
            a.ctime,
            name_b.as_ref(),
            b.mtime,
            b.ctime,
            sort_order,
        )
    });

    node.files.sort_unstable_by(|a, b| {
        compare_entries(
            a.name.as_ref(),
            a.mtime,
            a.ctime,
            b.name.as_ref(),
            b.mtime,
            b.ctime,
            sort_order,
        )
    });

    for (name, mut folder) in folders {
        if maybe_dupes {
            dedup_files(&mut folder.files);
        }
        let child_count = folder.child_count() as u32;
        let name_str = name.into_owned();
        let rel_path = if parent_rel.is_empty() {
            name_str.clone()
        } else {
            let mut buf = String::with_capacity(parent_rel.len() + 1 + name_str.len());
            buf.push_str(parent_rel);
            buf.push('/');
            buf.push_str(&name_str);
            buf
        };
        out.push(FlatTreeNode {
            name: name_str,
            path: rel_path.clone(),
            kind: NodeKind::Folder,
            depth,
            child_count,
            leaf_kind: None,
            mtime: folder.mtime,
            ctime: folder.ctime,
        });
        flatten_children(&mut folder, &rel_path, depth + 1, sort_order, maybe_dupes, out);
    }

    for file in node.files.drain(..) {
        let name_str = file.name.into_owned();
        let rel_path = if parent_rel.is_empty() {
            name_str.clone()
        } else {
            let mut buf = String::with_capacity(parent_rel.len() + 1 + name_str.len());
            buf.push_str(parent_rel);
            buf.push('/');
            buf.push_str(&name_str);
            buf
        };
        out.push(FlatTreeNode {
            name: name_str,
            path: rel_path,
            kind: NodeKind::File,
            depth,
            child_count: 0,
            leaf_kind: file.leaf_kind,
            mtime: file.mtime,
            ctime: file.ctime,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Vault;
    use std::fs;
    use tempfile::TempDir;

    /// Create files at the given relative paths inside a TempDir, returning the
    /// dir (must stay alive for the duration of the test) and a populated Vault.
    fn make_vault(rel_paths: &[&str]) -> (TempDir, Vault) {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        let mut vault = Vault::new();
        for rel in rel_paths {
            let abs = root.join(rel);
            if let Some(parent) = abs.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(&abs, "").unwrap();
            vault.add_note(abs.to_str().unwrap(), "");
        }
        (dir, vault)
    }

    fn strip_timestamps(tree: &[FlatTreeNode]) -> Vec<FlatTreeNode> {
        tree.iter()
            .map(|n| {
                let mut c = n.clone();
                c.mtime = None;
                c.ctime = None;
                c
            })
            .collect()
    }

    /// The expected fast-scan shape: content-indexed `.md` kinds are not known
    /// before indexing (ADR-044 §2.3), so they stay `None`; deterministic
    /// non-`.md` kinds must still match.
    fn cold_scan_expected(tree: &[FlatTreeNode]) -> Vec<FlatTreeNode> {
        strip_timestamps(tree)
            .into_iter()
            .map(|mut node| {
                if node.kind == NodeKind::File && basalt_types::is_md_path(Path::new(&node.path)) {
                    node.leaf_kind = None;
                }
                node
            })
            .collect()
    }

    #[test]
    fn folders_come_before_files_at_root() {
        let (dir, vault) = make_vault(&["readme.md", "docs/intro.md"]);
        let tree = build_flat_tree(&vault, dir.path());

        assert_eq!(tree[0].name, "docs");
        assert_eq!(tree[0].kind, NodeKind::Folder);
        assert_eq!(tree[1].name, "intro.md");
        assert_eq!(tree[1].depth, 1);
        assert_eq!(tree[2].name, "readme.md");
        assert_eq!(tree[2].kind, NodeKind::File);
    }

    #[test]
    fn depth_is_correct() {
        let (dir, vault) = make_vault(&["a/b/c.md"]);
        let tree = build_flat_tree(&vault, dir.path());

        let a = tree.iter().find(|n| n.name == "a").unwrap();
        let b = tree.iter().find(|n| n.name == "b").unwrap();
        let c = tree.iter().find(|n| n.name == "c.md").unwrap();

        assert_eq!(a.depth, 0);
        assert_eq!(b.depth, 1);
        assert_eq!(c.depth, 2);
    }

    #[test]
    fn child_count_is_correct() {
        let (dir, vault) = make_vault(&["docs/a.md", "docs/b.md", "docs/sub/c.md"]);
        let tree = build_flat_tree(&vault, dir.path());

        let docs = tree.iter().find(|n| n.name == "docs").unwrap();
        // children of docs: "sub" (folder) + "a.md" + "b.md" = 3
        assert_eq!(docs.child_count, 3);
    }

    #[test]
    fn path_has_no_leading_slash() {
        let (dir, vault) = make_vault(&["docs/intro.md"]);
        let tree = build_flat_tree(&vault, dir.path());

        for node in &tree {
            assert!(
                !node.path.starts_with('/'),
                "path should not start with '/': {}",
                node.path
            );
        }
    }

    #[test]
    fn alphabetical_within_group() {
        let (dir, vault) = make_vault(&["zebra.md", "alpha.md", "mango/x.md", "apple/y.md"]);
        let tree = build_flat_tree(&vault, dir.path());
        // Folders first: apple, mango (alpha order)
        assert_eq!(tree[0].name, "apple");
        assert_eq!(tree[2].name, "mango");
        // Files after: alpha, zebra (alpha order)
        assert_eq!(tree[4].name, "alpha.md");
        assert_eq!(tree[5].name, "zebra.md");
    }

    #[test]
    fn fast_scan_matches_vault_tree() {
        let (dir, vault) = make_vault(&[
            "docs/intro.md",
            "docs/sub/c.md",
            "readme.md",
            "zebra.md",
            "alpha.md",
            "mango/x.md",
            "apple/y.md",
            "notes/board.canvas",
        ]);
        // Asset-only folder (with an asset) and an empty folder: both must stay visible.
        fs::create_dir_all(dir.path().join("assets")).unwrap();
        let logo_path = dir.path().join("assets/logo.png");
        fs::write(&logo_path, b"png").unwrap();
        let mut vault = vault;
        if let Some(info) = crate::build_asset_info(&logo_path, dir.path()) {
            vault.asset_index.upsert(info);
        }
        fs::create_dir_all(dir.path().join("empty_folder")).unwrap();
        let via_vault = build_flat_tree(&vault, dir.path());
        let via_disk = fast_scan_flat_tree(dir.path());

        // Cold scan leaves mtime/ctime as None to eliminate per-file stat syscalls (ADR-038 §1).
        assert_eq!(
            cold_scan_expected(&via_vault),
            via_disk,
            "fast scan must emit the same tree structure as the vault index"
        );
        for node in &via_disk {
            assert!(
                node.mtime.is_none() && node.ctime.is_none(),
                "cold fast scan nodes must not issue stat calls for timestamps"
            );
        }
    }

    #[test]
    fn fast_scan_skips_hidden_and_deps_dirs() {
        let (dir, _vault) = make_vault(&["visible.md"]);
        fs::create_dir_all(dir.path().join(".basalt")).unwrap();
        fs::write(dir.path().join(".basalt/workspace.json"), "{}").unwrap();
        fs::create_dir_all(dir.path().join("node_modules/pkg")).unwrap();
        fs::write(dir.path().join("node_modules/pkg/index.js"), "x").unwrap();

        let tree = fast_scan_flat_tree(dir.path());
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["visible.md"]);
    }

    #[test]
    fn fast_scan_empty_vault_matches() {
        let (dir, vault) = make_vault(&[]);
        assert_eq!(
            strip_timestamps(&build_flat_tree(&vault, dir.path())),
            fast_scan_flat_tree(dir.path())
        );
    }
    #[test]
    fn build_flat_tree_ignores_paths_outside_vault_root() {
        let (dir, mut vault) = make_vault(&["local.md"]);
        vault.add_note("/outside/other_vault/secret.md", "");
        let tree = build_flat_tree(&vault, dir.path());
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["local.md"]);
    }
    #[test]
    fn fast_scan_handles_nested_empty_and_assets() {
        let (dir, vault) = make_vault(&["a/b/c.md", "x/y/z.canvas"]);
        fs::create_dir_all(dir.path().join("a/b/empty_deep")).unwrap();
        fs::create_dir_all(dir.path().join("standalone_empty/child")).unwrap();
        let asset_file = dir.path().join("assets/sub/photo.jpg");
        fs::create_dir_all(asset_file.parent().unwrap()).unwrap();
        fs::write(&asset_file, b"jpg").unwrap();

        let mut vault = vault;
        if let Some(info) = crate::build_asset_info(&asset_file, dir.path()) {
            vault.asset_index.upsert(info);
        }

        let via_vault = build_flat_tree(&vault, dir.path());
        let via_disk = fast_scan_flat_tree(dir.path());
        assert_eq!(
            cold_scan_expected(&via_vault),
            via_disk,
            "fast scan matches vault flat tree structure for nested directories and assets"
        );
    }

    #[test]
    fn fast_scan_leaves_md_pending_and_keeps_deterministic_kinds() {
        let dir = TempDir::new().unwrap();
        let drawing = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
        for (rel, content) in [
            ("note.md", "# Note\n"),
            ("Excalidraw/carfleet.md", drawing),
            ("sketch.excalidraw.md", drawing),
            ("foo.excalidraw.md", "# Plain prose\n"),
            (
                "board.kanban.md",
                "---\nkanban-plugin: board\n---\n\n## To Do\n",
            ),
            (
                "events.calendar.md",
                "---\ncalendar-plugin: calendar\n---\n",
            ),
            ("board.canvas", "{\"nodes\":[],\"edges\":[]}"),
            (
                "sketch.excalidraw",
                "{\"type\":\"excalidraw\",\"elements\":[]}",
            ),
            ("board.kanban", "---\nkanban-plugin: board\n---\n"),
        ] {
            let abs = dir.path().join(rel);
            if let Some(parent) = abs.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(&abs, content).unwrap();
        }

        let tree = fast_scan_flat_tree(dir.path());
        let kind = |path: &str| tree.iter().find(|n| n.path == path).unwrap().leaf_kind;

        for md in [
            "note.md",
            "Excalidraw/carfleet.md",
            "sketch.excalidraw.md",
            "foo.excalidraw.md",
            "board.kanban.md",
            "events.calendar.md",
        ] {
            assert_eq!(kind(md), None, "{md} must wait for indexed metadata");
        }
        assert_eq!(kind("board.canvas"), Some(DocumentKind::Canvas));
        assert_eq!(kind("sketch.excalidraw"), Some(DocumentKind::Drawing));
        assert_eq!(kind("board.kanban"), Some(DocumentKind::Kanban));
    }

    #[test]
    fn warm_tree_classifies_renamed_drawing_and_hydration_matches() {
        let dir = TempDir::new().unwrap();
        let drawing = "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n";
        for (rel, content) in [
            ("Excalidraw/carfleet.md", drawing),
            ("foo.excalidraw.md", "# Plain prose, no drawing marker\n"),
            ("note.md", "# Note\n"),
        ] {
            let abs = dir.path().join(rel);
            if let Some(parent) = abs.parent() {
                fs::create_dir_all(parent).unwrap();
            }
            fs::write(&abs, content).unwrap();
        }
        let mut vault = Vault::new();
        vault.add_note("Excalidraw/carfleet.md", drawing);
        vault.add_note("foo.excalidraw.md", "# Plain prose, no drawing marker\n");
        vault.add_note("note.md", "# Note\n");

        let warm = strip_timestamps(&build_flat_tree_warm(&vault, dir.path()));
        let warm_kind = |path: &str| warm.iter().find(|n| n.path == path).unwrap().leaf_kind;
        assert_eq!(
            warm_kind("Excalidraw/carfleet.md"),
            Some(DocumentKind::Drawing)
        );
        assert_eq!(warm_kind("foo.excalidraw.md"), Some(DocumentKind::Markdown));
        assert_eq!(warm_kind("note.md"), Some(DocumentKind::Markdown));

        let mut fast = strip_timestamps(&fast_scan_flat_tree(dir.path()));
        assert_eq!(
            fast.iter()
                .find(|n| n.path == "Excalidraw/carfleet.md")
                .unwrap()
                .leaf_kind,
            None
        );
        hydrate_leaf_kinds(&mut fast, |path| {
            vault.metadata(path).and_then(|meta| meta.leaf_kind())
        });
        assert_eq!(
            fast, warm,
            "hydrating the fast scan from indexed metadata must match the warm tree"
        );
    }
    #[test]
    fn build_flat_tree_uses_cached_timestamps() {
        let (dir, mut vault) = make_vault(&["cached.md"]);
        vault.set_timestamps("cached.md", Some(999888777), Some(111222333));
        let tree = build_flat_tree(&vault, dir.path());
        let node = tree.iter().find(|n| n.name == "cached.md").unwrap();
        assert_eq!(node.mtime, Some(999888777));
        assert_eq!(node.ctime, Some(111222333));
    }

    #[test]
    fn warm_tree_resolves_relative_paths_without_touching_disk() {
        let mut vault = Vault::new();
        vault.add_note("notes/a.md", "# A");
        let tree = build_flat_tree_warm(&vault, Path::new("/definitely/not/a/real/vault"));
        assert!(tree.iter().any(|node| node.path == "notes/a.md"));
    }

    #[test]
    fn build_flat_tree_warm_skips_disk_dirs() {
        let (dir, vault) = make_vault(&["note.md"]);
        fs::create_dir_all(dir.path().join("empty_folder")).unwrap();

        let full_tree = build_flat_tree(&vault, dir.path());
        assert!(full_tree.iter().any(|n| n.name == "empty_folder"));

        let warm_tree = build_flat_tree_warm(&vault, dir.path());
        assert!(!warm_tree.iter().any(|n| n.name == "empty_folder"));
        assert!(warm_tree.iter().any(|n| n.name == "note.md"));
    }
}
