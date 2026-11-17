mod file_type;
mod hash;
mod info;

pub use file_type::{infer_file_type, infer_file_type_by_ext, infer_mime_type};
pub use hash::compute_md5;
pub use info::AssetAuditReport;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

use basalt_types::{stem_lower, AssetInfo, CompactString, FileMetadata};

/// In-memory index of every non-markdown file in the vault.
///
/// Built during the vault walk (`indexer.rs`) and kept up-to-date by
/// incremental re-indexing.  The index maps vault-relative paths to
/// [`AssetInfo`] and provides methods to populate the bidirectional
#[derive(Debug, Default, Clone, Serialize)]
pub struct AssetIndex {
    /// Keyed by canonical vault-relative path.
    assets: HashMap<String, AssetInfo>,
    /// Lowercase canonical path -> canonical path.
    path_lookup: HashMap<String, String>,
    /// Lowercase file_name -> candidates (canonical paths), sorted by length then path.
    name_lookup: HashMap<String, Vec<String>>,
    /// Lowercase stem -> candidates (canonical paths), sorted by length then path.
    stem_lookup: HashMap<String, Vec<String>>,
    /// MD5 content hash -> candidates (canonical paths), sorted by length then path.
    hash_lookup: HashMap<String, Vec<String>>,
    revision: u64,
    /// Set by [`AssetIndex::rebuild_relationships`]. Warm boot hydrates notes
    /// from redb while this index starts empty, so without a replay every
    /// asset looks orphaned — destructive callers must refuse until it is set.
    #[serde(default)]
    relationships_rebuilt: bool,
}

impl<'de> Deserialize<'de> for AssetIndex {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        #[derive(Deserialize)]
        struct RawIndex {
            assets: HashMap<String, AssetInfo>,
        }
        let raw = RawIndex::deserialize(deserializer)?;
        let mut idx = Self {
            assets: raw.assets,
            path_lookup: HashMap::new(),
            name_lookup: HashMap::new(),
            stem_lookup: HashMap::new(),
            hash_lookup: HashMap::new(),
            revision: 0,
            relationships_rebuilt: false,
        };
        idx.rebuild_indices();
        Ok(idx)
    }
}

fn insert_candidate(vec: &mut Vec<String>, path: String) {
    if !vec.contains(&path) {
        vec.push(path);
        vec.sort_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
    }
}

fn remove_candidate(vec: &mut Vec<String>, path: &str) {
    vec.retain(|p| p != path);
}

impl AssetIndex {
    pub fn new() -> Self {
        Self::default()
    }

    /// Revision of indexed assets and their graph relationships.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Rebuild all secondary lookup maps from the primary `assets` table.
    pub fn rebuild_indices(&mut self) {
        self.path_lookup.clear();
        self.name_lookup.clear();
        self.stem_lookup.clear();
        self.hash_lookup.clear();
        for (path, info) in &self.assets {
            let path_lower = path.to_ascii_lowercase();
            let name_lower = info.file_name.to_ascii_lowercase();
            let stem = stem_lower(&info.file_name).unwrap_or_default();
            self.path_lookup.insert(path_lower, path.clone());
            insert_candidate(
                self.name_lookup.entry(name_lower).or_default(),
                path.clone(),
            );
            if !stem.is_empty() {
                insert_candidate(self.stem_lookup.entry(stem).or_default(), path.clone());
            }
            if !info.content_hash.is_empty() {
                insert_candidate(
                    self.hash_lookup
                        .entry(info.content_hash.clone())
                        .or_default(),
                    path.clone(),
                );
            }
        }
    }

