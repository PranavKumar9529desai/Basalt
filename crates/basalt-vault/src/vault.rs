use crate::asset_index::AssetIndex;
use crate::leaf::classify_document;
use basalt_graph::NodeId;
use basalt_graph::NoteGraph;
use basalt_graph::StringArena;
use basalt_parser::extract_metadata_with_frontmatter;
use basalt_types::{
    decode_frontmatter_pairs, encode_typed_pairs, validate_blob, FileMetadata, FrontmatterBlob,
    FrontmatterPool, TagKey, TypedValue, VaultChange, VaultChangeKind,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

/// Injected post-commit notification sink. `Vault` stays host-free: the
/// session installs a closure that enqueues the change for the host publisher.
#[derive(Clone, Default)]
pub struct ChangeSink(Option<Arc<dyn Fn(VaultChange) + Send + Sync>>);

impl std::fmt::Debug for ChangeSink {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChangeSink")
            .field("installed", &self.0.is_some())
            .finish()
    }
}

impl ChangeSink {
    fn emit(&self, change: VaultChange) {
        if let Some(sink) = &self.0 {
            sink(change);
        }
    }
}

/// Revisions of vault data used by the tree projection and graph snapshot
/// caches (ADR-107). `note_revision` covers the inputs of the tree payload
/// (path set, leaf kind, timestamps); `link_revision` covers links, embeds and
/// tags, which the graph snapshot reads; `asset_revision` covers attachments.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub struct VaultGraphRevision {
    pub note_revision: u64,
    pub link_revision: u64,
    pub asset_revision: u64,
}
impl From<(u64, u64)> for VaultGraphRevision {
    fn from((note_revision, asset_revision): (u64, u64)) -> Self {
        Self {
            note_revision,
            link_revision: note_revision,
            asset_revision,
        }
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Vault {
    /// Note internment + link/tag graph. `pub(crate)`: consumers must go
    /// through the note-query accessors (`notes`, `note_path`, `metadata`,
    /// `get_forward_links`) so the graph representation can evolve without
    /// breaking basalt-tables or the command layer.
    pub(crate) arena: StringArena,
    pub(crate) graph: NoteGraph,
    /// Asset index — already a self-contained module with its own surface
    /// (`AssetIndex::{upsert, remove, get, all}`), so the field stays public.
    pub asset_index: AssetIndex,
    /// Structural revision of the candidate set (paths, leaf kinds, folders):
    /// the inputs the suggest cache keys on. Timestamp-only updates must not
    /// advance this — content autosaves would wipe a 25k `SuggestIndex`.
    #[serde(skip)]
    structure_revision: u64,
    /// Combined revision of every input of the tree payload (structure and
    /// timestamps), distinct from the suggest cache's structure revision.
    #[serde(skip)]
    tree_revision: u64,
    #[serde(skip)]
    link_revision: u64,
    #[serde(skip)]
    change_sink: ChangeSink,
    #[serde(default)]
    pub(crate) frontmatter_pool: FrontmatterPool,
    #[serde(default)]
    metadata: HashMap<NodeId, FileMetadata>,
    /// Per-note revision (ADR-0140 §15): bumped on every metadata (re)add
    /// and on timestamp changes, keyed by note id. Bases delta-sync keys on
    /// this instead of hashing tag/link counts, so a same-count tag or link
    /// edit still refreshes exactly the edited note's row. Derived state:
    /// skipped in serde like the global revisions (a restored vault starts
    /// at 0 and bumps on its first edit).
    #[serde(skip)]
    note_revisions: HashMap<NodeId, u64>,
    #[serde(default)]
    timestamps: HashMap<NodeId, (Option<u64>, Option<u64>)>,
    /// Derived from `metadata` on every add/remove; never serialized so it
    /// cannot disagree with the notes after a restore.
    #[serde(skip)]
    tag_index: crate::tag_index::TagIndex,
    /// New path -> old path for the next `add_note_metadata` in a rename/move.
    #[serde(skip)]
    pending_replacements: HashMap<String, String>,
    /// Known vault-relative directory paths (including empty folders) so warm
    /// tree builds stay zero-I/O while preserving empty folders.
    #[serde(skip)]
    empty_dirs: HashSet<String>,
    /// True when the graph's tag nodes were already pruned at the end of the
    /// current note batch. Bulk hydration calls `end_note_batch()` (prune) and
    /// then `prune_orphan_tags()`; this makes the second pass a true no-op
    /// instead of a duplicate graph walk + metadata revision bump.
    #[serde(skip)]
    tags_clean: bool,
}

impl Vault {
    pub fn new() -> Self {
        Self {
            arena: StringArena::new(),
            graph: NoteGraph::new(),
            asset_index: AssetIndex::new(),
            frontmatter_pool: FrontmatterPool::new(),
            metadata: HashMap::new(),
            note_revisions: HashMap::new(),
            timestamps: HashMap::new(),
            structure_revision: 0,
            tree_revision: 0,
            link_revision: 0,
            change_sink: ChangeSink::default(),
            tag_index: crate::tag_index::TagIndex::default(),
            pending_replacements: HashMap::new(),
            empty_dirs: HashSet::new(),
            tags_clean: false,
        }
    }

    pub fn empty_dirs(&self) -> impl Iterator<Item = &str> {
        self.empty_dirs.iter().map(String::as_str)
    }

    pub fn set_empty_dirs<I>(&mut self, dirs: I) -> bool
    where
        I: IntoIterator<Item = String>,
    {
        let next: HashSet<String> = dirs
            .into_iter()
            .map(|d| d.trim_matches('/').to_string())
            .filter(|d| !d.is_empty())
            .collect();
        if next != self.empty_dirs {
            self.empty_dirs = next;
            self.bump_structure_revision();
            true
        } else {
            false
        }
    }

    pub fn add_empty_dir(&mut self, rel: &str) {
        let trimmed = rel.trim_matches('/');
        if !trimmed.is_empty() && self.empty_dirs.insert(trimmed.to_string()) {
            self.bump_structure_revision();
        }
    }

    pub fn remove_empty_dir_prefix(&mut self, prefix: &str) {
        let trimmed = prefix.trim_matches('/');
        if trimmed.is_empty() {
            return;
        }
        let slash = format!("{trimmed}/");
        let before = self.empty_dirs.len();
        self.empty_dirs
            .retain(|d| d != trimmed && !d.starts_with(&slash));
        if self.empty_dirs.len() != before {
            self.bump_structure_revision();
        }
    }

    pub fn rekey_empty_dir_prefix(&mut self, old_prefix: &str, new_prefix: &str) {
        let old_trimmed = old_prefix.trim_matches('/');
        let new_trimmed = new_prefix.trim_matches('/');
        if old_trimmed.is_empty() || new_trimmed.is_empty() || old_trimmed == new_trimmed {
            return;
        }
        let old_slash = format!("{old_trimmed}/");
        let mut changed = false;
        let updated: HashSet<String> = self
            .empty_dirs
            .drain()
            .map(|d| {
                if d == old_trimmed {
                    changed = true;
                    new_trimmed.to_string()
                } else if let Some(rest) = d.strip_prefix(&old_slash) {
                    changed = true;
                    format!("{new_trimmed}/{rest}")
                } else {
                    d
                }
            })
            .collect();
        self.empty_dirs = updated;
        if changed {
            self.bump_structure_revision();
        }
    }

    /// Pair a pending new note path with the path it replaced. The next
    /// `add_note_metadata` for `new_path` emits `old_path` in its change.
    pub fn replace_path(&mut self, old_path: &str, new_path: &str) {
        self.pending_replacements
            .insert(new_path.to_string(), old_path.to_string());
    }

    /// Install the one post-commit notification sink for a live session.
    pub fn set_change_sink(&mut self, sink: Arc<dyn Fn(VaultChange) + Send + Sync>) {
        self.change_sink = ChangeSink(Some(sink));
    }

    /// Clear the sink (tests, detached vaults).
    pub fn clear_change_sink(&mut self) {
        self.change_sink = ChangeSink::default();
    }

    /// Defer tag pruning to the end of a batch (ADR-107 step 3). Bulk loaders
    /// add thousands of notes; pruning per note walks every tag node each time.
    pub fn begin_note_batch(&mut self) {
        self.graph.set_defer_tag_prune(true);
    }

    pub fn end_note_batch(&mut self) {
        self.graph.set_defer_tag_prune(false);
        self.graph.prune_orphan_tags();
        self.tags_clean = true;
        // No unconditional link-revision bump: `add_note_metadata` and
        // `remove_note` already bump it per note whose tags/links actually
        // changed, so an empty or prose-only batch must not invalidate
        // link consumers (ADR-0140 §17 — ghost/no-op applies stay no-ops).
    }

    /// Record an attachment add/update through the change sink.
    pub fn upsert_asset(&mut self, info: basalt_types::AssetInfo) {
        let path = info.path.clone();
        self.asset_index.upsert(info);
        self.change_sink.emit(VaultChange {
            path,
            old_path: None,
            kind: VaultChangeKind::Modified,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            structural: false,
        });
    }

    pub fn remove_asset(&mut self, path: &str) {
        // Ghost removal (ADR-0140 §17): an absent asset is a true no-op —
        // no revision bump, no change emit, no scan.
        if self.asset_index.get(path).is_none() {
            return;
        }
        self.asset_index.remove(path);
        self.change_sink.emit(VaultChange {
            path: path.to_string(),
            old_path: None,
            kind: VaultChangeKind::Removed,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            structural: false,
        });
    }
    pub fn add_note_metadata(&mut self, path: &str, meta: FileMetadata) {
        self.tags_clean = false;
        debug_assert!(meta.frontmatter.as_ref().is_none_or(|blob| validate_blob(
            blob.as_slice(),
            self.frontmatter_pool.len() as u32
        )
        .is_ok()));
        self.asset_index.register_embeds(path, &meta.embeds);
        self.asset_index.register_links(path, &meta.links);
        let id = self.arena.get_id(path);
        let previous = id.and_then(|id| self.metadata.get(&id));
        let existed = previous.is_some();
        let tags_changed = previous.is_none_or(|old| old.tags != meta.tags);
        let links_changed =
            previous.is_none_or(|old| old.links != meta.links || old.embeds != meta.embeds);
        let structure_changed = previous.is_none_or(|old| old.leaf_kind != meta.leaf_kind);
        let previous_tags = previous
            .map(|old| crate::tag_index::tag_keys(&old.tags))
            .unwrap_or_default();
        let tags = crate::tag_index::tag_keys(&meta.tags);
        let id = self.graph.add_note(path, &meta, &mut self.arena);
        self.bump_note_revision(id);
        self.metadata.insert(id, meta);
        self.tag_index.remove_note(&previous_tags, id);
        self.tag_index.add_note(&tags, id);
        if structure_changed {
            self.bump_structure_revision();
        }
        if tags_changed || links_changed || !existed {
            self.link_revision = self.link_revision.wrapping_add(1);
        }
        let old_path = self.pending_replacements.remove(path);
        let structural = structure_changed || old_path.is_some();
        self.change_sink.emit(VaultChange {
            path: path.to_string(),
            old_path,
            kind: if existed {
                VaultChangeKind::Modified
            } else {
                VaultChangeKind::Created
            },
            mtime: None,
            tags_changed,
            links_changed,
            structural,
        });
    }

    /// Replay asset relationships from the persisted note metadata.
    ///
    /// Warm boot hydrates notes from redb while the asset index starts empty,
    /// so per-note registration during `populate_vault` resolves nothing and
    /// every asset is reported as an orphan. Call this after the assets exist
    /// (i.e. after `reconcile_assets` / `reconcile_assets_from_disk`).
    pub fn rebuild_asset_relationships(&mut self) {
        let notes: Vec<(&str, &FileMetadata)> = self
            .metadata
            .iter()
            .filter_map(|(&id, meta)| self.arena.get_string(id).map(|path| (path.as_str(), meta)))
            .collect();
        self.asset_index.rebuild_relationships(&notes);
        self.change_sink.emit(VaultChange {
            path: String::new(),
            old_path: None,
            kind: VaultChangeKind::Metadata,
            mtime: None,
            tags_changed: false,
            links_changed: false,
            structural: false,
        });
    }

    pub fn add_note(&mut self, path: &str, content: &str) {
        let (mut meta, frontmatter) = extract_metadata_with_frontmatter(content);
        if let Some(pairs) = &frontmatter {
            meta.frontmatter = Some(encode_typed_pairs(pairs, &mut self.frontmatter_pool));
        }
        meta.leaf_kind = classify_document(Path::new(path), Some(content));
        self.add_note_metadata(path, meta);
    }

    pub fn frontmatter_pool(&self) -> &FrontmatterPool {
        &self.frontmatter_pool
    }
    pub fn frontmatter_pool_mut(&mut self) -> &mut FrontmatterPool {
        &mut self.frontmatter_pool
    }
    pub fn frontmatter_pairs(
        &self,
        blob: &FrontmatterBlob,
    ) -> Result<Vec<(String, TypedValue)>, basalt_types::FrontmatterDecodeError> {
        decode_frontmatter_pairs(blob.as_slice(), &self.frontmatter_pool)
    }
    pub fn remove_note(&mut self, path: &str) {
        // Membership derives from `metadata` keys (ADR-0140 §17): removing
        // a note the vault does not hold (a watcher ghost, a duplicate
        // cleanup pass) is a true no-op — no asset scan, no revision bump,
        // no change emit. A path merely interned in the arena as a link
        // target is not a note and stays untouched.
        let Some(id) = self.arena.get_id(path) else {
            return;
        };
        if !self.metadata.contains_key(&id) {
            return;
        }
        self.tags_clean = false;
        self.asset_index.remove_note_references(path);
        let tags = self
            .metadata
            .get(&id)
            .map(|meta| crate::tag_index::tag_keys(&meta.tags))
            .unwrap_or_default();
        self.metadata.remove(&id);
        self.timestamps.remove(&id);
        self.note_revisions.remove(&id);
        self.graph.remove_note(path, &mut self.arena);
        self.tag_index.remove_note(&tags, id);
        self.bump_structure_revision();
        self.link_revision = self.link_revision.wrapping_add(1);
        self.change_sink.emit(VaultChange {
            path: path.to_string(),
            old_path: None,
            kind: VaultChangeKind::Removed,
            mtime: None,
            tags_changed: true,
            links_changed: true,
            structural: true,
        });
    }

    pub fn get_timestamps(&self, path: &str) -> Option<(Option<u64>, Option<u64>)> {
        self.arena
            .get_id(path)
            .and_then(|id| self.timestamps.get(&id).copied())
    }

    /// Timestamp lookup for callers that already hold the note's interned id
    /// (e.g. warm-tree building over `notes()`), avoiding a second arena hash.
    pub(crate) fn timestamps_for_id(&self, id: NodeId) -> Option<(Option<u64>, Option<u64>)> {
        self.timestamps.get(&id).copied()
    }

    pub fn set_timestamps(&mut self, path: &str, mtime: Option<u64>, ctime: Option<u64>) {
        let id = self.arena.get_or_insert(path);
        let changed = self.timestamps.insert(id, (mtime, ctime)) != Some((mtime, ctime));
        if changed {
            self.bump_note_revision(id);
            // Timestamp-only change: the tree payload refresh needs to see it,
            // but the candidate set (and thus the suggest cache) is unchanged.
            self.tree_revision = self.tree_revision.wrapping_add(1);
            self.change_sink.emit(VaultChange {
                path: path.to_string(),
                old_path: None,
                kind: VaultChangeKind::Metadata,
                mtime,
                tags_changed: false,
                links_changed: false,
                structural: false,
            });
        }
    }

    pub fn get_mtime(&self, path: &str) -> Option<u64> {
        self.get_timestamps(path).and_then(|(m, _)| m)
    }

    pub fn get_ctime(&self, path: &str) -> Option<u64> {
        self.get_timestamps(path).and_then(|(_, c)| c)
    }

    pub fn set_mtime(&mut self, path: &str, mtime: u64) {
        let id = self.arena.get_or_insert(path);
        let ctime = self.timestamps.get(&id).and_then(|(_, c)| *c);
        let changed =
            self.timestamps.insert(id, (Some(mtime), ctime)) != Some((Some(mtime), ctime));
        if changed {
            self.bump_note_revision(id);
            self.tree_revision = self.tree_revision.wrapping_add(1);
        }
    }

    pub fn set_ctime(&mut self, path: &str, ctime: u64) {
        let id = self.arena.get_or_insert(path);
        let mtime = self.timestamps.get(&id).and_then(|(m, _)| *m);
        let changed =
            self.timestamps.insert(id, (mtime, Some(ctime))) != Some((mtime, Some(ctime)));
        if changed {
            self.bump_note_revision(id);
            self.tree_revision = self.tree_revision.wrapping_add(1);
        }
    }
    /// Incoming-link count for an indexed note. The suggestion ranker uses this
    /// as its popularity signal; the graph stays private to the vault.
    pub fn note_backlinks(&self, id: NodeId) -> u32 {
        self.graph
            .get_back_links(id)
            .map_or(0, |links| links.len() as u32)
    }

    fn bump_structure_revision(&mut self) {
        self.structure_revision = self.structure_revision.wrapping_add(1);
        self.tree_revision = self.tree_revision.wrapping_add(1);
    }

    /// Structural (candidate-set) revision: advances on path/kind/folder
    /// changes, never on timestamp-only updates. Used by cache keys that only
    /// depend on what can be suggested (e.g. `SuggestCacheKey`).
    #[must_use]
    pub fn structure_revision(&self) -> u64 {
        self.structure_revision
    }

    fn bump_note_revision(&mut self, id: NodeId) {
        let revision = self.note_revisions.entry(id).or_insert(0);
        *revision = revision.wrapping_add(1);
    }

    /// Current per-note revision for `path` (ADR-0140 §15), or `None` when
    /// the vault holds no revision for it (unknown note, or a restored
    /// vault that has not been edited since the restore).
    #[must_use]
    pub fn note_revision(&self, path: &str) -> Option<u64> {
        let id = self.arena.get_id(path)?;
        self.note_revisions.get(&id).copied()
    }

    pub fn graph_revision(&self) -> VaultGraphRevision {
        VaultGraphRevision {
            note_revision: self.tree_revision,
            link_revision: self.link_revision,
            asset_revision: self.asset_index.revision(),
        }
    }
    /// (id, path, metadata) for every indexed note — the Vault-owned metadata
    /// map defines note membership, and each ID has its canonical path interned.
    pub fn notes(&self) -> impl Iterator<Item = (NodeId, &str, &FileMetadata)> {
        self.metadata.iter().map(|(&id, meta)| {
            let path = self
                .arena
                .get_string(id)
                .expect("metadata note ID is interned")
                .as_str();
            (id, path, meta)
        })
    }

    /// Path for an interned note id, if any.
    pub fn note_path(&self, id: NodeId) -> Option<&str> {
        self.arena.get_string(id).map(String::as_str)
    }

    pub fn prune_orphan_tags(&mut self) {
        if self.tags_clean {
            return;
        }
        self.graph.prune_orphan_tags();
        self.tags_clean = true;
        self.link_revision = self.link_revision.wrapping_add(1);
        self.change_sink.emit(VaultChange {
            path: String::new(),
            old_path: None,
            kind: VaultChangeKind::Metadata,
            mtime: None,
            tags_changed: true,
            links_changed: false,
            structural: false,
        });
    }

    /// All cached document paths — the real files parsed into the graph.
    /// Tag nodes and dangling wikilink targets are interned in the arena but
    /// never land here, so this is the authoritative "which notes exist" list.
    pub fn note_paths(&self) -> Vec<String> {
        self.metadata
            .keys()
            .filter_map(|id| self.arena.get_string(*id).cloned())
            .collect()
    }

    /// Document paths equal to `prefix` or nested beneath it. Used for folder
    /// delete / move / rename bookkeeping where every cached descendant must
    /// be enumerated alongside the folder itself.
    pub fn paths_under(&self, prefix: &str) -> Vec<String> {
        let boundary = format!("{prefix}/");
        self.note_paths()
            .into_iter()
            .filter(|p| p == prefix || p.starts_with(&boundary))
            .collect()
    }

    pub fn note_count(&self) -> usize {
        self.metadata.len()
    }

    pub fn all_tags(&self) -> Vec<String> {
        self.tag_index
            .counts()
            .map(|(key, _, _)| key.to_string())
            .collect()
    }

    /// Every canonical tag with its direct and subtree note counts, most-used
    /// first (`recursive`), then by key — feeds the Tags pane.
    pub fn tag_counts(&self) -> Vec<(String, u64, u64)> {
        let mut out: Vec<(String, u64, u64)> = self
            .tag_index
            .counts()
            .map(|(key, direct, recursive)| (key.to_string(), direct, recursive))
            .collect();
        out.sort_by(|a, b| b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0)));
        out
    }

