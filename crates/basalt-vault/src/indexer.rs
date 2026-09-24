#![cfg(not(target_arch = "wasm32"))]

use crate::asset_index::{infer_file_type, infer_mime_type, AssetInfo};
use crate::vault::Vault;
use basalt_parser::extract_metadata;
use basalt_types::{
    is_canvas_path, is_drawing_path, is_md_path, is_note_path, mtime_secs, stem_of, FileMetadata,
    LeafKind,
};
use ignore::WalkBuilder;
use rayon::prelude::*;
use std::collections::HashMap;
use std::path::Path;

use crate::leaf::classify_leaf;

/// Build an `AssetInfo` from a filesystem entry without synchronous content hashing.
/// Content hashing is deferred to avoid cold indexing I/O stalls on large media files.
fn build_asset_info(abs_path: &Path, vault_root: &Path) -> Option<AssetInfo> {
    let meta = abs_path.metadata().ok()?;
    let rel_path = abs_path
        .strip_prefix(vault_root)
        .ok()
        .and_then(|s| s.to_str())?
        .to_string();
    let file_name = abs_path.file_name().and_then(|n| n.to_str())?.to_string();

    Some(AssetInfo {
        rel_path,
        abs_path: abs_path.to_string_lossy().to_string(),
        file_name,
        file_type: infer_file_type(&abs_path.to_string_lossy()),
        mime_type: infer_mime_type(&abs_path.to_string_lossy()).to_string(),
        size_bytes: meta.len(),
        content_hash: String::new(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    })
}

/// One prepared note from a batch: parallel disk-read content + zero-AST
/// metadata extraction, ready for vault/search ingestion. Canvas and drawing
/// files carry `meta: None` (no markdown parsing; empty content/tags) and a
/// deterministic leaf kind; markdown files carry their content-classified
/// kind (ADR-052).
pub struct PreparedNote {
    pub path: String,
    pub meta: Option<FileMetadata>,
    pub title: String,
    pub content: String,
    pub tags: String,
    /// Leaf kind decided at index time — `classify_leaf` over content for
    /// `.md`, extension truth for canvas/drawing.
    pub leaf_kind: LeafKind,
}

/// Parallel disk-read + metadata/tag extraction for a batch of note paths
/// (markdown, canvas, and drawing). The shared kernel for full indexing,
/// [`index_directory`], [`incremental_reindex`], and the app's fused boot
/// indexing and mtime-sync re-indexing. Unreadable paths are skipped.
pub fn prepare_note_batch(paths: &[String]) -> Vec<PreparedNote> {
    paths
        .par_iter()
        .filter_map(|path| {
            let title = stem_of(path).unwrap_or(path.as_str()).to_string();
            let path_ref = Path::new(path);
            if is_canvas_path(path_ref) {
                Some(PreparedNote {
                    path: path.clone(),
                    meta: None,
                    title,
                    content: String::new(),
                    tags: String::new(),
                    leaf_kind: LeafKind::Canvas,
                })
            } else if is_drawing_path(path_ref) && !is_md_path(path_ref) {
                // Standalone `.excalidraw` — tracked as a note (tree/graph),
                // extension-truth kind, no markdown parsing.
                Some(PreparedNote {
                    path: path.clone(),
                    meta: None,
                    title,
                    content: String::new(),
                    tags: String::new(),
                    leaf_kind: LeafKind::Drawing,
                })
            } else {
                let content = std::fs::read_to_string(path).ok()?;
                let mut meta = extract_metadata(&content);
                // Single source: the content classification rides both fields,
                // so the reducers' `meta.leaf_kind = Some(note.leaf_kind)`
                // overwrite is a no-op instead of a Markdown downgrade.
                let kind = classify_leaf(path_ref, Some(&content));
                meta.leaf_kind = Some(kind.clone());
                let tags = if !meta.tags.is_empty() {
                    meta.tags.join(" ")
                } else {
                    content
                        .split_whitespace()
                        .filter(|w| w.starts_with('#') && w.len() > 1)
                        .map(|w| w.trim_start_matches('#'))
                        .collect::<Vec<_>>()
                        .join(" ")
                };
                Some(PreparedNote {
                    path: path.clone(),
                    meta: Some(meta),
                    title,
                    content,
                    tags,
                    leaf_kind: kind,
                })
            }
        })
        .collect()
}
pub fn index_directory(path: &Path) -> Vault {
    let mut vault = Vault::new();

    let walker = WalkBuilder::new(path).build();
    let mut note_files: Vec<String> = Vec::new();

    for entry in walker.flatten() {
        if entry.file_type().is_some_and(|ft| ft.is_file()) {
            let entry_path = entry.path();
            if let Some(path_str) = entry_path.to_str() {
                if is_note_path(entry_path) {
                    note_files.push(path_str.to_string());
                } else if let Some(info) = build_asset_info(entry_path, path) {
                    // Every other file: register in the asset index.
                    vault.asset_index.upsert(info);
                }
            }
        }
    }

    // Phase 1: Parallel map (Rayon) across pre-sorted note paths.
    note_files.sort_unstable();
    let prepared = prepare_note_batch(&note_files);

    // Phase 2: Sequential deterministic reduce into vault arena & graph —
    // the leaf kind rides the metadata; canvas/drawing get an empty meta
    // plus their extension-truth kind (ADR-052).
    for note in prepared {
        let mut meta = note.meta.unwrap_or_default();
        meta.leaf_kind = Some(note.leaf_kind);
        vault.add_note_metadata(&note.path, meta);
    }
    vault.graph.prune_orphan_tags();

    vault
}

/// Walk `vault_path`, re-parsing only files whose mtime is newer than the
/// recorded value in `cached_mtimes`.  Also removes documents that no longer
/// exist on disk.  Returns the updated mtime map.
pub fn incremental_reindex(
    vault_path: &Path,
    vault: &mut Vault,
    cached_mtimes: &HashMap<String, u64>,
) -> HashMap<String, u64> {
    let mut new_mtimes: HashMap<String, u64> = HashMap::new();

    let mut notes_to_reindex: Vec<String> = Vec::new();
    let walker = WalkBuilder::new(vault_path).build();
    for entry in walker.flatten() {
        if !entry.file_type().is_some_and(|ft| ft.is_file()) {
            continue;
        }
        let path = entry.path();
        let path_str = match path.to_str() {
            Some(s) => s.to_string(),
            None => continue,
        };

        let current_mtime = mtime_secs(path).unwrap_or(0);
        let cached_mtime = cached_mtimes.get(&path_str).copied().unwrap_or(0);
        new_mtimes.insert(path_str.clone(), current_mtime);

        if is_note_path(path) {
            if current_mtime > cached_mtime {
                notes_to_reindex.push(path_str);
            }
        } else if current_mtime > cached_mtime {
            // Non-note: register/update in asset index if modified.
            if let Some(info) = build_asset_info(path, vault_path) {
                vault.asset_index.upsert(info);
            }
        }
    }

    // Phase 1: Parallel map for modified notes (md, canvas, drawing).
    notes_to_reindex.sort_unstable();
    let prepared = prepare_note_batch(&notes_to_reindex);

    // Phase 2: Sequential deterministic reduce — leaf kind rides the
    // metadata (ADR-052).
    for note in prepared {
        let mut meta = note.meta.unwrap_or_default();
        meta.leaf_kind = Some(note.leaf_kind);
        vault.add_note_metadata(&note.path, meta);
    }

    // Remove documents that have been deleted since the cache was written.
    for cached_path in cached_mtimes.keys() {
        if !new_mtimes.contains_key(cached_path) {
            let p = Path::new(cached_path);
            if is_note_path(p) {
                vault.remove_note(cached_path);
            } else {
                vault.asset_index.remove(cached_path);
            }
        }
    }

    // Defensive cleanup: if graph/arena contains any document path not present
    // on disk, remove it even when it's missing from cached_mtimes.
    let stale_paths: Vec<String> = vault
        .arena
        .all_strings()
        .filter(|p| is_note_path(Path::new(p)))
        .filter(|p| !new_mtimes.contains_key(*p))
        .cloned()
        .collect();
    for path in stale_paths {
        vault.remove_note(&path);
    }

    // Defensive cleanup: asset index entries not present on disk
    let stale_assets: Vec<String> = vault
        .asset_index
        .iter()
        .filter(|a| !new_mtimes.contains_key(&a.abs_path))
        .map(|a| a.abs_path.clone())
        .collect();
    for abs_path in stale_assets {
        vault.asset_index.remove(&abs_path);
    }

    new_mtimes
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn unique_temp_dir(prefix: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let pid = std::process::id();
        std::env::temp_dir().join(format!("{}_{}_{}", prefix, pid, nanos))
    }

    #[test]
    fn test_index_directory() {
        let temp_dir = unique_temp_dir("basalt_test_dummy");
        let _ = fs::remove_dir_all(&temp_dir); // clean up before
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("a.md"), "Link to [B](b.md)").unwrap();
        fs::write(temp_dir.join("b.md"), "Link to [A](a.md)").unwrap();

        let sub_dir = temp_dir.join("sub");
        fs::create_dir(&sub_dir).unwrap();
        fs::write(sub_dir.join("c.md"), "No links here").unwrap();

        let vault = index_directory(&temp_dir);
        let id_a = vault.arena.get_id(temp_dir.join("a.md").to_str().unwrap());
        let id_b = vault.arena.get_id(temp_dir.join("b.md").to_str().unwrap());
        let id_c = vault.arena.get_id(sub_dir.join("c.md").to_str().unwrap());

        assert!(id_a.is_some(), "a.md should be in arena");
        assert!(id_b.is_some(), "b.md should be in arena");
        assert!(id_c.is_some(), "c.md should be in arena");

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_index_directory_populates_asset_index() {
        let temp_dir = unique_temp_dir("basalt_test_asset_idx");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("note.md"), "# Hello\n\n![[image.png]]").unwrap();
        fs::write(temp_dir.join("image.png"), b"fake png data").unwrap();
        fs::write(temp_dir.join("doc.pdf"), b"fake pdf data").unwrap();

        let vault = index_directory(&temp_dir);

        // Both non-md files should be in the asset index
        assert_eq!(vault.asset_index.len(), 2);
        let img = vault
            .asset_index
            .get(&format!("{}/image.png", temp_dir.display()));
        assert!(img.is_some(), "image.png should be in asset index");
        let pdf = vault
            .asset_index
            .get(&format!("{}/doc.pdf", temp_dir.display()));
        assert!(pdf.is_some(), "doc.pdf should be in asset index");

        // The note's embed should be registered against the asset
        let img = img.unwrap();
        assert_eq!(img.embeds_by.len(), 1);
        assert!(img.embeds_by[0].ends_with("note.md"));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_incremental_reindex_cleans_deleted_assets() {
        let temp_dir = unique_temp_dir("basalt_test_reidx_asset");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("a.md"), "content").unwrap();
        fs::write(temp_dir.join("old.png"), b"data").unwrap();

        let mut vault = index_directory(&temp_dir);
        assert_eq!(vault.asset_index.len(), 1);

        // Simulate: old.png deleted, new.pdf added
        fs::remove_file(temp_dir.join("old.png")).unwrap();
        fs::write(temp_dir.join("new.pdf"), b"data").unwrap();

        let old_mtimes = incremental_reindex(&temp_dir, &mut vault, &HashMap::new());
        // old.png should be gone, new.pdf should be present
        assert_eq!(vault.asset_index.len(), 1);
        assert!(vault
            .asset_index
            .get(&format!("{}/new.pdf", temp_dir.display()))
            .is_some());
        assert!(vault
            .asset_index
            .get(&format!("{}/old.png", temp_dir.display()))
            .is_none());

        // Cache should now track both
        assert!(old_mtimes.contains_key(&format!("{}/a.md", temp_dir.display())));
        assert!(old_mtimes.contains_key(&format!("{}/new.pdf", temp_dir.display())));

        fs::remove_dir_all(&temp_dir).unwrap();
    }
    #[test]
    fn test_prepare_note_batch_preserves_md_leaf_kind() {
        // Regression: the `.md` branch hardcoded `leaf_kind: Markdown`,
        // downgrading drawings/boards whose content markers classify
        // correctly — the reducer then persisted the lie into the cache.
        let temp_dir = unique_temp_dir("basalt_test_leaf_kind");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(
            temp_dir.join("scene.excalidraw.md"),
            "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n",
        )
        .unwrap();
        fs::write(
            temp_dir.join("board.md"),
            "---\nkanban-plugin: board\n---\n\n## To Do (0)\n",
        )
        .unwrap();
        fs::write(temp_dir.join("plain.md"), "# Heading\n").unwrap();

        let paths = ["scene.excalidraw.md", "board.md", "plain.md"]
            .map(|n| temp_dir.join(n).to_string_lossy().to_string());
        let prepared = prepare_note_batch(&paths);

        let kind_of = |name: &str| {
            prepared.iter().find(|p| p.path.ends_with(name)).map(|p| {
                (
                    p.leaf_kind.clone(),
                    p.meta.as_ref().and_then(|m| m.leaf_kind.clone()),
                )
            })
        };
        assert_eq!(
            kind_of("scene.excalidraw.md"),
            Some((LeafKind::Drawing, Some(LeafKind::Drawing)))
        );
        assert_eq!(
            kind_of("board.md"),
            Some((LeafKind::Kanban, Some(LeafKind::Kanban)))
        );
        assert_eq!(
            kind_of("plain.md"),
            Some((LeafKind::Markdown, Some(LeafKind::Markdown)))
        );

        // End-to-end: index_directory must persist the same kinds.
        let vault = index_directory(&temp_dir);
        for (name, expected) in [
            ("scene.excalidraw.md", LeafKind::Drawing),
            ("board.md", LeafKind::Kanban),
            ("plain.md", LeafKind::Markdown),
        ] {
            let abs = temp_dir.join(name).to_string_lossy().to_string();
            assert_eq!(
                vault.metadata(&abs).and_then(|m| m.leaf_kind.clone()),
                Some(expected),
                "{name} misclassified"
            );
        }

        fs::remove_dir_all(&temp_dir).unwrap();
    }
}
