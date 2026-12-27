mod file_type;
mod hash;
mod info;

pub use file_type::{infer_file_type, infer_file_type_by_ext, infer_mime_type};
pub use hash::compute_md5;
pub use info::AssetAuditReport;

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

use basalt_types::{stem_lower, AssetInfo, CompactString, FileMetadata};

/// One note's resolved and pending asset references (ADR-0140 §17/§53).
///
/// `embeds`/`links` hold the canonical paths of assets the note's targets
/// resolved to at registration time; `pending_*` hold the raw target strings
/// that resolved to nothing (asset not indexed yet) so a later
/// [`AssetIndex::upsert`] can flush them without a full-vault replay.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
struct NoteAssetRefs {
    embeds: Vec<String>,
    links: Vec<String>,
    pending_embeds: Vec<String>,
    pending_links: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RefKind {
    Embeds,
    Links,
}

impl NoteAssetRefs {
    fn resolved(&self, kind: RefKind) -> &Vec<String> {
        match kind {
            RefKind::Embeds => &self.embeds,
            RefKind::Links => &self.links,
        }
    }

    fn resolved_mut(&mut self, kind: RefKind) -> &mut Vec<String> {
        match kind {
            RefKind::Embeds => &mut self.embeds,
            RefKind::Links => &mut self.links,
        }
    }

    fn pending(&self, kind: RefKind) -> &Vec<String> {
        match kind {
            RefKind::Embeds => &self.pending_embeds,
            RefKind::Links => &self.pending_links,
        }
    }

