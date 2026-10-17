use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use basalt_types::{is_searchable_path, LeafKind, VaultPath};
use ignore::{ParallelVisitor, ParallelVisitorBuilder, WalkBuilder, WalkState};
use parking_lot::Mutex;

use crate::leaf::classify_leaf;
use crate::Vault;

use super::types::{FlatTreeNode, NodeKind};

/// A node in the temporary tree we build before flattening.
/// `BTreeMap` for children gives us alphabetical ordering for free.
struct DirEntry {
    name: String,
    is_file: bool,
    /// Leaf kind for file nodes (ADR-044); `None` for folders.
    leaf_kind: Option<LeafKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
    children: BTreeMap<String, DirEntry>,
}

impl DirEntry {
    fn new_folder(name: impl Into<String>, mtime: Option<u64>, ctime: Option<u64>) -> Self {
        Self {
            name: name.into(),
            is_file: false,
            leaf_kind: None,
            mtime,
            ctime,
            children: BTreeMap::new(),
        }
    }
}

fn metadata_timestamps(m: &std::fs::Metadata) -> (Option<u64>, Option<u64>) {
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
}

fn path_timestamps(path: &Path) -> (Option<u64>, Option<u64>) {
    path.metadata()
        .ok()
        .map(|m| metadata_timestamps(&m))
        .unwrap_or((None, None))
}

/// Walk every active document path from `metadata_cache`, build a sorted
/// directory tree in memory, then emit a pre-order DFS flat array.
///
/// Sorting rules (applied at every level):
///   1. Folders come before files.
///   2. Within each group, entries are sorted case-insensitively (A-Z).
///
/// The returned `Vec` is ready for the frontend to render directly — the only
/// state the frontend needs to maintain is a `Set<path>` of open folders.
pub fn build_flat_tree(vault: &Vault, vault_root: &Path) -> Vec<FlatTreeNode> {
    let root_name = vault_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();

    let mut root = DirEntry::new_folder(root_name, None, None);
    // Source of truth for "real files" is the vault cache, not the arena, which
    // may hold unresolved link targets or historical interned paths.
    let mut paths: Vec<String> = vault.note_paths();
    for asset in vault.asset_index.all() {
        paths.push(asset.path);
    }
    paths.sort_unstable();
    paths.dedup();

    for abs_path in &paths {
        let vault_path = if let Ok(vp) = VaultPath::from_fs_path(vault_root, Path::new(abs_path)) {
            vp
        } else if let Ok(vp) = VaultPath::new(abs_path) {
            vp
        } else {
            // Absolute path outside vault_root or escaping root: ignore.
            continue;
        };
        let rel_str = vault_path.as_str();

        if rel_str.is_empty() {
            continue;
        }

        let (mtime, ctime) = path_timestamps(&vault_path.to_fs_path(vault_root));
        let parts: Vec<&str> = rel_str.split('/').filter(|s| !s.is_empty()).collect();
        let leaf_kind = vault.metadata(abs_path).and_then(|m| m.leaf_kind.clone());
        insert_path(&mut root, &parts, leaf_kind, mtime, ctime);
    }
    // Include on-disk directories too, so empty folders are visible.
    if vault_root.is_dir() {
        insert_disk_dirs(&mut root, vault_root);
    }

    let mut out = Vec::new();
    flatten_children(&root, "", 0, &mut out);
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
struct ScannedEntry {
    rel_str: String,
    is_file: bool,
    leaf_kind: Option<LeafKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
}

struct FastScanVisitorBuilder<'a> {
    vault_root: &'a Path,
    shared: Arc<Mutex<Vec<ScannedEntry>>>,
}

struct FastScanVisitor<'a> {
    vault_root: &'a Path,
    shared: Arc<Mutex<Vec<ScannedEntry>>>,
    local: Vec<ScannedEntry>,
}

impl<'s> ParallelVisitorBuilder<'s> for FastScanVisitorBuilder<'s> {
    fn build(&mut self) -> Box<dyn ParallelVisitor + 's> {
        Box::new(FastScanVisitor {
            vault_root: self.vault_root,
            shared: Arc::clone(&self.shared),
            local: Vec::with_capacity(256),
        })
    }
}

