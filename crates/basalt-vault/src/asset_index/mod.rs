mod file_type;
mod hash;
mod info;

pub use file_type::{infer_file_type, infer_mime_type, FileType};
pub use hash::compute_md5;
pub use info::{AssetAuditReport, AssetInfo};

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

use basalt_types::CompactString;

/// In-memory index of every non-markdown file in the vault.
///
/// Built during the vault walk (`indexer.rs`) and kept up-to-date by
/// incremental re-indexing.  The index maps vault-relative paths to
/// [`AssetInfo`] and provides methods to populate the bidirectional
/// `embeds_by` / `linked_by` relationships.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct AssetIndex {
    /// Keyed by canonical vault-relative path.
    assets: HashMap<String, AssetInfo>,
    #[serde(skip)]
    revision: u64,
}

impl AssetIndex {
    pub fn new() -> Self {
        Self {
            assets: HashMap::new(),
            revision: 0,
        }
    }

    /// Revision of indexed assets and their graph relationships.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Insert or update an asset entry. Returns a mutable reference so the
    /// caller can attach embed/link relationships.
    pub fn upsert(&mut self, info: AssetInfo) {
        self.assets.insert(info.path.clone(), info);
        self.revision = self.revision.wrapping_add(1);
    }

    /// Remove an asset by its vault-relative path.
    pub fn remove(&mut self, path: &str) -> Option<AssetInfo> {
        let removed = self.assets.remove(path);
        if removed.is_some() {
            self.revision = self.revision.wrapping_add(1);
        }
        removed
    }

    /// Look up an asset by its vault-relative path.
    pub fn get(&self, path: &str) -> Option<&AssetInfo> {
        self.assets.get(path)
    }

    /// Iterate over all assets.
    pub fn iter(&self) -> impl Iterator<Item = &AssetInfo> {
        self.assets.values()
    }

    /// Return all assets sorted by canonical path for stable UI order.
    pub fn all(&self) -> Vec<AssetInfo> {
        let mut v: Vec<AssetInfo> = self.assets.values().cloned().collect();
        v.sort_by(|a, b| a.path.cmp(&b.path));
        v
    }

    /// Number of tracked assets.
    pub fn len(&self) -> usize {
        self.assets.len()
    }

    /// Whether the index is empty.
    pub fn is_empty(&self) -> bool {
        self.assets.is_empty()
    }

    fn register_relationship<F>(&mut self, note_path: &str, targets: &[CompactString], field: F)
    where
        F: Fn(&mut AssetInfo) -> &mut Vec<String>,
    {
        if self.assets.is_empty() || targets.is_empty() {
            return;
        }
        for target in targets {
            if let Some(asset) = self.resolve_asset(target) {
                let asset_path = asset.path.clone();
                if let Some(a) = self.assets.get_mut(&asset_path) {
                    let list = field(a);
                    if !list.contains(&note_path.to_string()) {
                        list.push(note_path.to_string());
                    }
                }
            }
        }
    }

    /// Register a note's embed targets.  Each `target` string is resolved
    /// against the asset index by basename and canonical path.
    pub fn register_embeds(&mut self, note_path: &str, targets: &[CompactString]) {
        self.register_relationship(note_path, targets, |a| &mut a.embeds_by);
        self.revision = self.revision.wrapping_add(1);
    }

    /// Register a note's wikilink targets (non-embed).
    pub fn register_links(&mut self, note_path: &str, targets: &[CompactString]) {
        self.register_relationship(note_path, targets, |a| &mut a.linked_by);
        self.revision = self.revision.wrapping_add(1);
    }

    /// Clear all embed/link relationships (call before a full re-index).
    pub fn clear_references(&mut self) {
        for asset in self.assets.values_mut() {
            asset.embeds_by.clear();
            asset.linked_by.clear();
        }
        self.revision = self.revision.wrapping_add(1);
    }

    /// Remove a note from all `embeds_by` / `linked_by` lists (e.g. on
    /// document deletion).
    pub fn remove_note_references(&mut self, note_path: &str) {
        for asset in self.assets.values_mut() {
            asset.embeds_by.retain(|p| p != note_path);
            asset.linked_by.retain(|p| p != note_path);
        }
        self.revision = self.revision.wrapping_add(1);
    }

    /// Rename a note in all `embeds_by` / `linked_by` lists.
    pub fn rename_note_references(&mut self, old_path: &str, new_path: &str) {
        for asset in self.assets.values_mut() {
            for p in &mut asset.embeds_by {
                if p == old_path {
                    *p = new_path.to_string();
                }
            }
            for p in &mut asset.linked_by {
                if p == old_path {
                    *p = new_path.to_string();
                }
            }
        }
        self.revision = self.revision.wrapping_add(1);
    }

    /// Build a consistency audit report.
    pub fn audit(&self) -> AssetAuditReport {
        let mut orphan_count = 0;
        let mut hash_groups: HashMap<&str, Vec<&str>> = HashMap::new();

        for asset in self.assets.values() {
            // Orphan: no embeds and no links
            if asset.embeds_by.is_empty() && asset.linked_by.is_empty() {
                orphan_count += 1;
            }
            // Duplicate tracking: group by content_hash
            if !asset.content_hash.is_empty() {
                hash_groups
                    .entry(asset.content_hash.as_str())
                    .or_default()
                    .push(&asset.path);
            }
        }

        // Count duplicates: each group of N contributes N-1 duplicates
        let duplicate_count: usize = hash_groups
            .values()
            .filter(|g| g.len() > 1)
            .map(|g| g.len() - 1)
            .sum();

        AssetAuditReport {
            orphan_count,
            duplicate_count,
            assets: self.all(),
        }
    }

    /// Resolve a wikilink/embed target string to an asset in the index.
    ///
    /// Tries, in order:
    /// 1. Exact match on `path` (case-insensitive)
    /// 2. Bare filename match (basename only, case-insensitive)
    /// 3. Stem match, preferring the shortest path when several files share a stem.
    ///
    /// Stem matching is what lets extension-less embeds be counted as
    /// referenced — without it every `![[image]]` looks orphaned.
    pub fn resolve_asset(&self, target: &str) -> Option<&AssetInfo> {
        let target = target.trim();
        if self.assets.is_empty() || target.is_empty() {
            return None;
        }

        // 1. Exact path match (case-insensitive)
        for asset in self.assets.values() {
            if asset.path.eq_ignore_ascii_case(target) {
                return Some(asset);
            }
        }

        // 2. Bare filename match
        if let Some(target_name) = Path::new(target).file_name().and_then(|n| n.to_str()) {
            for asset in self.assets.values() {
                if asset.file_name.eq_ignore_ascii_case(target_name) {
                    return Some(asset);
                }
            }
        }

        // 3. Stem match — `![[image]]` (no extension) → `image.png`.
        let target_stem = basalt_types::stem_of(target);
        if let Some(stem) = target_stem {
            if !stem.is_empty() {
                let mut best: Option<&AssetInfo> = None;
                for asset in self.assets.values() {
                    let file_stem = basalt_types::stem_of(&asset.file_name).unwrap_or("");
                    if file_stem.eq_ignore_ascii_case(stem) {
                        let better = match best {
                            None => true,
                            Some(cur) => {
                                asset.path.len() < cur.path.len()
                                    || (asset.path.len() == cur.path.len() && asset.path < cur.path)
                            }
                        };
                        if better {
                            best = Some(asset);
                        }
                    }
                }
                if best.is_some() {
                    return best;
                }
            }
        }

        None
    }
}

#[cfg(test)]
mod tests;
