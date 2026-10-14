#![cfg(not(target_arch = "wasm32"))]

use crate::asset_index::{infer_file_type, infer_mime_type, AssetInfo};
use crate::vault::Vault;
use basalt_canvas::extract_text_from_json;
use basalt_drawing::parse_drawing_content;
use basalt_parser::extract_metadata;
use basalt_types::{
    is_canvas_path, is_drawing_path, is_md_path, is_note_path, is_office_doc_path, is_pdf_path,
    is_searchable_path, mtime_secs, stem_of, FileMetadata, LeafKind,
};
use ignore::WalkBuilder;
use rayon::prelude::*;
use std::collections::HashMap;
use std::path::Path;

use crate::leaf::classify_leaf;

/// Build an `AssetInfo` from a filesystem entry without synchronous content hashing.
/// Content hashing is deferred to avoid cold indexing I/O stalls on large media files.
pub fn build_asset_info(abs_path: &Path, vault_root: &Path) -> Option<AssetInfo> {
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
/// kind (ADR-044).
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

impl PreparedNote {
    /// Resolved metadata with the indexed `leaf_kind` injected.
    pub fn resolved_metadata(&self) -> FileMetadata {
        let mut meta = self.meta.clone().unwrap_or_default();
        meta.leaf_kind = Some(self.leaf_kind.clone());
        meta
    }
}
/// Parallel disk-read + metadata/tag extraction for a batch of note paths
/// (markdown, canvas, drawing, and PDF). The shared kernel for full indexing,
/// [`index_directory`], [`incremental_reindex`], and the app's fused boot
/// indexing and mtime-sync re-indexing. Unreadable paths are skipped.
pub fn prepare_note_batch(paths: &[String]) -> Vec<PreparedNote> {
    paths
        .par_iter()
        .filter_map(|path| {
            let title = stem_of(path).unwrap_or(path.as_str()).to_string();
            let path_ref = Path::new(path);
            if is_canvas_path(path_ref) {
                let content = std::fs::read_to_string(path).ok()?;
                let extracted = extract_text_from_json(&content);
                let content = extracted.join("\n");
                Some(PreparedNote {
                    path: path.clone(),
                    meta: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: LeafKind::Canvas,
                })
            } else if is_drawing_path(path_ref) && !is_md_path(path_ref) {
                // Standalone `.excalidraw` — tracked as a note (tree/graph),
                // extension-truth kind, no markdown parsing.
                let content = std::fs::read_to_string(path).ok().unwrap_or_default();
                let payload = parse_drawing_content(&content);
                let content = payload.text_elements.join("\n");
                Some(PreparedNote {
                    path: path.clone(),
                    meta: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: LeafKind::Drawing,
                })
            } else if is_pdf_path(path_ref) || is_office_doc_path(path_ref) {
                // ponytail: VaultDb mtimes + on-disk Tantivy index skip unchanged docs on warm boot/sync; dedicated text cache table only if non-Tantivy callers need raw text.
                let within_cap = std::fs::metadata(path)
                    .map(|m| m.len() <= basalt_doc_text::MAX_DOC_BYTES as u64)
                    .unwrap_or(false);
                let content = if within_cap {
                    std::fs::read(path)
                        .ok()
                        .and_then(|bytes| basalt_doc_text::extract_text(path_ref, &bytes))
                        .unwrap_or_default()
                } else {
                    String::new()
                };
                Some(PreparedNote {
                    path: path.clone(),
                    meta: None,
                    title,
                    content,
                    tags: String::new(),
                    leaf_kind: LeafKind::Markdown,
                })
            } else {
                let content = std::fs::read_to_string(path).ok()?;
                let mut meta = extract_metadata(&content);
                // Single source: the content classification rides both fields,
                // so the reducers' `meta.leaf_kind = Some(note.leaf_kind)`
                // overwrite is a no-op instead of a Markdown downgrade.
                let kind = classify_leaf(path_ref, Some(&content));
                meta.leaf_kind = Some(kind.clone());
                // Drawings index their text elements instead of raw markdown,
                // but they tag exactly like every other kind — frontmatter
                // first, inline `#hashtag` scan when it declares none.
                let indexed_content = if kind == LeafKind::Drawing {
                    parse_drawing_content(&content).text_elements.join("\n")
                } else {
                    content.clone()
                };
                // meta.tags is already the authoritative set: extract_metadata
                // merges declared frontmatter tags with the inline #hashtag scan
                // (boundary + charset + hex/numeric exclusions), so there is no
                // separate inline fallback to write here.
                let tags = meta.tags.join(" ");
                Some(PreparedNote {
                    path: path.clone(),
                    meta: Some(meta),
                    title,
                    content: indexed_content,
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
                if is_searchable_path(entry_path) {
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
    // the leaf kind rides the metadata (ADR-044).
    for note in prepared {
        vault.add_note_metadata(&note.path, note.resolved_metadata());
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

        if is_searchable_path(path) {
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

    apply_incremental_updates(vault, &prepared, &new_mtimes, cached_mtimes);

    new_mtimes
}

/// Apply prepared updates and deletions to the in-memory vault.
/// Pure in-memory mutations (<1ms), does not perform any disk I/O.
pub fn apply_incremental_updates(
    vault: &mut Vault,
    prepared: &[PreparedNote],
    new_mtimes: &HashMap<String, u64>,
    cached_mtimes: &HashMap<String, u64>,
) {
    // Phase 2: Sequential deterministic reduce — leaf kind rides the
    // metadata (ADR-044).
    for note in prepared {
        vault.add_note_metadata(&note.path, note.resolved_metadata());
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
}

/// Sync incremental note changes and deletions directly to `VaultDb`.
/// Atomically updates only the modified and deleted rows in <0.5ms.
pub fn sync_incremental_updates_to_db(
    db: &crate::VaultDb,
    prepared: &[PreparedNote],
    new_mtimes: &HashMap<String, u64>,
    cached_mtimes: &HashMap<String, u64>,
) -> Result<(), crate::VaultDbError> {
    // 1. Batch upsert prepared notes
    let metadata_items: Vec<FileMetadata> =
        prepared.iter().map(|n| n.resolved_metadata()).collect();
    let batch: Vec<(&str, u64, &FileMetadata)> = prepared
        .iter()
        .zip(metadata_items.iter())
        .map(|(note, meta)| {
            let mtime = new_mtimes.get(&note.path).copied().unwrap_or(0);
            (note.path.as_str(), mtime, meta)
        })
        .collect();
    db.batch_upsert_notes(&batch)?;

    // 2. Identify deletions
    let mut deleted_paths = Vec::new();
    for cached_path in cached_mtimes.keys() {
        if !new_mtimes.contains_key(cached_path) {
            deleted_paths.push(cached_path.as_str());
        }
    }

    if !deleted_paths.is_empty() {
        db.delete_notes(&deleted_paths)?;
    }

    Ok(())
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

        // note.md should be indexed as a note
        assert!(vault
            .arena
            .get_id(temp_dir.join("note.md").to_str().unwrap())
            .is_some());

        // doc.pdf is now searchable (is_searchable_path), so it's in arena, not asset index
        assert!(vault
            .arena
            .get_id(temp_dir.join("doc.pdf").to_str().unwrap())
            .is_some());

        // image.png should still be in asset index (not searchable)
        let assets: Vec<_> = vault.asset_index.iter().collect();
        assert!(assets.iter().any(|a| a.abs_path.ends_with("image.png")));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_incremental_reindex_updates_mtime() {
        let temp_dir = unique_temp_dir("basalt_test_inc_reindex");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        fs::write(temp_dir.join("a.md"), "Initial content").unwrap();
        let vault = index_directory(&temp_dir);
        let mut mtimes = HashMap::new();
        for path in vault.arena.all_strings() {
            if let Some(mtime) = mtime_secs(Path::new(path)) {
                mtimes.insert(path.to_string(), mtime);
            }
        }

        // Modify a.md
        std::thread::sleep(std::time::Duration::from_millis(50));
        fs::write(temp_dir.join("a.md"), "Updated content").unwrap();

        let mut vault_clone = vault.clone();
        let new_mtimes = incremental_reindex(&temp_dir, &mut vault_clone, &mtimes);

        // new_mtimes should have the key for a.md (full path)
        let a_md_path = temp_dir.join("a.md").to_str().unwrap().to_string();
        assert!(new_mtimes.contains_key(&a_md_path));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_canvas() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_canvas");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let canvas_json =
            r#"{"nodes":[{"id":"1","type":"text","text":"Hello Canvas","x":0,"y":0}]}"#;
        fs::write(temp_dir.join("board.canvas"), canvas_json).unwrap();

        let paths = vec![temp_dir.join("board.canvas").to_str().unwrap().to_string()];
        let prepared = prepare_note_batch(&paths);

        assert_eq!(prepared.len(), 1);
        assert_eq!(prepared[0].leaf_kind, LeafKind::Canvas);
        assert!(prepared[0].content.contains("Hello Canvas"));
        assert!(prepared[0].meta.is_none());

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_drawing() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_drawing");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let drawing_json = r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"t1","text":"Hello Drawing","isDeleted":false}],"appState":{},"files":{}}"#;
        fs::write(temp_dir.join("sketch.excalidraw"), drawing_json).unwrap();

        let paths = vec![temp_dir
            .join("sketch.excalidraw")
            .to_str()
            .unwrap()
            .to_string()];
        let prepared = prepare_note_batch(&paths);
        assert_eq!(prepared.len(), 1);
        assert_eq!(prepared[0].leaf_kind, LeafKind::Drawing);
        assert!(prepared[0].content.contains("Hello Drawing"));
        assert!(prepared[0].meta.is_none());

        // Also test .excalidraw.md hybrid format
        let md_drawing = "---\nexcalidraw-plugin: parsed\ntags:\n  - sketch\n---\n\n# Excalidraw Data\n\n## Text Elements\nHello Excalidraw MD ^t1\n\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"elements\":[{\"type\":\"text\",\"text\":\"Hello Excalidraw MD\"}]}\n```\n";
        fs::write(temp_dir.join("diagram.excalidraw.md"), md_drawing).unwrap();
        let paths_md = vec![temp_dir
            .join("diagram.excalidraw.md")
            .to_str()
            .unwrap()
            .to_string()];
        let prepared_md = prepare_note_batch(&paths_md);
        assert_eq!(prepared_md.len(), 1);
        assert_eq!(prepared_md[0].leaf_kind, LeafKind::Drawing);
        assert!(prepared_md[0].content.contains("Hello Excalidraw MD"));
        // Ensure raw JSON block is NOT in searchable content
        assert!(!prepared_md[0].content.contains("```json"));

        fs::remove_dir_all(&temp_dir).unwrap();
    }

    #[test]
    fn test_prepare_note_batch_md_calendar() {
        let temp_dir = unique_temp_dir("basalt_test_prepare_md_calendar");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();
        let md = "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:1\nDTSTART:20260926T100000\nSUMMARY:Team sync\nDESCRIPTION:Discuss roadmap\nEND:VEVENT\nEND:VCALENDAR\n```\n";
        fs::write(temp_dir.join("team.md"), md).unwrap();
        let paths = vec![temp_dir.join("team.md").to_str().unwrap().to_string()];
        let prepared = prepare_note_batch(&paths);
        assert_eq!(prepared.len(), 1);
        assert_eq!(prepared[0].leaf_kind, LeafKind::Calendar);
        assert!(prepared[0].content.contains("Team sync"));
        assert!(prepared[0].content.contains("Discuss roadmap"));
        assert!(prepared[0].meta.is_some());
        fs::remove_dir_all(&temp_dir).unwrap();
    }
}
