use crate::arena::{NodeId, StringArena};
use basalt_types::FileMetadata;
use serde::{Deserialize, Serialize};
use smallvec::SmallVec;
use std::collections::{HashMap, HashSet};

/// Prefix used to intern tag nodes in the `StringArena`, keeping them distinct
/// from note/file-path nodes (and from wikilink targets). `#` is not a valid
/// filename character, so collisions with real notes are impossible.
const TAG_PREFIX: &str = "#";

#[inline]
fn insert_sorted(vec: &mut SmallVec<[NodeId; 8]>, id: NodeId) {
    if let Err(pos) = vec.binary_search(&id) {
        vec.insert(pos, id);
    }
}

#[inline]
fn insert_sorted_vec(vec: &mut Vec<NodeId>, id: NodeId) {
    if let Err(pos) = vec.binary_search(&id) {
        vec.insert(pos, id);
    }
}

#[inline]
fn remove_sorted(vec: &mut SmallVec<[NodeId; 8]>, id: NodeId) {
    if let Ok(pos) = vec.binary_search(&id) {
        vec.remove(pos);
    }
}

#[inline]
fn remove_sorted_vec(vec: &mut Vec<NodeId>, id: NodeId) {
    if let Ok(pos) = vec.binary_search(&id) {
        vec.remove(pos);
    }
}

