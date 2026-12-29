use std::borrow::Cow;
use std::collections::HashMap;
use std::path::Path;

use basalt_types::{DocumentKind, FileSortOrder, VaultPath};
use ignore::WalkBuilder;

use crate::leaf::classify_document;
use crate::Vault;

use super::types::{FlatTreeNode, NodeKind};

/// A node in the temporary tree we build before flattening. Children are
/// stored unordered and sorted at emit time by the active `FileSortOrder`.
struct DirEntry {
    is_file: bool,
    /// Leaf kind for file nodes (ADR-044); `None` for folders.
    leaf_kind: Option<DocumentKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
    children: HashMap<String, DirEntry>,
}

impl DirEntry {
    fn new_folder() -> Self {
        Self {
            is_file: false,
            leaf_kind: None,
            mtime: None,
            ctime: None,
            children: HashMap::new(),
        }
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

fn build_flat_tree_impl(
    vault: &Vault,
    vault_root: &Path,
    scan_empty_dirs: bool,
    sort_order: FileSortOrder,
) -> Vec<FlatTreeNode> {
    let mut root = DirEntry::new_folder();
    // The tree surface is every indexed note plus every indexed asset that is
    // not already a note. Walk those two owners directly: the general
    // candidate seam computes format capabilities and sorts a duplicate Vec,
    // which is pure overhead for the Tree scope.
    let mut insert_candidate =
        |abs_path: &str,
         leaf_kind: Option<DocumentKind>,
         known_timestamps: Option<(Option<u64>, Option<u64>)>| {
            // Warm candidates are already vault-relative; validate directly so
            // the warm tree performs zero `canonicalize()` filesystem syscalls.
            // Only non-relative/legacy paths fall back to filesystem resolution.
            let Some(rel_path) = resolve_warm_path(abs_path, vault_root) else {
                // Absolute path outside vault_root or escaping root: ignore.
                return;
            };
            let rel_str = rel_path.as_ref();
            let (mtime, ctime) = if let Some((m, c)) = known_timestamps
                .or_else(|| vault.get_timestamps(rel_str))
                .or_else(|| vault.get_timestamps(abs_path))
            {
                (m, c)
            } else if scan_empty_dirs {
                path_timestamps(
                    &VaultPath::new(rel_str)
                        .expect("resolved warm path is a VaultPath")
                        .to_fs_path(vault_root),
                )
            } else {
                (None, None)
            };
            insert_relative(&mut root, rel_str, true, leaf_kind, mtime, ctime);
        };
    for (id, path, meta) in vault.notes() {
        insert_candidate(path, meta.leaf_kind, vault.timestamps_for_id(id));
    }
    for asset in vault.asset_index.iter() {
        if vault.metadata(asset.path.as_str()).is_some() {
            continue;
        }
        insert_candidate(asset.path.as_str(), None, None);
    }
    // Include on-disk directories too, so empty folders are visible.
    if scan_empty_dirs && vault_root.is_dir() {
        insert_disk_dirs(&mut root, vault_root);
    } else {
        for dir in vault.empty_dirs() {
            insert_relative(&mut root, dir, false, None, None, None);
        }
    }

    let mut out = Vec::new();
    flatten_children(&root, "", 0, sort_order, &mut out);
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
    let mut root = DirEntry::new_folder();
    let walker = WalkBuilder::new(vault_root)
        .follow_links(false)
        .max_depth(Some(MAX_SCAN_DEPTH))
        .filter_entry(|entry| {
            // Keep the ignore crate's own hidden/gitignore filters; add
            // node_modules explicitly (not covered by .gitignore in non-git vaults).
            if entry.depth() == 0 {
                return true;
            }
            !(entry.file_name().to_string_lossy() == "node_modules"
                && entry.file_type().is_some_and(|t| t.is_dir()))
        })
        .build();

    for entry in walker.flatten() {
        if entry.depth() == 0 {
            continue; // the vault root itself
        }
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(vault_root) else {
            continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str.is_empty() {
            continue;
        }
        let Some(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_file() {
            // Fast scan reads no content: `.md` leaves stay unclassified until
            // indexed metadata supplies their content kind (ADR-044 §2.3);
            // deterministic non-`.md` extensions classify here.
            let leaf_kind = classify_document(path, None);
            insert_relative(&mut root, &rel_str, true, leaf_kind, None, None);
        } else if ft.is_dir() {
            insert_relative(&mut root, &rel_str, false, None, None, None);
        }
    }
    let mut out = Vec::new();
    flatten_children(&root, "", 0, FileSortOrder::NameAsc, &mut out);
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

/// Recursively insert a vault-relative path under `node`.
/// `leaf_kind` lands on the file node this path terminates at (ADR-044);
/// intermediate folders always stay `None`. Splits directly on `/` so warm
/// tree construction does not allocate a temporary `Vec<&str>` per path.
fn insert_relative(
    node: &mut DirEntry,
    rel_path: &str,
    is_file: bool,
    leaf_kind: Option<DocumentKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
) {
    let rest = rel_path.trim_start_matches('/');
    if rest.is_empty() {
        return;
    }
    let (name, tail) = match rest.find('/') {
        Some(index) => (&rest[..index], &rest[index + 1..]),
        None => (rest, ""),
    };
    let tail = tail.trim_start_matches('/');
    if name.is_empty() {
        insert_relative(node, tail, is_file, leaf_kind, mtime, ctime);
        return;
    }
    let is_last = tail.is_empty();

    if !node.children.contains_key(name) {
        let entry = DirEntry {
            is_file: if is_last { is_file } else { false },
            leaf_kind: if is_last { leaf_kind } else { None },
            mtime: if is_last { mtime } else { None },
            ctime: if is_last { ctime } else { None },
            children: HashMap::new(),
        };
        node.children.insert(name.to_string(), entry);
    }
    let entry = node
        .children
        .get_mut(name)
        .expect("entry inserted or already present");

    if is_last {
        if is_file {
            entry.is_file = true;
            if leaf_kind.is_some() {
                entry.leaf_kind = leaf_kind;
            }
        }
        if entry.mtime.is_none() {
            entry.mtime = mtime;
        }
        if entry.ctime.is_none() {
            entry.ctime = ctime;
        }
    } else {
        insert_relative(entry, tail, is_file, leaf_kind, mtime, ctime);
    }
}

/// Walk on-disk subdirectories of `disk_path` and merge any that are missing
/// from `node` into the tree. This ensures empty folders show up. Skips hidden
/// directories (names starting with `.`) and `node_modules` so `.basalt`,
/// `.git`, etc. stay invisible.
fn insert_disk_dirs(node: &mut DirEntry, disk_path: &Path) {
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
        if !node.children.contains_key(&name) {
            node.children.insert(
                name.clone(),
                DirEntry {
                    is_file: false,
                    leaf_kind: None,
                    mtime: None,
                    ctime: None,
                    children: HashMap::new(),
                },
            );
        }
        let child = node
            .children
            .get_mut(&name)
            .expect("disk directory inserted or present");
        insert_disk_dirs(child, &entry.path());
    }
}
/// Case-insensitive natural ordering comparator matching JS `numeric: true, sensitivity: 'base'`.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut a_bytes = a.as_bytes();
    let mut b_bytes = b.as_bytes();

    while !a_bytes.is_empty() && !b_bytes.is_empty() {
        if a_bytes[0].is_ascii_digit() && b_bytes[0].is_ascii_digit() {
            let a_end = a_bytes
                .iter()
                .position(|c| !c.is_ascii_digit())
                .unwrap_or(a_bytes.len());
            let b_end = b_bytes
                .iter()
                .position(|c| !c.is_ascii_digit())
                .unwrap_or(b_bytes.len());
            let a_num = std::str::from_utf8(&a_bytes[..a_end])
                .unwrap_or("0")
                .parse::<u64>()
                .unwrap_or(0);
            let b_num = std::str::from_utf8(&b_bytes[..b_end])
                .unwrap_or("0")
                .parse::<u64>()
                .unwrap_or(0);
            match a_num.cmp(&b_num) {
                std::cmp::Ordering::Equal => {
                    a_bytes = &a_bytes[a_end..];
                    b_bytes = &b_bytes[b_end..];
                }
                ord => return ord,
            }
        } else {
            let a_char = a_bytes[0].to_ascii_lowercase();
            let b_char = b_bytes[0].to_ascii_lowercase();
            match a_char.cmp(&b_char) {
                std::cmp::Ordering::Equal => {
                    a_bytes = &a_bytes[1..];
                    b_bytes = &b_bytes[1..];
                }
                ord => return ord,
            }
        }
    }
    a_bytes.len().cmp(&b_bytes.len())
}

fn compare_entries(
    name_a: &str,
    mtime_a: Option<u64>,
    ctime_a: Option<u64>,
    name_b: &str,
    mtime_b: Option<u64>,
    ctime_b: Option<u64>,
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

type TreeChildRef<'a> = (&'a String, &'a DirEntry);

fn flatten_children(
    node: &DirEntry,
    parent_rel: &str,
    depth: u32,
    sort_order: FileSortOrder,
    out: &mut Vec<FlatTreeNode>,
) {
    let (mut folders, mut files): (Vec<TreeChildRef<'_>>, Vec<TreeChildRef<'_>>) =
        node.children.iter().partition(|(_, child)| !child.is_file);

    folders.sort_unstable_by(|(name_a, a), (name_b, b)| {
        compare_entries(
            name_a, a.mtime, a.ctime, name_b, b.mtime, b.ctime, sort_order,
        )
    });
    files.sort_unstable_by(|(name_a, a), (name_b, b)| {
        compare_entries(
            name_a, a.mtime, a.ctime, name_b, b.mtime, b.ctime, sort_order,
        )
    });
    for (name, folder) in folders {
        let rel_path = if parent_rel.is_empty() {
            name.clone()
        } else {
            format!("{}/{}", parent_rel, name)
        };
        out.push(FlatTreeNode {
            name: name.clone(),
            path: rel_path.clone(),
            kind: NodeKind::Folder,
            depth,
            child_count: folder.children.len() as u32,
            leaf_kind: None,
            mtime: folder.mtime,
            ctime: folder.ctime,
        });
        flatten_children(folder, &rel_path, depth + 1, sort_order, out);
    }

    for (name, file) in files {
        let rel_path = if parent_rel.is_empty() {
            name.clone()
        } else {
            format!("{}/{}", parent_rel, name)
        };
        out.push(FlatTreeNode {
            name: name.clone(),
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
            vault.metadata(path).and_then(|meta| meta.leaf_kind)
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