impl<'s> ParallelVisitor for FastScanVisitor<'s> {
    fn visit(&mut self, entry: Result<ignore::DirEntry, ignore::Error>) -> WalkState {
        let Ok(entry) = entry else {
            return WalkState::Continue;
        };
        if entry.depth() == 0 {
            return WalkState::Continue;
        }
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(self.vault_root) else {
            return WalkState::Continue;
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str.is_empty() {
            return WalkState::Continue;
        }
        let Some(ft) = entry.file_type() else {
            return WalkState::Continue;
        };

        let (mtime, ctime) = entry
            .metadata()
            .ok()
            .as_ref()
            .map(metadata_timestamps)
            .unwrap_or_else(|| path_timestamps(path));

        if ft.is_file() {
            let leaf_kind = if is_searchable_path(path) {
                Some(classify_leaf(path, None))
            } else {
                None
            };
            self.local.push(ScannedEntry {
                rel_str,
                is_file: true,
                leaf_kind,
                mtime,
                ctime,
            });
        } else if ft.is_dir() {
            self.local.push(ScannedEntry {
                rel_str,
                is_file: false,
                leaf_kind: None,
                mtime,
                ctime,
            });
        }

        WalkState::Continue
    }
}

impl<'s> Drop for FastScanVisitor<'s> {
    fn drop(&mut self) {
        if !self.local.is_empty() {
            let mut shared = self.shared.lock();
            shared.append(&mut self.local);
        }
    }
}

/// Cost is a multi-core work-stealing parallel walk; no file contents are read.
/// Eliminates redundant `stat` syscalls and secondary directory recursion (ADR-075).
pub fn fast_scan_flat_tree(vault_root: &Path) -> Vec<FlatTreeNode> {
    let root_name = vault_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();

    let (root_mtime, root_ctime) = path_timestamps(vault_root);
    let mut root = DirEntry::new_folder(root_name, root_mtime, root_ctime);
    let shared = Arc::new(Mutex::new(Vec::new()));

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
        .build_parallel();

    let mut builder = FastScanVisitorBuilder {
        vault_root,
        shared: Arc::clone(&shared),
    };
    walker.visit(&mut builder);

    let entries = Arc::try_unwrap(shared)
        .map(|m| m.into_inner())
        .unwrap_or_else(|m| std::mem::take(&mut *m.lock()));
    for entry in entries {
        let parts: Vec<&str> = entry.rel_str.split('/').filter(|s| !s.is_empty()).collect();
        insert_entry(
            &mut root,
            &parts,
            entry.is_file,
            entry.leaf_kind,
            entry.mtime,
            entry.ctime,
        );
    }

    let mut out = Vec::new();
    flatten_children(&root, "", 0, &mut out);
    out
}

fn insert_entry(
    node: &mut DirEntry,
    parts: &[&str],
    is_file: bool,
    leaf_kind: Option<LeafKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
) {
    if parts.is_empty() {
        return;
    }

    let name = parts[0];
    let is_last = parts.len() == 1;

    let entry = node
        .children
        .entry(name.to_string())
        .or_insert_with(|| DirEntry {
            name: name.to_string(),
            is_file: if is_last { is_file } else { false },
            leaf_kind: if is_last { leaf_kind.clone() } else { None },
            mtime: if is_last { mtime } else { None },
            ctime: if is_last { ctime } else { None },
            children: BTreeMap::new(),
        });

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
        insert_entry(entry, &parts[1..], is_file, leaf_kind, mtime, ctime);
    }
}

/// Recursively insert `parts` (the segments of a relative path) under `node`.
/// `leaf_kind` lands on the file node this path terminates at (ADR-044);
/// intermediate folders always stay `None`.
fn insert_path(
    node: &mut DirEntry,
    parts: &[&str],
    leaf_kind: Option<LeafKind>,
    mtime: Option<u64>,
    ctime: Option<u64>,
) {
    insert_entry(node, parts, true, leaf_kind, mtime, ctime);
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
        let (mtime, ctime) = path_timestamps(&entry.path());
        let child = node
            .children
            .entry(name.clone())
            .or_insert_with(|| DirEntry {
                name: name.clone(),
                is_file: false,
                leaf_kind: None,
                mtime,
                ctime,
                children: BTreeMap::new(),
            });
        if child.mtime.is_none() {
            child.mtime = mtime;
        }
        if child.ctime.is_none() {
            child.ctime = ctime;
        }
        insert_disk_dirs(child, &entry.path());
    }
}

fn flatten_children(node: &DirEntry, parent_rel: &str, depth: u32, out: &mut Vec<FlatTreeNode>) {
    let (folders, files): (Vec<&DirEntry>, Vec<&DirEntry>) =
        node.children.values().partition(|c| !c.is_file);

    for folder in folders {
        let rel_path = if parent_rel.is_empty() {
            folder.name.clone()
        } else {
            format!("{}/{}", parent_rel, folder.name)
        };
        out.push(FlatTreeNode {
            name: folder.name.clone(),
            path: rel_path.clone(),
            kind: NodeKind::Folder,
            depth,
            child_count: folder.children.len() as u32,
            leaf_kind: None,
            mtime: folder.mtime,
            ctime: folder.ctime,
        });
        flatten_children(folder, &rel_path, depth + 1, out);
    }

    for file in files {
        let rel_path = if parent_rel.is_empty() {
            file.name.clone()
        } else {
            format!("{}/{}", parent_rel, file.name)
        };
        out.push(FlatTreeNode {
            name: file.name.clone(),
            path: rel_path,
            kind: NodeKind::File,
            depth,
            child_count: 0,
            leaf_kind: file.leaf_kind.clone(),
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

        // Fast scan emits the same structure and extension leaf_kind as the vault index.
        assert_eq!(
            via_vault, via_disk,
            "fast scan must emit the same tree as the vault index"
        );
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
            build_flat_tree(&vault, dir.path()),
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
    fn fast_scan_parallel_handles_nested_empty_and_assets() {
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
        assert_eq!(via_vault, via_disk, "parallel fast scan matches vault flat tree");
    }
}
