use crate::asset_index::AssetIndex;
use crate::leaf::classify_leaf;
use basalt_graph::NodeId;
use basalt_graph::NoteGraph;
use basalt_graph::StringArena;
use basalt_parser::extract_metadata;
use basalt_types::{FileMetadata, LeafKind};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Vault {
    /// Note internment + link/tag graph. `pub(crate)`: consumers must go
    /// through the note-query accessors (`notes`, `note_path`, `metadata`,
    /// `get_forward_links`) so the graph representation can evolve without
    /// breaking basalt-tables or the command layer.
    pub(crate) arena: StringArena,
    pub(crate) graph: NoteGraph,
    /// Asset index — already a self-contained module with its own surface
    /// (`AssetIndex::{upsert, remove, get, all, audit}`), so the field stays
    /// public; no internals leak through it.
    pub asset_index: AssetIndex,
}

impl Vault {
    pub fn new() -> Self {
        Self {
            arena: StringArena::new(),
            graph: NoteGraph::new(),
            asset_index: AssetIndex::new(),
        }
    }

    pub fn add_note_metadata(&mut self, path: &str, meta: FileMetadata) {
        self.asset_index.register_embeds(path, &meta.embeds);
        self.asset_index.register_links(path, &meta.links);
        self.graph.add_note(path, meta, &mut self.arena);
    }
    pub fn add_note(&mut self, path: &str, content: &str) {
        let mut meta = extract_metadata(content);
        let kind = classify_leaf(Path::new(path), Some(content));
        if matches!(&kind, LeafKind::Custom(s) if s == "calendar") {
            meta.links.clear();
            meta.embeds.clear();
            meta.tags.clear();
        }
        meta.leaf_kind = Some(kind);
        self.add_note_metadata(path, meta);
    }

    pub fn remove_note(&mut self, path: &str) {
        self.asset_index.remove_note_references(path);
        self.graph.remove_note(path, &mut self.arena);
    }

    /// (id, path, metadata) for every indexed note — zero-copy borrowed
    /// iterator. The single place the arena + graph cache are walked
    /// together; every `metadata_cache` key is interned by `add_note`, so
    /// the path lookup cannot miss.
    pub fn notes(&self) -> impl Iterator<Item = (NodeId, &str, &FileMetadata)> {
        self.graph.iter_notes().map(|(id, meta)| {
            let path = self
                .arena
                .get_string(id)
                .map(String::as_str)
                .expect("every cached note path is interned");
            (id, path, meta)
        })
    }

    /// Path for an interned note id, if any.
    pub fn note_path(&self, id: NodeId) -> Option<&str> {
        self.arena.get_string(id).map(String::as_str)
    }

    /// Drop tag nodes no note references anymore (indexing bookkeeping).
    pub fn prune_orphan_tags(&mut self) {
        self.graph.prune_orphan_tags();
    }

    /// All cached document paths — the real files parsed into the graph.
    /// Tag nodes and dangling wikilink targets are interned in the arena but
    /// never land here, so this is the authoritative "which notes exist" list.
    pub fn note_paths(&self) -> Vec<String> {
        self.graph
            .iter_notes()
            .filter_map(|(id, _)| self.arena.get_string(id).cloned())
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
        self.graph.note_count()
    }

    pub fn all_tags(&self) -> Vec<String> {
        let mut tags: Vec<String> = self
            .graph
            .iter_notes()
            .flat_map(|(_, meta)| meta.tags.iter().cloned())
            .collect();
        tags.sort();
        tags.dedup();
        tags
    }
    /// Every tag with the number of notes carrying it, sorted by count
    /// descending then name — feeds the Tags pane.
    pub fn tag_counts(&self) -> Vec<(String, u64)> {
        let mut counts: std::collections::HashMap<&str, u64> = std::collections::HashMap::new();
        for (_, meta) in self.graph.iter_notes() {
            for tag in &meta.tags {
                *counts.entry(tag.as_str()).or_insert(0) += 1;
            }
        }
        let mut out: Vec<(String, u64)> = counts
            .into_iter()
            .map(|(tag, count)| (tag.to_string(), count))
            .collect();
        out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        out
    }

    pub fn metadata(&self, path: &str) -> Option<&FileMetadata> {
        let id = self.arena.get_id(path)?;
        self.graph.get_metadata(id)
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
}
