use crate::asset_index::AssetIndex;
use crate::leaf::classify_document;
use basalt_graph::NodeId;
use basalt_graph::NoteGraph;
use basalt_graph::StringArena;
use basalt_parser::extract_metadata_with_frontmatter;
use basalt_types::{
    decode_frontmatter_pairs, encode_typed_pairs, validate_blob, FileMetadata, FrontmatterBlob,
    FrontmatterPool, TagKey, TypedValue,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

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
    #[serde(skip)]
    structure_revision: u64,
    #[serde(skip)]
    link_revision: u64,
    #[serde(skip)]
    journal: crate::journal::ChangeJournal,
    #[serde(default)]
    pub(crate) frontmatter_pool: FrontmatterPool,
    #[serde(default)]
    metadata: HashMap<NodeId, FileMetadata>,
    #[serde(default)]
    timestamps: HashMap<NodeId, (Option<u64>, Option<u64>)>,
    /// Derived from `metadata` on every add/remove; never serialized so it
    /// cannot disagree with the notes after a restore.
    #[serde(skip)]
    tag_index: crate::tag_index::TagIndex,
}

impl Vault {
    pub fn new() -> Self {
        Self {
            arena: StringArena::new(),
            graph: NoteGraph::new(),
            asset_index: AssetIndex::new(),
            frontmatter_pool: FrontmatterPool::new(),
            metadata: HashMap::new(),
            timestamps: HashMap::new(),
            structure_revision: 0,
            link_revision: 0,
            journal: crate::journal::ChangeJournal::default(),
            tag_index: crate::tag_index::TagIndex::default(),
        }
    }

    /// Start recording invalidation families for a live session.
    pub fn enable_journal(&mut self) {
        self.journal.enable();
    }

    pub fn disable_journal(&mut self) {
        self.journal.disable();
    }

    /// Take the pending invalidation batch (host emission happens outside this
    /// crate; `basalt-vault` stays host-free).
    pub fn take_change_batch(&mut self) -> Option<crate::journal::ChangeBatch> {
        self.journal.take()
    }

    /// Defer tag pruning to the end of a batch (ADR-107 step 3). Bulk loaders
    /// add thousands of notes; pruning per note walks every tag node each time.
    pub fn begin_note_batch(&mut self) {
        self.graph.set_defer_tag_prune(true);
    }

    pub fn end_note_batch(&mut self) {
        self.graph.set_defer_tag_prune(false);
        self.graph.prune_orphan_tags();
        self.link_revision = self.link_revision.wrapping_add(1);
    }

    /// Record an attachment add/update and its invalidation family.
    pub fn upsert_asset(&mut self, info: basalt_types::AssetInfo) {
        self.asset_index.upsert(info);
        self.journal.record(crate::journal::FamilyMask::ASSETS, "");
    }

    pub fn remove_asset(&mut self, path: &str) {
        self.asset_index.remove(path);
        self.journal.record(crate::journal::FamilyMask::ASSETS, "");
    }
    pub fn add_note_metadata(&mut self, path: &str, meta: FileMetadata) {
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
        let links_changed = previous.is_none_or(|old| {
            old.links != meta.links || old.embeds != meta.embeds || old.tags != meta.tags
        });
        let structure_changed = previous.is_none_or(|old| old.leaf_kind != meta.leaf_kind);
        let previous_tags = previous
            .map(|old| crate::tag_index::tag_keys(&old.tags))
            .unwrap_or_default();
        let tags = crate::tag_index::tag_keys(&meta.tags);
        let id = self.graph.add_note(path, &meta, &mut self.arena);
        self.metadata.insert(id, meta);
        self.tag_index.remove_note(&previous_tags, id);
        self.tag_index.add_note(&tags, id);
        if links_changed || !existed {
            self.link_revision = self.link_revision.wrapping_add(1);
            self.journal.record(crate::journal::FamilyMask::TAGS, path);
            self.journal.record(crate::journal::FamilyMask::LINKS, path);
        }
        if structure_changed {
            self.structure_revision = self.structure_revision.wrapping_add(1);
            self.journal.record(crate::journal::FamilyMask::TREE, path);
        }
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
        self.journal.record(crate::journal::FamilyMask::ASSETS, "");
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
        self.asset_index.remove_note_references(path);
        let removed = self.arena.get_id(path).map(|id| {
            let tags = self
                .metadata
                .get(&id)
                .map(|meta| crate::tag_index::tag_keys(&meta.tags))
                .unwrap_or_default();
            (id, tags)
        });
        if let Some((id, _)) = &removed {
            self.metadata.remove(id);
            self.timestamps.remove(id);
        }
        self.graph.remove_note(path, &mut self.arena);
        if let Some((id, tags)) = removed {
            self.tag_index.remove_note(&tags, id);
        }
        self.structure_revision = self.structure_revision.wrapping_add(1);
        self.link_revision = self.link_revision.wrapping_add(1);
        self.journal.record(crate::journal::FamilyMask::TREE, path);
        self.journal.record(crate::journal::FamilyMask::TAGS, path);
        self.journal.record(crate::journal::FamilyMask::LINKS, path);
    }

    pub fn get_timestamps(&self, path: &str) -> Option<(Option<u64>, Option<u64>)> {
        self.arena
            .get_id(path)
            .and_then(|id| self.timestamps.get(&id).copied())
    }

    pub fn set_timestamps(&mut self, path: &str, mtime: Option<u64>, ctime: Option<u64>) {
        let id = self.arena.get_or_insert(path);
        let changed = self.timestamps.insert(id, (mtime, ctime)) != Some((mtime, ctime));
        if changed {
            self.structure_revision = self.structure_revision.wrapping_add(1);
            self.journal.record(crate::journal::FamilyMask::TREE, path);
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
        self.timestamps.insert(id, (Some(mtime), ctime));
    }

    pub fn set_ctime(&mut self, path: &str, ctime: u64) {
        let id = self.arena.get_or_insert(path);
        let mtime = self.timestamps.get(&id).and_then(|(m, _)| *m);
        self.timestamps.insert(id, (mtime, Some(ctime)));
    }
    /// Incoming-link count for an indexed note. The suggestion ranker uses this
    /// as its popularity signal; the graph stays private to the vault.
    pub fn note_backlinks(&self, id: NodeId) -> u32 {
        self.graph
            .get_back_links(id)
            .map_or(0, |links| links.len() as u32)
    }

    pub fn graph_revision(&self) -> VaultGraphRevision {
        VaultGraphRevision {
            note_revision: self.structure_revision,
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
        self.graph.prune_orphan_tags();
        self.link_revision = self.link_revision.wrapping_add(1);
        self.journal.record(crate::journal::FamilyMask::TAGS, "");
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
    fn journal_records_families_only_when_enabled() {
        let mut vault = Vault::new();
        vault.add_note("a.md", "#one [[b]]");
        assert!(vault.take_change_batch().is_none());

        vault.enable_journal();
        vault.add_note("a.md", "#two [[b]]");
        let batch = vault.take_change_batch().expect("journal records the edit");
        assert_eq!(batch.paths, vec!["a.md".to_string()]);
        let families: Vec<_> = batch.families.families().collect();
        assert!(families.contains(&crate::journal::DataFamily::Tags));
        assert!(families.contains(&crate::journal::DataFamily::Links));
        assert!(vault.take_change_batch().is_none());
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
}