/// Drop `source` from `target`'s reverse list, removing the entry entirely when
/// it becomes empty. A from-scratch graph never keeps an empty reverse list, so
/// this keeps incremental deletions equal to a rebuild.
fn remove_back_link(back_links: &mut HashMap<NodeId, Vec<NodeId>>, target: NodeId, source: NodeId) {
    let Some(sources) = back_links.get_mut(&target) else {
        return;
    };
    remove_sorted_vec(sources, source);
    if sources.is_empty() {
        back_links.remove(&target);
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct NoteGraph {
    /// Note → sorted link/embed/tag targets.
    forward_links: HashMap<NodeId, SmallVec<[NodeId; 8]>>,
    /// Target → sorted sources.
    back_links: HashMap<NodeId, Vec<NodeId>>,
    /// Every tag node currently present in the graph (parent and leaf nodes of
    /// the tag tree). Used to type nodes and to anchor pruning.
    #[serde(default)]
    tag_nodes: HashSet<NodeId>,
    /// Bulk loaders set this so pruning runs once per batch instead of per
    /// note (ADR-107 step 3).
    #[serde(skip)]
    defer_tag_prune: bool,
}

impl NoteGraph {
    pub fn new() -> Self {
        Default::default()
    }

    pub fn add_note(
        &mut self,
        id: &str,
        metadata: &FileMetadata,
        arena: &mut StringArena,
    ) -> NodeId {
        let doc_id = arena.get_or_insert(id);

        // Remove old forward links for this document (incl. prior tag edges)
        // and clean each target's back_links to us.
        let had_old_links = if let Some(old_links) = self.forward_links.get(&doc_id) {
            for &link_id in old_links {
                remove_back_link(&mut self.back_links, link_id, doc_id);
            }
            true
        } else {
            false
        };

        let mut new_links: SmallVec<[NodeId; 8]> = SmallVec::new();
        for link in &metadata.links {
            let link_id = arena.get_or_insert(link);
            new_links.push(link_id);
            insert_sorted_vec(self.back_links.entry(link_id).or_default(), doc_id);
        }

        // Embeds (`![[image.png]]`) create directed note→asset edges in the
        // graph so the graph view can show which notes reference which assets.
        for embed in &metadata.embeds {
            let embed_id = arena.get_or_insert(embed);
            new_links.push(embed_id);
            insert_sorted_vec(self.back_links.entry(embed_id).or_default(), doc_id);
        }

        // Tag nodes form a parent→child chain; keep the scratch key reusable.
        let mut key = String::new();
        let mut chain: SmallVec<[NodeId; 8]> = SmallVec::new();
        for (tag_index, tag) in metadata.tags.iter().enumerate() {
            if metadata.tags[..tag_index].iter().any(|seen| seen == tag) {
                continue;
            }
            chain.clear();
            key.clear();
            key.push_str(TAG_PREFIX);
            for part in tag.split('/') {
                if key.len() == TAG_PREFIX.len() {
                    key.push_str(part);
                } else {
                    key.push('/');
                    key.push_str(part);
                }
                let tag_id = arena.get_or_insert(&key);
                self.tag_nodes.insert(tag_id);
                chain.push(tag_id);
            }
            if let Some(&leaf) = chain.last() {
                new_links.push(leaf);
                insert_sorted_vec(self.back_links.entry(leaf).or_default(), doc_id);
            }
            for w in chain.windows(2) {
                let (parent, child) = (w[0], w[1]);
                insert_sorted(self.forward_links.entry(parent).or_default(), child);
                insert_sorted_vec(self.back_links.entry(child).or_default(), parent);
            }
        }

        new_links.sort_unstable();
        new_links.dedup();
        self.forward_links.insert(doc_id, new_links);

        // Drop tag nodes that are no longer anchored to any note.
        // Only run if an existing note was updated; adding a fresh note can never orphan tags.
        if had_old_links && !self.defer_tag_prune {
            self.prune_orphan_tags();
        }
        doc_id
    }

    pub fn remove_note(&mut self, id: &str, arena: &mut StringArena) {
        if let Some(doc_id) = arena.get_id(id) {
            // Remove the note's own outgoing edges (links, embeds, tag leaves)
            // and unlink it from each target's reverse list.
            if let Some(links) = self.forward_links.remove(&doc_id) {
                for link_id in links {
                    remove_back_link(&mut self.back_links, link_id, doc_id);
                }
            }

            // Incoming edges are intentionally kept: sources' `forward_links`
            // still name this `NodeId` and this note's `back_links` entry stays.
            // The arena is append-only and never recycles ids, so re-adding the
            // same path (undo, git checkout, external move-back) restores the
            // node with its backlinks intact instead of waiting for every
            // source note to be re-read.
        }

        // A removed note may have been the last anchor for part of the tag tree.
        if !self.defer_tag_prune {
            self.prune_orphan_tags();
        }
    }

    /// Defer orphan-tag pruning until the surrounding batch ends.
    pub fn set_defer_tag_prune(&mut self, defer: bool) {
        self.defer_tag_prune = defer;
    }

    /// Remove tag nodes that are no longer anchored to any note.
    ///
    /// A tag node is anchored if a note exactly carries it, or any of its
    /// descendant tag nodes is anchored (so the tag tree stays intact as long
    /// as at least one note uses some tag under it).
    pub fn prune_orphan_tags(&mut self) {
        // Live = has a direct note reference (a back_link that is not a tag node).
        let mut live: HashSet<NodeId> = HashSet::new();
        let mut worklist: Vec<NodeId> = Vec::new();

        for &t in &self.tag_nodes {
            let has_direct_note_ref = self
                .back_links
                .get(&t)
                .is_some_and(|srcs| srcs.iter().any(|s| !self.tag_nodes.contains(s)));
            if has_direct_note_ref {
                live.insert(t);
                worklist.push(t);
            }
        }

        // Propagate liveness upward through parent tag nodes in O(K) worklist traversal.
        while let Some(child_id) = worklist.pop() {
            if let Some(parents) = self.back_links.get(&child_id) {
                for &parent_id in parents {
                    if self.tag_nodes.contains(&parent_id) && live.insert(parent_id) {
                        worklist.push(parent_id);
                    }
                }
            }
        }

        let dead: Vec<NodeId> = self
            .tag_nodes
            .iter()
            .copied()
            .filter(|t| !live.contains(t))
            .collect();
        for t in dead {
            self.tag_nodes.remove(&t);
            if let Some(targets) = self.forward_links.remove(&t) {
                for child in targets {
                    if let Some(bl) = self.back_links.get_mut(&child) {
                        remove_sorted_vec(bl, t);
                    }
                }
            }
            if let Some(sources) = self.back_links.remove(&t) {
                for src in sources {
                    if let Some(fl) = self.forward_links.get_mut(&src) {
                        remove_sorted(fl, t);
                    }
                }
            }
        }
    }

    pub fn get_forward_links(&self, id: NodeId) -> Option<&[NodeId]> {
        self.forward_links.get(&id).map(|v| v.as_slice())
    }

    pub fn get_back_links(&self, id: NodeId) -> Option<&[NodeId]> {
        self.back_links.get(&id).map(|v| v.as_slice())
    }

    pub fn has_forward_link(&self, src: NodeId, target: NodeId) -> bool {
        self.forward_links
            .get(&src)
            .is_some_and(|links| links.binary_search(&target).is_ok())
    }

    pub fn has_back_link(&self, target: NodeId, src: NodeId) -> bool {
        self.back_links
            .get(&target)
            .is_some_and(|links| links.binary_search(&src).is_ok())
    }
    /// Iterate every forward-link edge as `(source, targets)`. Zero-copy.
    pub fn iter_forward_links(&self) -> impl Iterator<Item = (NodeId, &[NodeId])> {
        self.forward_links
            .iter()
            .map(|(&id, links)| (id, links.as_slice()))
    }

    /// Iterate every back-link edge as `(target, sources)`. Zero-copy.
    pub fn iter_back_links(&self) -> impl Iterator<Item = (NodeId, &[NodeId])> {
        self.back_links
            .iter()
            .map(|(&id, links)| (id, links.as_slice()))
    }

    /// Whether `id` is a tag node (vs a note/asset node).
    pub fn is_tag_node(&self, id: NodeId) -> bool {
        self.tag_nodes.contains(&id)
    }

    /// Iterate every tag node id.
    pub fn iter_tag_nodes(&self) -> impl Iterator<Item = NodeId> + '_ {
        self.tag_nodes.iter().copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_graph_deletion_cleanup() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();

        let a_meta = FileMetadata {
            links: vec!["b.md".into()].into(),
            ..FileMetadata::new()
        };
        let b_meta = FileMetadata {
            links: vec!["a.md".into(), "c.md".into()].into(),
            ..FileMetadata::new()
        };
        let c_meta = FileMetadata::new();

        graph.add_note("a.md", &a_meta, &mut arena);
        graph.add_note("b.md", &b_meta, &mut arena);
        graph.add_note("c.md", &c_meta, &mut arena);

        let id_a = arena.get_id("a.md").unwrap();
        let id_b = arena.get_id("b.md").unwrap();
        let id_c = arena.get_id("c.md").unwrap();

        // Ensure links are present
        assert!(graph.get_forward_links(id_a).unwrap().contains(&id_b));
        assert!(graph.get_back_links(id_b).unwrap().contains(&id_a));

        // Remove document B
        graph.remove_note("b.md", &mut arena);

        // B's own outgoing edges are gone; the entry may vanish entirely once
        // its reverse list is empty.
        assert!(graph.get_forward_links(id_b).is_none());
        assert!(!graph.get_back_links(id_c).unwrap_or(&[]).contains(&id_b));

        // Incoming edges are kept so re-adding B restores it with backlinks;
        // the arena never recycles the id.
        assert!(graph.get_forward_links(id_a).unwrap().contains(&id_b));
        assert!(graph.get_back_links(id_b).unwrap().contains(&id_a));
    }

    /// Full graph state keyed by path: forward edges, back edges, tag nodes.
    /// Comparing paths (not arena ids) makes two independently built arenas
    /// comparable.
    fn graph_view(
        graph: &NoteGraph,
        arena: &StringArena,
    ) -> (
        std::collections::BTreeMap<String, std::collections::BTreeSet<String>>,
        std::collections::BTreeMap<String, std::collections::BTreeSet<String>>,
        std::collections::BTreeSet<String>,
    ) {
        let name = |id: NodeId| arena.get_string(id).expect("graph id is interned").clone();
        let forward = graph
            .forward_links
            .iter()
            .map(|(&src, targets)| (name(src), targets.iter().map(|&t| name(t)).collect()))
            .collect();
        let back = graph
            .back_links
            .iter()
            .map(|(&target, sources)| (name(target), sources.iter().map(|&s| name(s)).collect()))
            .collect();
        let tags = graph.tag_nodes.iter().map(|&id| name(id)).collect();
        (forward, back, tags)
    }

    fn note_meta(links: &[&str], tags: &[&str]) -> FileMetadata {
        let mut meta = FileMetadata::new();
        meta.links = links
            .iter()
            .map(|s| basalt_types::CompactString::from(*s))
            .collect::<Vec<_>>()
            .into();
        meta.tags = tags
            .iter()
            .map(|s| basalt_types::CompactString::from(*s))
            .collect::<Vec<_>>()
            .into();
        meta
    }

    /// The contract is `incremental ≡ rebuild from scratch` over the whole
    /// `forward_links` and `back_links` maps plus `tag_nodes`, not just a few
    /// per-node lists. Covers multi-step delete/re-add, duplicate links, a link
    /// to a never-existent note, tags carried only by a deleted note, and a
    /// source deleted after its target.
    #[test]
    fn incremental_history_matches_a_full_rebuild() {
        let a_initial = note_meta(&["b.md", "ghost.md"], &[]);
        let a_final = note_meta(&[], &[]);
        // Duplicate link and a tag only this note carries.
        let b_meta = note_meta(&["a.md", "a.md", "ghost.md"], &["topic/only-b"]);
        let c_meta = note_meta(&["b.md"], &[]);
        let d_meta = note_meta(&["b.md"], &[]);
        let t_meta = note_meta(&[], &["only-t"]);

        let mut incremental = NoteGraph::new();
        let mut inc_arena = StringArena::new();
        incremental.add_note("a.md", &a_initial, &mut inc_arena);
        incremental.add_note("b.md", &b_meta, &mut inc_arena);
        incremental.add_note("c.md", &c_meta, &mut inc_arena);
        incremental.add_note("d.md", &d_meta, &mut inc_arena);
        incremental.add_note("t.md", &t_meta, &mut inc_arena);

        // Delete -> re-add the target (the original bug), then repeat after a
        // source update that drops its links.
        incremental.remove_note("b.md", &mut inc_arena);
        incremental.add_note("b.md", &b_meta, &mut inc_arena);
        incremental.add_note("a.md", &a_final, &mut inc_arena);
        incremental.remove_note("b.md", &mut inc_arena);
        incremental.add_note("b.md", &b_meta, &mut inc_arena);
        // A source deleted after its target, and a tag only a deleted note had.
        incremental.remove_note("d.md", &mut inc_arena);
        incremental.remove_note("t.md", &mut inc_arena);

        // A from-scratch graph built from the final live metadata (a, b, c).
        let mut rebuilt = NoteGraph::new();
        let mut rebuilt_arena = StringArena::new();
        rebuilt.add_note("a.md", &a_final, &mut rebuilt_arena);
        rebuilt.add_note("b.md", &b_meta, &mut rebuilt_arena);
        rebuilt.add_note("c.md", &c_meta, &mut rebuilt_arena);

        assert_eq!(
            graph_view(&incremental, &inc_arena),
            graph_view(&rebuilt, &rebuilt_arena),
            "incremental history diverged from a full rebuild"
        );

        // Deleting every note must leave what a rebuild from no notes would:
        // no forward or back entries (not even empty leftovers) and no tags.
        for path in ["a.md", "b.md", "c.md"] {
            incremental.remove_note(path, &mut inc_arena);
        }
        let (forward, back, tags) = graph_view(&incremental, &inc_arena);
        assert!(forward.is_empty(), "forward leftovers: {forward:?}");
        assert!(back.is_empty(), "back leftovers: {back:?}");
        assert!(tags.is_empty(), "tag leftovers: {tags:?}");
    }

    #[test]
    fn test_tags_create_nodes_and_tree() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();

        // Duplicate "project/alpha" must be deduped; "standalone" is its own node.
        let meta = FileMetadata {
            tags: vec![
                "project/alpha".into(),
                "project/alpha".into(),
                "standalone".into(),
            ]
            .into(),
            ..FileMetadata::new()
        };
        graph.add_note("a.md", &meta, &mut arena);

        let id_a = arena.get_id("a.md").unwrap();
        let id_proj = arena.get_id("#project").unwrap();
        let id_proj_alpha = arena.get_id("#project/alpha").unwrap();
        let id_standalone = arena.get_id("#standalone").unwrap();

        // Note links to its exact (leaf) tags only, never to ancestors.
        let fwd = graph.get_forward_links(id_a).unwrap();
        assert!(
            fwd.contains(&id_proj_alpha),
            "note must link to exact leaf tag"
        );
        assert!(fwd.contains(&id_standalone), "note must link to exact tag");
        assert!(
            !fwd.contains(&id_proj),
            "note must NOT link to ancestor tag"
        );

        // Tag tree: parent -> child.
        assert!(
            graph
                .get_forward_links(id_proj)
                .unwrap()
                .contains(&id_proj_alpha),
            "parent tag must link to child tag"
        );
        // Leaf's back_links include the note AND the parent tag.
        let back = graph.get_back_links(id_proj_alpha).unwrap();
        assert!(back.contains(&id_a), "leaf tag must link back to note");
        assert!(
            back.contains(&id_proj),
            "leaf tag must link back to parent tag"
        );

        // All three tag nodes are tracked as tag nodes.
        assert!(graph.tag_nodes.contains(&id_proj));
        assert!(graph.tag_nodes.contains(&id_proj_alpha));
        assert!(graph.tag_nodes.contains(&id_standalone));
    }

    #[test]
    fn test_tag_tree_pruned_when_unused() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();
        let meta = FileMetadata {
            tags: vec!["x/y".into()].into(),
            ..FileMetadata::new()
        };
        graph.add_note("a.md", &meta, &mut arena);
        assert_eq!(graph.tag_nodes.len(), 2, "both #x and #x/y present");

        // Removing the only note using the x/ subtree must drop the whole tree.
        graph.remove_note("a.md", &mut arena);
        assert!(
            graph.tag_nodes.is_empty(),
            "tag tree must be pruned when no note uses it"
        );
    }

    #[test]
    fn test_shared_tag_connects_notes() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();
        let ma = FileMetadata {
            tags: vec!["topic".into()].into(),
            ..FileMetadata::new()
        };
        let mb = FileMetadata {
            tags: vec!["topic".into()].into(),
            ..FileMetadata::new()
        };
        graph.add_note("a.md", &ma, &mut arena);
        graph.add_note("b.md", &mb, &mut arena);

        let id_topic = arena.get_id("#topic").unwrap();
        let id_a = arena.get_id("a.md").unwrap();
        let id_b = arena.get_id("b.md").unwrap();

        // Both notes connect to the shared tag node -> transitively connected.
        assert!(graph.get_forward_links(id_a).unwrap().contains(&id_topic));
        assert!(graph.get_forward_links(id_b).unwrap().contains(&id_topic));
        let back = graph.get_back_links(id_topic).unwrap();
        assert!(back.contains(&id_a) && back.contains(&id_b));
    }

    #[test]
    fn deferred_tag_prune_runs_once_when_the_batch_ends() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();
        let tagged = FileMetadata {
            tags: vec!["topic".into()].into(),
            ..FileMetadata::new()
        };
        graph.add_note("a.md", &tagged, &mut arena);
        let tag_count = graph.iter_tag_nodes().count();
        assert_eq!(tag_count, 1);

        graph.set_defer_tag_prune(true);
        graph.add_note("a.md", &FileMetadata::new(), &mut arena);
        assert_eq!(graph.iter_tag_nodes().count(), tag_count);

        graph.set_defer_tag_prune(false);
        graph.prune_orphan_tags();
        assert_eq!(graph.iter_tag_nodes().count(), 0);
    }
}