    /// Canonical keys starting with `prefix`, most-used first — autocomplete.
    pub fn tag_suggestions(&self, prefix: &str, limit: usize) -> Vec<String> {
        let canonical = prefix.trim().to_lowercase();
        self.tag_index
            .prefix(&canonical, limit)
            .into_iter()
            .map(|(key, _)| key.to_string())
            .collect()
    }

    /// Note paths carrying exactly `key` (no children), for rename and the
    /// tag browser. Unknown or invalid keys yield an empty list.
    pub fn tag_notes(&self, key: &str) -> Vec<String> {
        let Ok(key) = TagKey::parse(key) else {
            return Vec::new();
        };
        self.tag_index
            .notes(key.as_str())
            .iter()
            .filter_map(|id| self.arena.get_string(*id).cloned())
            .collect()
    }

    /// Note paths carrying `key` or any child tag, for a group's browse scope.
    /// Unknown or invalid keys yield an empty list.
    pub fn tag_notes_including_children(&self, key: &str) -> Vec<String> {
        let Ok(key) = TagKey::parse(key) else {
            return Vec::new();
        };
        self.tag_index
            .subtree_notes(key.as_str())
            .iter()
            .filter_map(|id| self.arena.get_string(*id).cloned())
            .collect()
    }

    pub fn metadata(&self, path: &str) -> Option<&FileMetadata> {
        self.metadata.get(&self.arena.get_id(path)?)
    }