    /// Insert or update an asset entry.
    pub fn upsert(&mut self, info: AssetInfo) {
        let path = info.path.clone();
        let path_lower = path.to_ascii_lowercase();
        let name_lower = info.file_name.to_ascii_lowercase();
        let stem = stem_lower(&info.file_name).unwrap_or_default();
        let content_hash = info.content_hash.clone();
        // `path` is the key, so an identical row is a no-op for observers.
        let changed = self.assets.get(&path) != Some(&info);

        if let Some(old) = self.assets.get(&path) {
            let old_name_lower = old.file_name.to_ascii_lowercase();
            let old_stem = stem_lower(&old.file_name).unwrap_or_default();
            if old_name_lower != name_lower {
                if let Some(c) = self.name_lookup.get_mut(&old_name_lower) {
                    remove_candidate(c, &path);
                }
            }
            if old_stem != stem {
                if let Some(c) = self.stem_lookup.get_mut(&old_stem) {
                    remove_candidate(c, &path);
                }
            }
            if old.content_hash != content_hash && !old.content_hash.is_empty() {
                if let Some(c) = self.hash_lookup.get_mut(&old.content_hash) {
                    remove_candidate(c, &path);
                    if c.is_empty() {
                        self.hash_lookup.remove(&old.content_hash);
                    }
                }
            }
        }

        self.path_lookup.insert(path_lower, path.clone());
        insert_candidate(
            self.name_lookup.entry(name_lower).or_default(),
            path.clone(),
        );
        if !stem.is_empty() {
            insert_candidate(self.stem_lookup.entry(stem).or_default(), path.clone());
        }
        if !content_hash.is_empty() {
            insert_candidate(
                self.hash_lookup.entry(content_hash).or_default(),
                path.clone(),
            );
        }

        self.assets.insert(path, info);
        // A new/updated row starts with no reverse references, so the marker
        // must drop until a replay runs against it. Removal does not need this:
        // deleting a row cannot invalidate another row's references, and a
        // later re-add goes through this path.
        self.relationships_rebuilt = false;
        // Bump only on an actual row delta: replacing a row with an identical
        // one must not invalidate the graph snapshot and tree caches. This is
        // the same discipline `rebuild_relationships` follows.
        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Remove an asset by its vault-relative path.
    pub fn remove(&mut self, path: &str) -> Option<AssetInfo> {
        let removed = self.assets.remove(path);
        if let Some(info) = &removed {
            self.path_lookup.remove(&path.to_ascii_lowercase());
            let name_lower = info.file_name.to_ascii_lowercase();
            if let Some(c) = self.name_lookup.get_mut(&name_lower) {
                remove_candidate(c, path);
                if c.is_empty() {
                    self.name_lookup.remove(&name_lower);
                }
            }
            let stem = stem_lower(&info.file_name).unwrap_or_default();
            if let Some(c) = self.stem_lookup.get_mut(&stem) {
                remove_candidate(c, path);
                if c.is_empty() {
                    self.stem_lookup.remove(&stem);
                }
            }
            if !info.content_hash.is_empty() {
                if let Some(c) = self.hash_lookup.get_mut(&info.content_hash) {
                    remove_candidate(c, path);
                    if c.is_empty() {
                        self.hash_lookup.remove(&info.content_hash);
                    }
                }
            }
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

    /// First asset with this content hash whose parent directory is `dir`
    /// (`""` = vault root). Candidates are ordered by path length then path, so
    /// the shallowest duplicate wins, deterministically.
    pub fn find_by_hash_in_dir(&self, hash: &str, dir: &str) -> Option<&AssetInfo> {
        if hash.is_empty() {
            return None;
        }
        let want = dir.trim_matches('/');
        self.hash_lookup.get(hash)?.iter().find_map(|path| {
            let parent = Path::new(path)
                .parent()
                .and_then(|p| p.to_str())
                .unwrap_or("");
            (parent.trim_matches('/') == want)
                .then(|| self.assets.get(path))
                .flatten()
        })
    }

    fn register_relationship<F>(
        &mut self,
        note_path: &str,
        targets: &[CompactString],
        field: F,
    ) -> bool
    where
        F: Fn(&mut AssetInfo) -> &mut Vec<String>,
    {
        if self.assets.is_empty() || targets.is_empty() {
            return false;
        }
        let mut changed = false;
        let source_dir = Path::new(note_path).parent().and_then(|p| p.to_str());
        for target in targets {
            if let Some(asset) = self.resolve_asset(target.as_str(), source_dir) {
                let asset_path = asset.path.clone();
                if let Some(a) = self.assets.get_mut(&asset_path) {
                    let list = field(a);
                    if !list.iter().any(|p| p == note_path) {
                        list.push(note_path.to_string());
                        changed = true;
                    }
                }
            }
        }
        changed
    }

    fn collect_relationships<F>(
        &self,
        note_path: &str,
        targets: &[CompactString],
        out: &mut HashMap<String, (Vec<String>, Vec<String>)>,
        field: F,
    ) where
        F: Fn(&mut (Vec<String>, Vec<String>)) -> &mut Vec<String>,
    {
        let source_dir = Path::new(note_path).parent().and_then(|p| p.to_str());
        for target in targets {
            let Some(asset_path) = self
                .resolve_asset(target.as_str(), source_dir)
                .map(|asset| asset.path.as_str())
            else {
                continue;
            };
            let list = field(
                out.get_mut(asset_path)
                    .expect("resolved path is an indexed asset"),
            );
            if !list.iter().any(|p| p == note_path) {
                list.push(note_path.to_string());
            }
        }
    }

    /// Register a note's embed targets.  Each `target` string is resolved
    /// against the asset index by basename and canonical path.
    pub fn register_embeds(&mut self, note_path: &str, targets: &[CompactString]) {
        if self.register_relationship(note_path, targets, |a| &mut a.embeds_by) {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Register a note's wikilink targets (non-embed).
    pub fn register_links(&mut self, note_path: &str, targets: &[CompactString]) {
        if self.register_relationship(note_path, targets, |a| &mut a.linked_by) {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Whether a full relationship replay has run against this index.
    ///
    /// `false` means `embeds_by`/`linked_by` may be incomplete — an index
    /// populated while the relationships could not be resolved (warm boot)
    /// reports every asset as an orphan, so deletion must fail closed.
    pub fn relationships_rebuilt(&self) -> bool {
        self.relationships_rebuilt
    }

    /// Rebuild `embeds_by` / `linked_by` from persisted note metadata.
    ///
    /// Warm boot hydrates notes from redb *before* `reconcile_assets` re-adds
    /// the assets, so `add_note_metadata`'s registration sees an empty index
    /// and nothing replays the edges afterwards. This is that replay: clear
    /// both lists, then re-resolve every note's embeds and links.
    ///
    /// Bumps `revision` at most once. Registering per note would bump it N
    /// times and republish the tree N times.
    ///
    /// An empty asset set is a no-op and does **not** arm the rebuilt marker:
    /// a replay with no rows cannot have covered any asset, and arming it was
    /// what let warm-boot cleanup treat referenced attachments as orphans.
    ///
    /// Bumps `revision` at most once, and not at all when the sets were already
    /// identical. "No-op" means: no asset rows, or every asset's sorted
    /// `embeds_by`/`linked_by` equals the re-derived set. The bump invalidates
    /// the graph snapshot and tree caches, so unchanged replays must not bump.
    pub fn rebuild_relationships(&mut self, notes: &[(&str, &FileMetadata)]) {
        if self.assets.is_empty() {
            return;
        }

        // Build the target sets off to the side, then swap them in. Sorting
        // also makes the order deterministic (note metadata iteration order is
        // not).
        let mut next: HashMap<String, (Vec<String>, Vec<String>)> = self
            .assets
            .keys()
            .map(|path| (path.clone(), (Vec::new(), Vec::new())))
            .collect();
        for &(note_path, meta) in notes {
            self.collect_relationships(note_path, &meta.embeds, &mut next, |sets| &mut sets.0);
            self.collect_relationships(note_path, &meta.links, &mut next, |sets| &mut sets.1);
        }

        let mut changed = false;
        for (path, (mut embeds, mut links)) in next {
            embeds.sort_unstable();
            links.sort_unstable();
            let asset = self
                .assets
                .get_mut(&path)
                .expect("path came from the asset index");
            asset.embeds_by.sort_unstable();
            asset.linked_by.sort_unstable();
            if asset.embeds_by != embeds || asset.linked_by != links {
                changed = true;
                asset.embeds_by = embeds;
                asset.linked_by = links;
            }
        }
        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
        self.relationships_rebuilt = true;
    }

    /// Clear all embed/link relationships (call before a full re-index).
    ///
    /// Also drops the rebuilt marker: the lists are now empty, so a destructive
    /// caller must not trust them until a replay runs again.
    pub fn clear_references(&mut self) {
        for asset in self.assets.values_mut() {
            asset.embeds_by.clear();
            asset.linked_by.clear();
        }
        self.relationships_rebuilt = false;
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
    fn resolve_candidate<'a>(
        &'a self,
        candidates: &[String],
        source_dir: Option<&str>,
    ) -> Option<&'a AssetInfo> {
        if candidates.is_empty() {
            return None;
        }
        if let Some(dir) = source_dir {
            let dir_prefix = dir.trim_matches('/');
            if !dir_prefix.is_empty() {
                if let Some(path) = candidates.iter().find(|p| {
                    p.strip_prefix(dir_prefix)
                        .map(|rem| rem.starts_with('/') && !rem[1..].contains('/'))
                        .unwrap_or(false)
                }) {
                    if let Some(asset) = self.assets.get(path) {
                        return Some(asset);
                    }
                }
            }
        }
        self.assets.get(&candidates[0])
    }

    /// Resolve a wikilink/embed target string to an asset in the index,
    /// prioritizing assets in `source_dir` if provided (Obsidian link resolution contract).
    pub fn resolve_asset(&self, target: &str, source_dir: Option<&str>) -> Option<&AssetInfo> {
        let target = target.trim();
        if self.assets.is_empty() || target.is_empty() {
            return None;
        }

        // 1. Exact path match (case-insensitive)
        if let Some(dir) = source_dir {
            let trimmed = dir.trim_matches('/');
            if !trimmed.is_empty() {
                let candidate = format!("{}/{}", trimmed, target).to_ascii_lowercase();
                if let Some(path) = self.path_lookup.get(&candidate) {
                    if let Some(asset) = self.assets.get(path) {
                        return Some(asset);
                    }
                }
            }
        }

        let target_lower = target.to_ascii_lowercase();
        if let Some(path) = self.path_lookup.get(&target_lower) {
            if let Some(asset) = self.assets.get(path) {
                return Some(asset);
            }
        }

        // 2. Bare filename match
        let target_name = Path::new(target)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(target);
        let name_lower = target_name.to_ascii_lowercase();
        if let Some(candidates) = self.name_lookup.get(&name_lower) {
            if let Some(asset) = self.resolve_candidate(candidates, source_dir) {
                return Some(asset);
            }
        }

        // 3. Stem match: `![[image]]` (no extension) -> `image.png`
        if let Some(stem) = stem_lower(target) {
            if let Some(candidates) = self.stem_lookup.get(&stem) {
                if let Some(asset) = self.resolve_candidate(candidates, source_dir) {
                    return Some(asset);
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests;