    fn pending_mut(&mut self, kind: RefKind) -> &mut Vec<String> {
        match kind {
            RefKind::Embeds => &mut self.pending_embeds,
            RefKind::Links => &mut self.pending_links,
        }
    }
}

/// Lowercase lookup keys under which a pending target is indexed: the full
/// target, its file name, and its extension-less stem. An asset upsert checks
/// the same three spellings of its own path, so any target that would resolve
/// to the new asset finds its note here in O(1) rather than by scanning notes.
fn pending_keys(target: &str) -> Vec<String> {
    let lowered = target.trim().to_ascii_lowercase();
    if lowered.is_empty() {
        return Vec::new();
    }
    let mut keys = vec![lowered.clone()];
    let name = Path::new(&lowered)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(lowered.as_str())
        .to_string();
    if !keys.contains(&name) {
        keys.push(name.clone());
    }
    if let Some(stem) = stem_lower(&name) {
        if !stem.is_empty() && !keys.contains(&stem) {
            keys.push(stem);
        }
    }
    keys
}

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
    /// By-note reverse index (ADR-0140 §17): note path -> its resolved and
    /// pending asset references. Maintained at registration so removing or
    /// renaming one note touches only that note's assets, never the vault.
    #[serde(skip)]
    refs_by_note: HashMap<String, NoteAssetRefs>,
    /// Pending-target lookup: lowercase target spellings (see
    /// [`pending_keys`]) -> notes whose unresolved targets use them.
    #[serde(skip)]
    pending_by_key: HashMap<String, Vec<String>>,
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
            refs_by_note: HashMap::new(),
            pending_by_key: HashMap::new(),
        };
        idx.rebuild_indices();
        // The by-note index is derived state: rebuild it from the persisted
        // reverse-reference lists so removals stay per-note after a restore.
        for (path, info) in &idx.assets {
            for note in &info.embeds_by {
                let refs = idx.refs_by_note.entry(note.clone()).or_default();
                if !refs.embeds.contains(path) {
                    refs.embeds.push(path.clone());
                }
            }
            for note in &info.linked_by {
                let refs = idx.refs_by_note.entry(note.clone()).or_default();
                if !refs.links.contains(path) {
                    refs.links.push(path.clone());
                }
            }
        }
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
    ///
    /// Reverse references survive a row replacement: the by-note index is
    /// authoritative (ADR-0140 §53), so the merged row keeps the previous
    /// row's `embeds_by`/`linked_by` unioned with the caller's, and any
    /// pending note targets that now resolve to this asset are flushed onto
    /// it — no full-vault replay needed to reconnect a late-arriving asset.
    pub fn upsert(&mut self, info: AssetInfo) {
        let path = info.path.clone();
        let path_lower = path.to_ascii_lowercase();
        let name_lower = info.file_name.to_ascii_lowercase();
        let stem = stem_lower(&info.file_name).unwrap_or_default();
        let content_hash = info.content_hash.clone();
        let file_name = info.file_name.clone();
        // `path` is the key, so an identical row is a no-op for observers.
        let changed = self.assets.get(&path) != Some(&info);
        let previous_refs = self
            .assets
            .get(&path)
            .map(|old| (old.embeds_by.clone(), old.linked_by.clone()))
            .unwrap_or_default();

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

        let mut info = info;
        // Preserve reverse references across the row replacement (the
        // by-note index owns them; a fresh `build_asset_info` carries none).
        for note in &previous_refs.0 {
            if !info.embeds_by.contains(note) {
                info.embeds_by.push(note.clone());
            }
        }
        for note in &previous_refs.1 {
            if !info.linked_by.contains(note) {
                info.linked_by.push(note.clone());
            }
        }
        let caller_refs = (info.embeds_by.clone(), info.linked_by.clone());
        self.assets.insert(path.clone(), info);
        // Record every merged reference in the by-note index so later
        // per-note removal/rename finds it without scanning assets.
        for note in &caller_refs.0 {
            let refs = self.refs_by_note.entry(note.clone()).or_default();
            if !refs.embeds.contains(&path) {
                refs.embeds.push(path.clone());
            }
        }
        for note in &caller_refs.1 {
            let refs = self.refs_by_note.entry(note.clone()).or_default();
            if !refs.links.contains(&path) {
                refs.links.push(path.clone());
            }
        }
        // Flush pending targets that resolve to this (possibly new) asset.
        let flushed = self.flush_pending_for_asset(&path, &file_name);
        // A changed row invalidates the completed-replay marker until the
        // caller re-marks completeness (incremental paths maintain the
        // by-note index directly) or a replay runs. Removal does not need
        // this: deleting a row cannot invalidate another row's references.
        if changed {
            self.relationships_rebuilt = false;
        }
        // Bump only on an actual delta: replacing a row with an identical
        // one must not invalidate the graph snapshot and tree caches.
        if changed || flushed {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Mark relationships complete without a replay. Callers may do this
    /// only when every note is registered in the by-note index and every
    /// asset was upserted through this index (cold index, warm reconcile,
    /// incremental watcher batch over an already-complete index) — the
    /// incremental maintenance has then re-derived every edge already.
    pub fn mark_relationships_complete(&mut self) {
        if !self.assets.is_empty() {
            self.relationships_rebuilt = true;
        }
    }

    fn add_note_to_asset(&mut self, asset_path: &str, note_path: &str, kind: RefKind) -> bool {
        let Some(asset) = self.assets.get_mut(asset_path) else {
            return false;
        };
        let list = match kind {
            RefKind::Embeds => &mut asset.embeds_by,
            RefKind::Links => &mut asset.linked_by,
        };
        if list.iter().any(|p| p == note_path) {
            false
        } else {
            list.push(note_path.to_string());
            true
        }
    }

    fn remove_note_from_asset(&mut self, asset_path: &str, note_path: &str, kind: RefKind) -> bool {
        let Some(asset) = self.assets.get_mut(asset_path) else {
            return false;
        };
        let list = match kind {
            RefKind::Embeds => &mut asset.embeds_by,
            RefKind::Links => &mut asset.linked_by,
        };
        let before = list.len();
        list.retain(|p| p != note_path);
        list.len() != before
    }

    fn register_pending(&mut self, note_path: &str, targets: &[String]) {
        for target in targets {
            for key in pending_keys(target) {
                let notes = self.pending_by_key.entry(key).or_default();
                if !notes.iter().any(|n| n == note_path) {
                    notes.push(note_path.to_string());
                }
            }
        }
    }

    fn unregister_pending(&mut self, note_path: &str, targets: &[String]) {
        for target in targets {
            for key in pending_keys(target) {
                if let Some(notes) = self.pending_by_key.get_mut(&key) {
                    notes.retain(|n| n != note_path);
                    if notes.is_empty() {
                        self.pending_by_key.remove(&key);
                    }
                }
            }
        }
    }

    /// Resolve pending targets of notes that may now point at the asset just
    /// upserted. Returns whether any asset list gained a note.
    fn flush_pending_for_asset(&mut self, asset_path: &str, file_name: &str) -> bool {
        if self.pending_by_key.is_empty() {
            return false;
        }
        let mut notes: Vec<String> = Vec::new();
        for key in pending_keys(asset_path)
            .into_iter()
            .chain(pending_keys(file_name))
        {
            if let Some(candidates) = self.pending_by_key.get(&key) {
                for note in candidates {
                    if !notes.contains(note) {
                        notes.push(note.clone());
                    }
                }
            }
        }
        let mut changed = false;
        for note in notes {
            for kind in [RefKind::Embeds, RefKind::Links] {
                let targets = self
                    .refs_by_note
                    .get(&note)
                    .map(|refs| refs.pending(kind).clone())
                    .unwrap_or_default();
                if targets.is_empty() {
                    continue;
                }
                let source_dir = Path::new(&note).parent().and_then(|p| p.to_str());
                for target in targets {
                    let resolved = self
                        .resolve_asset(&target, source_dir)
                        .map(|asset| asset.path.clone());
                    let Some(resolved_path) = resolved else {
                        continue;
                    };
                    self.unregister_pending(&note, std::slice::from_ref(&target));
                    let Some(refs) = self.refs_by_note.get_mut(&note) else {
                        continue;
                    };
                    refs.pending_mut(kind).retain(|t| t != &target);
                    if !refs.resolved(kind).contains(&resolved_path) {
                        refs.resolved_mut(kind).push(resolved_path.clone());
                    }
                    changed |= self.add_note_to_asset(&resolved_path, &note, kind);
                }
            }
        }
        changed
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
            // The removed asset's referencing notes become pending again
            // (keyed by the asset path, which resolves on an exact re-add),
            // consulting only this asset's own lists — no vault scan.
            for (note, kind) in info
                .embeds_by
                .iter()
                .map(|note| (note, RefKind::Embeds))
                .chain(info.linked_by.iter().map(|note| (note, RefKind::Links)))
            {
                let refs = self.refs_by_note.entry(note.clone()).or_default();
                refs.resolved_mut(kind).retain(|p| p != path);
                if !refs.pending(kind).iter().any(|t| t == path) {
                    refs.pending_mut(kind).push(path.to_string());
                }
                self.register_pending(note, std::slice::from_ref(&path.to_string()));
            }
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

    /// Replace one note's reference field with `targets`, diffing against
    /// its previously registered set (ADR-0140 §53): embeds/links the note
    /// dropped leave their assets' lists, kept refs stay put, and targets
    /// resolving to no indexed asset become pending for a later upsert.
    /// Returns whether any asset list actually changed.
    fn set_note_refs(&mut self, note_path: &str, targets: &[CompactString], kind: RefKind) -> bool {
        let mut raw: Vec<String> = Vec::with_capacity(targets.len());
        for target in targets {
            let trimmed = target.trim();
            if !trimmed.is_empty() && !raw.iter().any(|t| t == trimmed) {
                raw.push(trimmed.to_string());
            }
        }
        let source_dir = Path::new(note_path).parent().and_then(|p| p.to_str());
        let mut new_resolved: Vec<String> = Vec::new();
        let mut new_pending: Vec<String> = Vec::new();
        for target in &raw {
            match self
                .resolve_asset(target, source_dir)
                .map(|asset| asset.path.clone())
            {
                Some(asset_path) => {
                    if !new_resolved.contains(&asset_path) {
                        new_resolved.push(asset_path);
                    }
                }
                None => new_pending.push(target.clone()),
            }
        }

        let Some(previous) = self.refs_by_note.get(note_path) else {
            if new_resolved.is_empty() && new_pending.is_empty() {
                return false;
            }
            let mut changed = false;
            for asset_path in &new_resolved {
                changed |= self.add_note_to_asset(asset_path, note_path, kind);
            }
            self.register_pending(note_path, &new_pending);
            let mut refs = NoteAssetRefs::default();
            *refs.resolved_mut(kind) = new_resolved;
            *refs.pending_mut(kind) = new_pending;
            self.refs_by_note.insert(note_path.to_string(), refs);
            return changed;
        };
        let old_resolved = previous.resolved(kind).clone();
        let old_pending = previous.pending(kind).clone();
        self.unregister_pending(note_path, &old_pending);

        let mut changed = false;
        for asset_path in &old_resolved {
            if !new_resolved.contains(asset_path) {
                changed |= self.remove_note_from_asset(asset_path, note_path, kind);
            }
        }
        for asset_path in &new_resolved {
            if !old_resolved.contains(asset_path) {
                changed |= self.add_note_to_asset(asset_path, note_path, kind);
            }
        }
        self.register_pending(note_path, &new_pending);
        if let Some(refs) = self.refs_by_note.get_mut(note_path) {
            *refs.resolved_mut(kind) = new_resolved;
            *refs.pending_mut(kind) = new_pending;
        }
        changed
    }

    /// Register a note's embed targets, replacing its previous embed set.
    /// Each `target` string is resolved against the asset index by basename
    /// and canonical path; unresolved targets stay pending until their
    /// asset is upserted.
    pub fn register_embeds(&mut self, note_path: &str, targets: &[CompactString]) {
        if self.set_note_refs(note_path, targets, RefKind::Embeds) {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Register a note's wikilink targets (non-embed), replacing its
    /// previous link set.
    pub fn register_links(&mut self, note_path: &str, targets: &[CompactString]) {
        if self.set_note_refs(note_path, targets, RefKind::Links) {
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
            // No rows to cover yet, and the marker must not arm (see above) —
            // but still record the notes' targets as pending so the assets'
            // later upserts flush them incrementally.
            self.refs_by_note.clear();
            self.pending_by_key.clear();
            for &(note_path, meta) in notes {
                self.set_note_refs(note_path, &meta.embeds, RefKind::Embeds);
                self.set_note_refs(note_path, &meta.links, RefKind::Links);
            }
            return;
        }

        // Snapshot the current (sorted) lists, then re-derive every edge
        // through the by-note index and compare. Sorting also makes the
        // outcome deterministic (note metadata iteration order is not).
        let before: HashMap<String, (Vec<String>, Vec<String>)> = self
            .assets
            .iter()
            .map(|(path, asset)| {
                let mut embeds = asset.embeds_by.clone();
                let mut links = asset.linked_by.clone();
                embeds.sort_unstable();
                links.sort_unstable();
                (path.clone(), (embeds, links))
            })
            .collect();
        for asset in self.assets.values_mut() {
            asset.embeds_by.clear();
            asset.linked_by.clear();
        }
        self.refs_by_note.clear();
        self.pending_by_key.clear();
        for &(note_path, meta) in notes {
            self.set_note_refs(note_path, &meta.embeds, RefKind::Embeds);
            self.set_note_refs(note_path, &meta.links, RefKind::Links);
        }
        let mut changed = false;
        for asset in self.assets.values_mut() {
            asset.embeds_by.sort_unstable();
            asset.linked_by.sort_unstable();
        }
        for (path, asset) in &self.assets {
            if before.get(path) != Some(&(asset.embeds_by.clone(), asset.linked_by.clone())) {
                changed = true;
                break;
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
        self.refs_by_note.clear();
        self.pending_by_key.clear();
        self.relationships_rebuilt = false;
        self.revision = self.revision.wrapping_add(1);
    }

    /// Remove a note from the `embeds_by` / `linked_by` lists of only the
    /// assets its by-note entry names (e.g. on document deletion). An
    /// unknown note is a true no-op: no scan, no revision bump.
    pub fn remove_note_references(&mut self, note_path: &str) {
        let Some(refs) = self.refs_by_note.remove(note_path) else {
            return;
        };
        self.unregister_pending(note_path, &refs.pending_embeds);
        self.unregister_pending(note_path, &refs.pending_links);
        let mut changed = false;
        for asset_path in &refs.embeds {
            changed |= self.remove_note_from_asset(asset_path, note_path, RefKind::Embeds);
        }
        for asset_path in &refs.links {
            changed |= self.remove_note_from_asset(asset_path, note_path, RefKind::Links);
        }
        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Rename a note in its by-note entry, the pending index, and the
    /// `embeds_by` / `linked_by` lists of only its own assets.
    pub fn rename_note_references(&mut self, old_path: &str, new_path: &str) {
        if old_path == new_path {
            return;
        }
        let Some(refs) = self.refs_by_note.remove(old_path) else {
            return;
        };
        let mut changed = false;
        for (kind, list) in [
            (RefKind::Embeds, refs.embeds.clone()),
            (RefKind::Links, refs.links.clone()),
        ] {
            for asset_path in &list {
                if let Some(asset) = self.assets.get_mut(asset_path) {
                    let entries = match kind {
                        RefKind::Embeds => &mut asset.embeds_by,
                        RefKind::Links => &mut asset.linked_by,
                    };
                    if entries.iter().any(|p| p == old_path) {
                        entries.retain(|p| p != old_path);
                        if !entries.iter().any(|p| p == new_path) {
                            entries.push(new_path.to_string());
                        }
                        changed = true;
                    }
                }
            }
        }
        for kind in [RefKind::Embeds, RefKind::Links] {
            let pending = refs.pending(kind).clone();
            self.unregister_pending(old_path, &pending);
            self.register_pending(new_path, &pending);
        }
        match self.refs_by_note.entry(new_path.to_string()) {
            std::collections::hash_map::Entry::Vacant(slot) => {
                slot.insert(refs);
            }
            std::collections::hash_map::Entry::Occupied(mut slot) => {
                let existing = slot.get_mut();
                for kind in [RefKind::Embeds, RefKind::Links] {
                    for path in refs.resolved(kind).clone() {
                        if !existing.resolved(kind).contains(&path) {
                            existing.resolved_mut(kind).push(path);
                        }
                    }
                    for target in refs.pending(kind).clone() {
                        if !existing.pending(kind).contains(&target) {
                            existing.pending_mut(kind).push(target);
                        }
                    }
                }
            }
        }
        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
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

    /// Return assets that would become unreferenced after deleting `note_paths`.
    ///
    /// Fails closed (returns empty) if `relationships_rebuilt` is false — during
    /// warm boot before replay completes, reverse-reference lists may be empty and
    /// reporting them would mislead destructive callers into deleting referenced
    /// attachments.
    ///
    /// Only assets actually referenced by at least one note in `note_paths` are
    /// returned (pre-existing orphans unrelated to this deletion are excluded).
    pub fn orphans_after_removing_notes(&self, note_paths: &[String]) -> Vec<AssetInfo> {
        if !self.relationships_rebuilt || note_paths.is_empty() {
            return Vec::new();
        }
        let deleting: HashSet<&str> = note_paths.iter().map(String::as_str).collect();
        let mut candidate_assets: HashSet<&str> = HashSet::new();
        for note in &deleting {
            if let Some(refs) = self.refs_by_note.get(*note) {
                for asset in &refs.embeds {
                    candidate_assets.insert(asset.as_str());
                }
                for asset in &refs.links {
                    candidate_assets.insert(asset.as_str());
                }
            }
        }
        let mut result: Vec<AssetInfo> = Vec::new();
        for asset_path in candidate_assets {
            let Some(info) = self.assets.get(asset_path) else {
                continue;
            };
            let has_surviving_ref = info
                .embeds_by
                .iter()
                .chain(info.linked_by.iter())
                .any(|note| !deleting.contains(note.as_str()));
            if !has_surviving_ref {
                result.push(info.clone());
            }
        }
        result.sort_by(|a, b| a.path.cmp(&b.path));
        result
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