    /// Notes carrying no tag at all. A note whose only tags are rejected by
    /// the identity layer counts as untagged, because no surface can show it.
    pub fn untagged_notes(&self) -> Vec<String> {
        self.metadata
            .iter()
            .filter(|(_, meta)| crate::tag_index::tag_keys(&meta.tags).is_empty())
            .filter_map(|(id, _)| self.arena.get_string(*id).cloned())
            .collect()
    }

    /// Notes carrying no tag at all, counted without materializing their
    /// paths — the hygiene footer needs the number, not the transfer.
    pub fn untagged_count(&self) -> u64 {
        self.metadata
            .iter()
            .filter(|(_, meta)| crate::tag_index::tag_keys(&meta.tags).is_empty())
            .count() as u64
    }

    /// `(distinct tags, tags used by exactly one note)` for the hygiene view.
    pub fn tag_hygiene(&self) -> (u64, u64) {
        let mut total = 0u64;
        let mut singletons = 0u64;
        for (_, direct, _) in self.tag_index.counts() {
            total += 1;
            if direct == 1 {
                singletons += 1;
            }
        }
        (total, singletons)
    }

    /// Note names + paths whose filename starts with `prefix`, ranked by usage
    /// (most-backlinked first, then name) — feeds the wikilink autocomplete.
    /// Usage = number of notes that link to the target (Obsidian's "linked"
    /// ordering intent): frequently-cited notes surface before rarely-cited ones.
    pub fn link_suggestions(&self, prefix: &str) -> Vec<(String, String)> {
        let prefix_lower = prefix.to_lowercase();
        let mut out: Vec<(String, String, u64)> = self
            .note_paths()
            .into_iter()
            .filter(|p| p.ends_with(".md"))
            .filter_map(|path_str| {
                let name = Path::new(&path_str).file_name()?.to_str()?.to_string();
                if !name.to_lowercase().starts_with(&prefix_lower) {
                    return None;
                }
                let usage = self
                    .arena
                    .get_id(&path_str)
                    .and_then(|id| self.graph.get_back_links(id))
                    .map_or(0, |s| s.len()) as u64;
                Some((name, path_str, usage))
            })
            .collect();
        out.sort_by(|a, b| {
            b.2.cmp(&a.2)
                .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
        });
        out.into_iter()
            .map(|(name, path, _)| (name, path))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_vault_push_api() {
        let mut vault = Vault::new();

        vault.add_note("a.md", "This is a link to [[b.md]]");
        vault.add_note("b.md", "Links: [[a.md]], [[c.md]]");

        let id_a = vault.arena.get_id("a.md").expect("a.md should be in arena");
        let id_b = vault.arena.get_id("b.md").expect("b.md should be in arena");
        let id_c = vault.arena.get_id("c.md").expect("c.md should be in arena");

        let fwd_a = vault
            .graph
            .get_forward_links(id_a)
            .expect("a.md should have forward links");
        assert!(fwd_a.contains(&id_b), "a.md should link to b.md");

        let back_b = vault
            .graph
            .get_back_links(id_b)
            .expect("b.md should have back links");
        assert!(
            back_b.contains(&id_a),
            "b.md should have backlink from a.md"
        );

        let fwd_b = vault
            .graph
            .get_forward_links(id_b)
            .expect("b.md should have forward links");
        assert!(fwd_b.contains(&id_a), "b.md should link to a.md");
        assert!(fwd_b.contains(&id_c), "b.md should link to c.md");
    }

    #[test]
    fn change_sink_reports_each_mutation() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.add_note("a.md", "#one [[b]]");
        vault.add_note("a.md", "#two [[b]]");
        vault.remove_note("a.md");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 3, "create, edit, remove each notify once");
        assert_eq!(changes[0].kind, basalt_types::VaultChangeKind::Created);
        assert_eq!(changes[1].kind, basalt_types::VaultChangeKind::Modified);
        assert_eq!(changes[2].kind, basalt_types::VaultChangeKind::Removed);
        assert_eq!(changes[0].path, "a.md");
    }

    #[test]
    fn replacement_reports_the_old_path() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.replace_path("old.md", "folder/new.md");
        vault.add_note("folder/new.md", "body");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].old_path.as_deref(), Some("old.md"));
        assert!(changes[0].structural);
    }

    #[test]
    fn prose_change_has_no_derived_flags() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));

        vault.add_note("a.md", "#topic\nfirst");
        vault.add_note("a.md", "#topic\nsecond");

        let changes = changes.lock().unwrap();
        assert_eq!(changes.len(), 2);
        assert!(!changes[1].tags_changed);
        assert!(!changes[1].links_changed);
        assert!(!changes[1].structural);
    }

    #[test]
    fn prose_edits_leave_link_revision_alone() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#topic\nfirst draft");
        let before = vault.graph_revision();

        vault.add_note("a.md", "#topic\nsecond draft, same tag");

        let after = vault.graph_revision();
        assert_eq!(before.link_revision, after.link_revision);
        assert_eq!(before.note_revision, after.note_revision);
    }

    #[test]
    fn canvas_card_tags_reach_the_tag_index() {
        let mut vault = Vault::new();
        vault.add_note(
            "board.canvas",
            r#"{"nodes":[{"id":"1","type":"text","text":"check #ideas"}]}"#,
        );
        assert_eq!(
            vault.tag_notes("ideas"),
            vec!["board.canvas".to_string()],
            "card text tags are part of the vault tag index"
        );
    }

    #[test]
    fn tag_change_bumps_link_revision_without_touching_structure() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#one");
        let before = vault.graph_revision();

        vault.add_note("a.md", "#two");

        let after = vault.graph_revision();
        assert!(after.link_revision > before.link_revision);
        assert_eq!(before.note_revision, after.note_revision);
    }

    #[test]
    fn frontmatter_pairs_returns_corrupt_blob_error() {
        let vault = Vault::new();
        assert!(vault
            .frontmatter_pairs(&FrontmatterBlob::default())
            .is_err());
    }

    #[test]
    fn link_suggestions_rank_by_backlink_count_then_name() {
        let mut vault = Vault::new();
        // `target.md` is linked by two notes; `other.md` by one; `unused.md` by none.
        vault.add_note("target.md", "body");
        vault.add_note("other.md", "body");
        vault.add_note("unused.md", "body");
        vault.add_note("alpha.md", "[[target.md]]");
        vault.add_note("beta.md", "[[target.md]]");
        vault.add_note("gamma.md", "[[other.md]]");

        // Prefix `t` matches only `target.md`.
        let suggestions = vault.link_suggestions("t");
        assert_eq!(
            suggestions,
            vec![("target.md".to_string(), "target.md".to_string())],
            "single prefix match still surfaces"
        );

        // Broad prefix: most-backlinked first, ties broken alphabetically.
        let suggestions = vault.link_suggestions("");
        let names: Vec<&str> = suggestions.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "target.md",
                "other.md",
                "alpha.md",
                "beta.md",
                "gamma.md",
                "unused.md"
            ],
            "usage (backlink count) desc, then name asc"
        );
    }

    #[test]
    fn tag_index_tracks_children_and_prunes_on_remove() {
        let mut vault = Vault::new();
        vault.add_note(
            "a.md",
            "---\ntags: [mainframe, mainframe/test]\n---\n#topic\n",
        );
        vault.add_note("b.md", "---\ntags: [mainframe/test/ascii]\n---\nbody\n");

        fn count(vault: &Vault, key: &str) -> Option<(u64, u64)> {
            vault
                .tag_counts()
                .into_iter()
                .find(|(tag, _, _)| tag == key)
                .map(|(_, direct, recursive)| (direct, recursive))
        }
        assert_eq!(
            count(&vault, "mainframe"),
            Some((1, 2)),
            "parent counts the child note"
        );
        assert_eq!(count(&vault, "mainframe/test"), Some((1, 2)));
        assert_eq!(count(&vault, "mainframe/test/ascii"), Some((1, 1)));
        assert_eq!(vault.tag_notes("mainframe"), vec!["a.md".to_string()]);
        assert_eq!(
            vault.tag_notes_including_children("mainframe"),
            vec!["a.md".to_string(), "b.md".to_string()],
            "a group browse includes the child tag's notes"
        );
        assert_eq!(
            vault.tag_suggestions("mainframe/t", 10),
            vec![
                "mainframe/test".to_string(),
                "mainframe/test/ascii".to_string()
            ]
        );

        vault.remove_note("b.md");
        assert_eq!(count(&vault, "mainframe"), Some((1, 1)));
        assert_eq!(
            count(&vault, "mainframe/test/ascii"),
            None,
            "pruned with its last holder"
        );
    }

    #[test]
    fn graph_revision_tracks_note_and_asset_changes() {
        let mut vault = Vault::new();
        let initial = vault.graph_revision();

        vault.add_note("note.md", "# topic\n[[target]]");
        let after_note = vault.graph_revision();
        assert_ne!(after_note.note_revision, initial.note_revision);
        assert_eq!(
            after_note.asset_revision, initial.asset_revision,
            "a note whose references resolve to no asset must not bump the asset revision"
        );

        vault.asset_index.upsert(basalt_types::AssetInfo {
            path: "image.png".into(),
            file_name: "image.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 0,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        assert_ne!(
            vault.graph_revision().asset_revision,
            after_note.asset_revision
        );
    }

    #[test]
    fn frontmatter_and_body_tag_yield_one_tag() {
        let mut vault = Vault::new();
        vault.add_note("notes/a.md", "---\ntags: [\"#work\"]\n---\n#work\n");
        assert_eq!(vault.all_tags(), vec!["work".to_string()]);
    }

    #[test]
    fn per_note_revision_bumps_on_same_count_tag_and_link_edits() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#one\n[[b]]");
        let before = vault.note_revision("a.md").expect("revision after add");

        // Same tag count, different tag.
        vault.add_note("a.md", "#two\n[[b]]");
        let after_tag = vault
            .note_revision("a.md")
            .expect("revision after tag edit");
        assert_ne!(before, after_tag, "same-count tag edit must bump");

        // Same link count, different link target.
        vault.add_note("a.md", "#two\n[[c]]");
        let after_link = vault
            .note_revision("a.md")
            .expect("revision after link edit");
        assert_ne!(after_tag, after_link, "same-count link edit must bump");

        // An unrelated note keeps its own revision.
        vault.add_note("b.md", "body");
        let b_rev = vault.note_revision("b.md").expect("b revision");
        vault.add_note("a.md", "#two\n[[c]]\nmore prose");
        assert_eq!(vault.note_revision("b.md"), Some(b_rev));
    }

    #[test]
    fn ghost_removal_is_a_true_no_op() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));
        vault.add_note("a.md", "![[photo.png]]");
        vault.asset_index.upsert(basalt_types::AssetInfo {
            path: "photo.png".into(),
            file_name: "photo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 3,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        let revision_before = vault.graph_revision();
        let asset_revision_before = vault.asset_index.revision();
        let emits_before = changes.lock().unwrap().len();

        vault.remove_note("ghost.md");
        vault.remove_asset("ghost.png");

        assert_eq!(vault.graph_revision(), revision_before);
        assert_eq!(vault.asset_index.revision(), asset_revision_before);
        assert_eq!(
            changes.lock().unwrap().len(),
            emits_before,
            "ghost removals must not emit"
        );
        assert_eq!(
            vault.asset_index.get("photo.png").unwrap().embeds_by,
            vec!["a.md"],
            "live references are untouched by ghost removals"
        );
    }

    #[test]
    fn prune_after_end_note_batch_is_a_no_op() {
        use std::sync::{Arc, Mutex};

        let mut vault = Vault::new();
        let changes = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&changes);
        vault.set_change_sink(Arc::new(move |change| {
            sink.lock().unwrap().push(change);
        }));
        vault.begin_note_batch();
        vault.add_note("a.md", "---\ntags: [work]\n---\nbody");
        vault.end_note_batch();
        let revision_before = vault.graph_revision();
        let emits_before = changes.lock().unwrap().len();

        vault.prune_orphan_tags();

        assert_eq!(vault.graph_revision(), revision_before);
        assert_eq!(
            changes.lock().unwrap().len(),
            emits_before,
            "hydration's trailing prune must not duplicate prune/bump/emit"
        );
    }

    #[test]
    fn asset_arriving_after_note_flushes_pending_embed_and_dropped_embed_clears() {
        let mut vault = Vault::new();
        vault.add_note("note.md", "![[photo.png]]");
        assert!(
            vault.asset_index.get("photo.png").is_none(),
            "no asset row yet"
        );

        vault.upsert_asset(basalt_types::AssetInfo {
            path: "photo.png".into(),
            file_name: "photo.png".into(),
            file_type: basalt_types::FileType::Image,
            mime_type: "image/png".into(),
            size_bytes: 3,
            content_hash: String::new(),
            width: None,
            height: None,
            embeds_by: Vec::new(),
            linked_by: Vec::new(),
        });
        assert_eq!(
            vault.asset_index.get("photo.png").unwrap().embeds_by,
            vec!["note.md"],
            "the pending embed flushes when the asset registers"
        );

        vault.add_note("note.md", "no embeds left");
        assert!(
            vault
                .asset_index
                .get("photo.png")
                .unwrap()
                .embeds_by
                .is_empty(),
            "re-registering the note without the embed drops the reverse ref"
        );
    }
    #[test]
    fn timestamp_only_updates_keep_candidate_structure_revision_stable() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "first body");
        let content_before = vault.content_revision();
        let structure_before = vault.structure_revision();
        let graph_before = vault.graph_revision();

        vault.set_timestamps("a.md", Some(10), Some(20));
        assert_eq!(
            vault.content_revision(),
            content_before,
            "timestamp-only updates must not advance the suggest cache revision"
        );
        assert_eq!(vault.structure_revision(), structure_before);
        assert_ne!(
            vault.graph_revision().note_revision,
            graph_before.note_revision,
            "tree payload revision still tracks timestamp changes"
        );

        // Content-only autosave: same leaf kind/tags with refreshed timestamps.
        vault.add_note("a.md", "second body");
        vault.set_timestamps("a.md", Some(11), Some(21));
        assert_eq!(vault.content_revision(), content_before);

        // Structural change (new path) still advances the suggest key.
        vault.add_note("b.md", "new note");
        assert_ne!(vault.content_revision().note_revision, structure_before);
    }
}
