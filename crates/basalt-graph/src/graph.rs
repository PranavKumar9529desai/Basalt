use crate::arena::{NodeId, StringArena};
use basalt_types::FileMetadata;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{Deserialize, Serialize};

/// Prefix used to intern tag nodes in the `StringArena`, keeping them distinct
/// from note/file-path nodes (and from wikilink targets). `#` is not a valid
/// filename character, so collisions with real notes are impossible.
const TAG_PREFIX: &str = "#";

#[inline]
fn insert_sorted_vec(vec: &mut Vec<NodeId>, id: NodeId) {
    if let Err(pos) = vec.binary_search(&id) {
        vec.insert(pos, id);
    }
}

#[inline]
fn remove_sorted_vec(vec: &mut Vec<NodeId>, id: NodeId) {
    if let Ok(pos) = vec.binary_search(&id) {
        vec.remove(pos);
    }
}

#[inline]
fn insert_into_row(row: &mut Vec<NodeId>, id: NodeId, batch: bool) {
    if batch {
        row.push(id);
    } else {
        insert_sorted_vec(row, id);
    }
}

#[inline]
fn remove_from_row(row: &mut Vec<NodeId>, id: NodeId, batch: bool) {
    if batch {
        row.retain(|&existing| existing != id);
    } else {
        remove_sorted_vec(row, id);
    }
}

fn base_row<'a>(offsets: &[u32], targets: &'a [NodeId], id: NodeId) -> &'a [NodeId] {
    let idx = id.index();
    let Some(start) = offsets.get(idx) else {
        return &[];
    };
    let Some(end) = offsets.get(idx + 1) else {
        return &[];
    };
    let (start, end) = (*start as usize, *end as usize);
    if start >= end || end > targets.len() {
        return &[];
    }
    &targets[start..end]
}

fn row_lookup<'a>(
    delta: &'a FxHashMap<NodeId, Option<Vec<NodeId>>>,
    offsets: &[u32],
    targets: &'a [NodeId],
    id: NodeId,
) -> Option<&'a [NodeId]> {
    if let Some(row) = delta.get(&id) {
        return row.as_deref();
    }
    let row = base_row(offsets, targets, id);
    (!row.is_empty()).then_some(row)
}

fn compact_side(
    offsets: &[u32],
    targets: &[NodeId],
    delta: &FxHashMap<NodeId, Option<Vec<NodeId>>>,
) -> (Vec<u32>, Vec<NodeId>) {
    let base_nodes = offsets.len().saturating_sub(1);
    let delta_nodes = delta.keys().map(|id| id.index() + 1).max().unwrap_or(0);
    let node_count = base_nodes.max(delta_nodes);
    let mut new_offsets = vec![0u32; node_count + 1];
    for id in 0..node_count {
        let node = NodeId::new(id as u32);
        let len = match delta.get(&node) {
            Some(Some(row)) => row.len(),
            Some(None) => 0,
            None => base_row(offsets, targets, node).len(),
        };
        new_offsets[id + 1] = len as u32;
    }
    for i in 0..node_count {
        new_offsets[i + 1] = new_offsets[i + 1].saturating_add(new_offsets[i]);
    }
    let mut new_targets = Vec::with_capacity(new_offsets[node_count] as usize);
    for id in 0..node_count {
        let node = NodeId::new(id as u32);
        match delta.get(&node) {
            Some(Some(row)) => new_targets.extend_from_slice(row),
            Some(None) => {}
            None => new_targets.extend_from_slice(base_row(offsets, targets, node)),
        }
    }
    (new_offsets, new_targets)
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct NoteGraph {
    /// Forward-link CSR: sorted targets per node id (`offsets` len = node_count+1).
    fwd_offsets: Vec<u32>,
    fwd_targets: Vec<NodeId>,
    /// Back-link CSR: sorted sources per target node id.
    bwd_offsets: Vec<u32>,
    bwd_targets: Vec<NodeId>,
    /// Live-edit delta overlay over the immutable CSR base (full row
    /// replacement); compacted into the CSR once slack exceeds a threshold.
    #[serde(skip)]
    fwd_delta: FxHashMap<NodeId, Option<Vec<NodeId>>>,
    #[serde(skip)]
    bwd_delta: FxHashMap<NodeId, Option<Vec<NodeId>>>,
    /// Every tag node currently present in the graph (parent and leaf nodes of
    /// the tag tree). Used to type nodes and to anchor pruning.
    #[serde(default)]
    tag_nodes: FxHashSet<NodeId>,
    /// Bulk loaders set this so pruning runs once per batch instead of per
    /// note (ADR-107 step 3).
    #[serde(skip)]
    defer_tag_prune: bool,
    /// Dense row buffers used only when a bulk load starts from an empty
    /// graph (`defer_tag_prune && empty`). Avoids per-edge hash lookups; folded
    /// into CSR in `end_note_batch`.
    #[serde(skip)]
    bulk_fwd: Vec<Option<Vec<NodeId>>>,
    #[serde(skip)]
    bulk_dense: bool,
    #[serde(skip)]
    bulk_tag_cache: FxHashMap<String, Vec<NodeId>>,
    #[serde(skip)]
    bulk_key: String,
}

impl Serialize for NoteGraph {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        #[derive(Serialize)]
        struct SerializedGraph<'a> {
            fwd_offsets: &'a [u32],
            fwd_targets: &'a [NodeId],
            bwd_offsets: &'a [u32],
            bwd_targets: &'a [NodeId],
            tag_nodes: &'a FxHashSet<NodeId>,
        }

        if self.fwd_delta.is_empty() && self.bwd_delta.is_empty() && !self.bulk_dense {
            return SerializedGraph {
                fwd_offsets: &self.fwd_offsets,
                fwd_targets: &self.fwd_targets,
                bwd_offsets: &self.bwd_offsets,
                bwd_targets: &self.bwd_targets,
                tag_nodes: &self.tag_nodes,
            }
            .serialize(serializer);
        }
        // Merge uncompacted live-edit deltas into the CSR view so serializing
        // before `compact()` never drops pending edits.
        let mut merged = self.clone();
        if merged.bulk_dense {
            merged.finish_bulk_dense();
        }
        merged.compact();
        SerializedGraph {
            fwd_offsets: &merged.fwd_offsets,
            fwd_targets: &merged.fwd_targets,
            bwd_offsets: &merged.bwd_offsets,
            bwd_targets: &merged.bwd_targets,
            tag_nodes: &merged.tag_nodes,
        }
        .serialize(serializer)
    }
}

impl NoteGraph {
    pub fn new() -> Self {
        Default::default()
    }

    fn ensure_fwd_row(&mut self, id: NodeId) {
        use std::collections::hash_map::Entry;
        match self.fwd_delta.entry(id) {
            Entry::Occupied(mut entry) => {
                if entry.get().is_none() {
                    entry.insert(Some(Vec::new()));
                }
            }
            Entry::Vacant(entry) => {
                let row = base_row(&self.fwd_offsets, &self.fwd_targets, id).to_vec();
                entry.insert(Some(row));
            }
        }
    }

    fn ensure_bwd_row(&mut self, id: NodeId) {
        use std::collections::hash_map::Entry;
        match self.bwd_delta.entry(id) {
            Entry::Occupied(mut entry) => {
                if entry.get().is_none() {
                    entry.insert(Some(Vec::new()));
                }
            }
            Entry::Vacant(entry) => {
                let row = base_row(&self.bwd_offsets, &self.bwd_targets, id).to_vec();
                entry.insert(Some(row));
            }
        }
    }

    fn insert_forward_edge(&mut self, src: NodeId, target: NodeId) {
        self.ensure_fwd_row(src);
        let batch = self.defer_tag_prune;
        if let Some(Some(row)) = self.fwd_delta.get_mut(&src) {
            insert_into_row(row, target, batch);
        }
    }

    fn insert_backlink(&mut self, target: NodeId, source: NodeId) {
        self.ensure_bwd_row(target);
        let batch = self.defer_tag_prune;
        if let Some(Some(row)) = self.bwd_delta.get_mut(&target) {
            insert_into_row(row, source, batch);
        }
    }

    fn remove_forward_edge(&mut self, src: NodeId, target: NodeId) {
        if row_lookup(&self.fwd_delta, &self.fwd_offsets, &self.fwd_targets, src).is_none() {
            return;
        }
        self.ensure_fwd_row(src);
        let batch = self.defer_tag_prune;
        if let Some(Some(row)) = self.fwd_delta.get_mut(&src) {
            remove_from_row(row, target, batch);
        }
    }

    fn remove_backlink(&mut self, target: NodeId, source: NodeId) {
        if row_lookup(&self.bwd_delta, &self.bwd_offsets, &self.bwd_targets, target).is_none() {
            return;
        }
        self.ensure_bwd_row(target);
        let batch = self.defer_tag_prune;
        let mut empty = false;
        if let Some(Some(row)) = self.bwd_delta.get_mut(&target) {
            remove_from_row(row, source, batch);
            empty = row.is_empty();
        }
        if empty {
            // A from-scratch graph removes an emptied reverse list entirely.
            self.bwd_delta.insert(target, None);
        }
    }

    fn set_forward_removed(&mut self, id: NodeId) {
        self.fwd_delta.insert(id, None);
    }

    fn set_backward_removed(&mut self, id: NodeId) {
        self.bwd_delta.insert(id, None);
    }

    fn maybe_compact(&mut self) {
        if self.defer_tag_prune {
            return;
        }
        let delta_rows = self.fwd_delta.len() + self.bwd_delta.len();
        let base_nodes = self
            .fwd_offsets
            .len()
            .max(self.bwd_offsets.len())
            .saturating_sub(1);
        let threshold = (base_nodes / 4).max(32);
        if delta_rows > threshold {
            self.compact();
        }
    }

    fn compact(&mut self) {
        if self.fwd_delta.is_empty() && self.bwd_delta.is_empty() {
            return;
        }
        let (fwd_offsets, fwd_targets) =
            compact_side(&self.fwd_offsets, &self.fwd_targets, &self.fwd_delta);
        let (bwd_offsets, bwd_targets) =
            compact_side(&self.bwd_offsets, &self.bwd_targets, &self.bwd_delta);
        self.fwd_offsets = fwd_offsets;
        self.fwd_targets = fwd_targets;
        self.bwd_offsets = bwd_offsets;
        self.bwd_targets = bwd_targets;
        self.fwd_delta.clear();
        self.bwd_delta.clear();
    }

    fn finalize_rows(&mut self) {
        for row in self.fwd_delta.values_mut().flatten() {
            row.sort_unstable();
            row.dedup();
        }
        for row in self.bwd_delta.values_mut().flatten() {
            row.sort_unstable();
            row.dedup();
        }
    }

    /// Finish a bulk note batch: order/dedupe rows once, fold the delta into
    /// the CSR arrays, and release unused capacity.
    pub fn end_note_batch(&mut self) {
        self.defer_tag_prune = false;
        if self.bulk_dense {
            self.finish_bulk_dense();
        } else {
            self.finalize_rows();
            self.compact();
        }
        self.fwd_offsets.shrink_to_fit();
        self.fwd_targets.shrink_to_fit();
        self.bwd_offsets.shrink_to_fit();
        self.bwd_targets.shrink_to_fit();
        self.fwd_delta.shrink_to_fit();
        self.bwd_delta.shrink_to_fit();
        self.tag_nodes.shrink_to_fit();
        self.bulk_fwd.clear();
        self.bulk_fwd.shrink_to_fit();
        self.bulk_tag_cache.clear();
        self.bulk_tag_cache.shrink_to_fit();
        self.bulk_key.clear();
    }

    fn is_empty_graph(&self) -> bool {
        self.fwd_offsets.is_empty()
            && self.fwd_targets.is_empty()
            && self.bwd_offsets.is_empty()
            && self.bwd_targets.is_empty()
            && self.fwd_delta.is_empty()
            && self.bwd_delta.is_empty()
            && self.tag_nodes.is_empty()
    }

    fn finish_bulk_dense(&mut self) {
        self.bulk_dense = false;
        let mut node_count = self.bulk_fwd.len();
        for row in self.bulk_fwd.iter_mut().flatten() {
            row.sort_unstable();
            row.dedup();
            if let Some(&last) = row.last() {
                node_count = node_count.max(last.index() + 1);
            }
        }
        let mut fwd_offsets = vec![0u32; node_count + 1];
        let mut total_fwd = 0usize;
        for (id, row) in self.bulk_fwd.iter().enumerate() {
            let len = row.as_ref().map_or(0, Vec::len);
            fwd_offsets[id + 1] = len as u32;
            total_fwd += len;
        }
        for id in 0..node_count {
            fwd_offsets[id + 1] = fwd_offsets[id + 1].saturating_add(fwd_offsets[id]);
        }
        let mut fwd_targets = Vec::with_capacity(total_fwd);
        for row in self.bulk_fwd.drain(..).flatten() {
            fwd_targets.extend_from_slice(&row);
        }
        // Transpose the deduped forward CSR into the reverse CSR. Scanning
        // sources in ascending order yields each target row already sorted
        // and deduplicated, with one pass of counting + one scatter pass.
        let mut bwd_offsets = vec![0u32; node_count + 1];
        for &target in &fwd_targets {
            bwd_offsets[target.index() + 1] += 1;
        }
        for id in 0..node_count {
            bwd_offsets[id + 1] = bwd_offsets[id + 1].saturating_add(bwd_offsets[id]);
        }
        let mut cursor = bwd_offsets[..node_count].to_vec();
        let mut bwd_targets = vec![NodeId::new(0); fwd_targets.len()];
        for src in 0..node_count {
            let start = fwd_offsets[src] as usize;
            let end = fwd_offsets[src + 1] as usize;
            let source = NodeId::new(src as u32);
            for &target in &fwd_targets[start..end] {
                let slot = &mut cursor[target.index()];
                bwd_targets[*slot as usize] = source;
                *slot += 1;
            }
        }
        self.fwd_offsets = fwd_offsets;
        self.fwd_targets = fwd_targets;
        self.bwd_offsets = bwd_offsets;
        self.bwd_targets = bwd_targets;
        self.fwd_delta.clear();
        self.bwd_delta.clear();
    }

    fn bulk_push_fwd(&mut self, src: NodeId, target: NodeId) {
        let idx = src.index();
        if self.bulk_fwd.len() <= idx {
            self.bulk_fwd.resize_with(idx + 1, || None);
        }
        self.bulk_fwd[idx]
            .get_or_insert_with(Vec::new)
            .push(target);
    }

    fn add_note_bulk_pre_interned<'a, IT, IL, IE>(
        &mut self,
        doc_id: NodeId,
        tags: IT,
        link_ids: IL,
        embed_ids: IE,
        arena: &mut StringArena,
    ) -> NodeId
    where
        IT: IntoIterator<Item = &'a str>,
        IL: IntoIterator<Item = NodeId>,
        IE: IntoIterator<Item = NodeId>,
    {
        let mut link_ids = link_ids.into_iter();
        let mut embed_ids = embed_ids.into_iter();
        let mut tags = tags.into_iter();
        let mut new_links: Vec<NodeId> = Vec::with_capacity(
            link_ids.size_hint().0 + embed_ids.size_hint().0 + tags.size_hint().0 + 4,
        );
        for link_id in link_ids.by_ref() {
            new_links.push(link_id);
        }
        for embed_id in embed_ids.by_ref() {
            new_links.push(embed_id);
        }
        for tag in tags.by_ref() {
            if let Some(leaf) = self.bulk_tag_cache.get(tag).and_then(|c| c.last().copied()) {
                new_links.push(leaf);
                continue;
            }
            let mut chain: Vec<NodeId> = Vec::with_capacity(4);
            self.bulk_key.clear();
            self.bulk_key.push_str(TAG_PREFIX);
            for part in tag.split('/') {
                if self.bulk_key.len() == TAG_PREFIX.len() {
                    self.bulk_key.push_str(part);
                } else {
                    self.bulk_key.push('/');
                    self.bulk_key.push_str(part);
                }
                let tag_id = arena.get_or_insert(&self.bulk_key);
                self.tag_nodes.insert(tag_id);
                chain.push(tag_id);
            }
            if let Some(&leaf) = chain.last() {
                new_links.push(leaf);
            }
            for w in chain.windows(2) {
                let (parent, child) = (w[0], w[1]);
                self.bulk_push_fwd(parent, child);
            }
            self.bulk_tag_cache.insert(tag.to_owned(), chain);
        }
        if self.bulk_fwd.len() <= doc_id.index() {
            self.bulk_fwd.resize_with(doc_id.index() + 1, || None);
        }
        self.bulk_fwd[doc_id.index()] = Some(new_links);
        doc_id
    }

    pub fn add_note(
        &mut self,
        id: &str,
        metadata: &FileMetadata,
        arena: &mut StringArena,
    ) -> NodeId {
        self.add_note_slices(
            id,
            metadata.tags.iter().map(|s| s.as_str()),
            metadata.links.iter().map(|s| s.as_str()),
            metadata.embeds.iter().map(|s| s.as_str()),
            arena,
        )
    }

    /// Like [`Self::add_note`] but takes already-resolved target iterators, so
    /// warm hydration can feed interned symbols straight into the graph without
    /// materializing an intermediate `FileMetadata`.
    pub fn add_note_slices<'a, IT, IL, IE>(
        &mut self,
        id: &str,
        tags: IT,
        links: IL,
        embeds: IE,
        arena: &mut StringArena,
    ) -> NodeId
    where
        IT: IntoIterator<Item = &'a str>,
        IL: IntoIterator<Item = &'a str>,
        IE: IntoIterator<Item = &'a str>,
    {
        let doc_id = arena.get_or_insert(id);
        if self.bulk_dense {
            let links_it = links.into_iter();
            let embeds_it = embeds.into_iter();
            let mut links_embeds: Vec<NodeId> =
                Vec::with_capacity(links_it.size_hint().0 + embeds_it.size_hint().0);
            for link in links_it {
                links_embeds.push(arena.get_or_insert(link));
            }
            for embed in embeds_it {
                links_embeds.push(arena.get_or_insert(embed));
            }
            return self.add_note_bulk_pre_interned(
                doc_id,
                tags,
                links_embeds,
                std::iter::empty::<NodeId>(),
                arena,
            );
        }

        // Remove old forward links for this document (incl. prior tag edges)
        // and clean each target's back_links to us.
        let old_links = row_lookup(
            &self.fwd_delta,
            &self.fwd_offsets,
            &self.fwd_targets,
            doc_id,
        )
        .map(<[NodeId]>::to_vec);
        let had_old_links = old_links.is_some();
        if let Some(old_links) = old_links {
            for link_id in old_links {
                self.remove_backlink(link_id, doc_id);
            }
        }

        let mut links = links.into_iter();
        let mut embeds = embeds.into_iter();
        let mut new_links: Vec<NodeId> = Vec::with_capacity(
            links.size_hint().0 + embeds.size_hint().0 + 4,
        );
        for link in links.by_ref() {
            let link_id = arena.get_or_insert(link);
            new_links.push(link_id);
            self.insert_backlink(link_id, doc_id);
        }

        // Embeds (`![[image.png]]`) create directed note→asset edges in the
        // graph so the graph view can show which notes reference which assets.
        for embed in embeds.by_ref() {
            let embed_id = arena.get_or_insert(embed);
            new_links.push(embed_id);
            self.insert_backlink(embed_id, doc_id);
        }

        // Tag nodes form a parent→child chain; keep the scratch key reusable.
        let tag_list: Vec<&str> = tags.into_iter().collect();
        let mut key = String::new();
        let mut chain: Vec<NodeId> = Vec::with_capacity(4);
        for (tag_index, tag) in tag_list.iter().enumerate() {
            if tag_list[..tag_index].contains(tag) {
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
                self.insert_backlink(leaf, doc_id);
            }
            for w in chain.windows(2) {
                let (parent, child) = (w[0], w[1]);
                self.insert_forward_edge(parent, child);
                self.insert_backlink(child, parent);
            }
        }

        if !self.defer_tag_prune {
            new_links.sort_unstable();
            new_links.dedup();
        }
        self.fwd_delta.insert(doc_id, Some(new_links));

        // Drop tag nodes that are no longer anchored to any note.
        // Only run if an existing note was updated; adding a fresh note can never orphan tags.
        if had_old_links && !self.defer_tag_prune {
            self.prune_orphan_tags();
        }
        self.maybe_compact();
        doc_id
    }

    /// Add/update a note whose link and embed targets are already interned
    /// in `arena` (`NodeId`s), avoiding a string hash lookup per edge during
    /// warm hydration. Tags still intern their `#`-prefixed hierarchy.
    pub fn add_note_pre_interned<'a, IT, IL, IE>(
        &mut self,
        doc_id: NodeId,
        tags: IT,
        link_ids: IL,
        embed_ids: IE,
        arena: &mut StringArena,
    ) -> NodeId
    where
        IT: IntoIterator<Item = &'a str>,
        IL: IntoIterator<Item = NodeId>,
        IE: IntoIterator<Item = NodeId>,
    {
        if self.bulk_dense {
            return self.add_note_bulk_pre_interned(doc_id, tags, link_ids, embed_ids, arena);
        }
        let old_links = row_lookup(
            &self.fwd_delta,
            &self.fwd_offsets,
            &self.fwd_targets,
            doc_id,
        )
        .map(<[NodeId]>::to_vec);
        let had_old_links = old_links.is_some();
        if let Some(old_links) = old_links {
            for link_id in old_links {
                self.remove_backlink(link_id, doc_id);
            }
        }

        let mut link_ids = link_ids.into_iter();
        let mut embed_ids = embed_ids.into_iter();
        let mut new_links: Vec<NodeId> =
            Vec::with_capacity(link_ids.size_hint().0 + embed_ids.size_hint().0 + 4);
        for link_id in link_ids.by_ref() {
            new_links.push(link_id);
            self.insert_backlink(link_id, doc_id);
        }
        for embed_id in embed_ids.by_ref() {
            new_links.push(embed_id);
            self.insert_backlink(embed_id, doc_id);
        }

        let tag_list: Vec<&str> = tags.into_iter().collect();
        let mut key = String::new();
        let mut chain: Vec<NodeId> = Vec::with_capacity(4);
        for (tag_index, tag) in tag_list.iter().enumerate() {
            if tag_list[..tag_index].contains(tag) {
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
                self.insert_backlink(leaf, doc_id);
            }
            for w in chain.windows(2) {
                let (parent, child) = (w[0], w[1]);
                self.insert_forward_edge(parent, child);
                self.insert_backlink(child, parent);
            }
        }

        if !self.defer_tag_prune {
            new_links.sort_unstable();
            new_links.dedup();
        }
        self.fwd_delta.insert(doc_id, Some(new_links));
        if had_old_links && !self.defer_tag_prune {
            self.prune_orphan_tags();
        }
        self.maybe_compact();
        doc_id
    }

    pub fn remove_note(&mut self, id: &str, arena: &mut StringArena) {
        if let Some(doc_id) = arena.get_id(id) {
            // Remove the note's own outgoing edges (links, embeds, tag leaves)
            // and unlink it from each target's reverse list.
            if let Some(links) = row_lookup(
                &self.fwd_delta,
                &self.fwd_offsets,
                &self.fwd_targets,
                doc_id,
            )
            .map(<[NodeId]>::to_vec)
            {
                for link_id in links {
                    self.remove_backlink(link_id, doc_id);
                }
                self.set_forward_removed(doc_id);
            }

            // Incoming edges are intentionally kept: sources' forward_links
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
        self.maybe_compact();
    }

    /// Defer orphan-tag pruning until the surrounding batch ends.
    /// Pre-reserve dense bulk row storage for warm hydration.
    pub fn reserve_bulk_nodes(&mut self, nodes: usize) {
        self.bulk_fwd.reserve(nodes.saturating_sub(self.bulk_fwd.len()));
        self.bulk_tag_cache.reserve(256);
    }

    pub fn set_defer_tag_prune(&mut self, defer: bool) {
        if !defer && self.defer_tag_prune {
            self.end_note_batch();
        } else {
            if defer && !self.defer_tag_prune && self.is_empty_graph() {
                self.bulk_dense = true;
                self.bulk_fwd.clear();
                self.bulk_tag_cache.clear();
            }
            self.defer_tag_prune = defer;
        }
    }

    /// Remove tag nodes that are no longer anchored to any note.
    ///
    /// A tag node is anchored if a note exactly carries it, or any of its
    /// descendant tag nodes is anchored (so the tag tree stays intact as long
    /// as at least one note uses some tag under it).
    pub fn prune_orphan_tags(&mut self) {
        // Live = has a direct note reference (a back_link that is not a tag node).
        let tags: Vec<NodeId> = self.tag_nodes.iter().copied().collect();
        let mut live: FxHashSet<NodeId> = FxHashSet::default();
        let mut worklist: Vec<NodeId> = Vec::new();

        for &t in &tags {
            let has_direct_note_ref =
                row_lookup(&self.bwd_delta, &self.bwd_offsets, &self.bwd_targets, t)
                    .is_some_and(|srcs| srcs.iter().any(|s| !self.tag_nodes.contains(s)));
            if has_direct_note_ref {
                live.insert(t);
                worklist.push(t);
            }
        }

        // Propagate liveness upward through parent tag nodes in O(K) worklist traversal.
        while let Some(child_id) = worklist.pop() {
            let parents: Vec<NodeId> =
                row_lookup(&self.bwd_delta, &self.bwd_offsets, &self.bwd_targets, child_id)
                    .map(<[NodeId]>::to_vec)
                    .unwrap_or_default();
            for parent_id in parents {
                if self.tag_nodes.contains(&parent_id) && live.insert(parent_id) {
                    worklist.push(parent_id);
                }
            }
        }

        let dead: Vec<NodeId> = tags
            .iter()
            .copied()
            .filter(|t| !live.contains(t))
            .collect();
        if dead.is_empty() {
            return;
        }
        for t in dead {
            self.tag_nodes.remove(&t);
            let targets: Vec<NodeId> =
                row_lookup(&self.fwd_delta, &self.fwd_offsets, &self.fwd_targets, t)
                    .map(<[NodeId]>::to_vec)
                    .unwrap_or_default();
            self.set_forward_removed(t);
            for child in targets {
                self.remove_backlink(child, t);
            }
            let sources: Vec<NodeId> =
                row_lookup(&self.bwd_delta, &self.bwd_offsets, &self.bwd_targets, t)
                    .map(<[NodeId]>::to_vec)
                    .unwrap_or_default();
            self.set_backward_removed(t);
            for src in sources {
                self.remove_forward_edge(src, t);
            }
        }
        self.maybe_compact();
    }

    pub fn get_forward_links(&self, id: NodeId) -> Option<&[NodeId]> {
        row_lookup(&self.fwd_delta, &self.fwd_offsets, &self.fwd_targets, id)
    }

    pub fn get_back_links(&self, id: NodeId) -> Option<&[NodeId]> {
        row_lookup(&self.bwd_delta, &self.bwd_offsets, &self.bwd_targets, id)
    }

    pub fn has_forward_link(&self, src: NodeId, target: NodeId) -> bool {
        self.get_forward_links(src).is_some_and(|links| links.contains(&target))
    }

    pub fn has_back_link(&self, target: NodeId, src: NodeId) -> bool {
        if self.defer_tag_prune {
            return self.get_back_links(target).is_some_and(|links| links.contains(&src));
        }
        self.get_back_links(target)
            .is_some_and(|links| links.binary_search(&src).is_ok())
    }

    fn iter_side<'a>(
        offsets: &'a [u32],
        targets: &'a [NodeId],
        delta: &'a FxHashMap<NodeId, Option<Vec<NodeId>>>,
    ) -> impl Iterator<Item = (NodeId, &'a [NodeId])> + 'a {
        let node_count = offsets.len().saturating_sub(1);
        let base = (0..node_count).filter_map(move |i| {
            let id = NodeId::try_new(i as u32)?;
            if delta.contains_key(&id) {
                return None;
            }
            let row = base_row(offsets, targets, id);
            (!row.is_empty()).then_some((id, row))
        });
        let live = delta
            .iter()
            .filter_map(|(&id, row)| Some(row.as_ref()).flatten().map(|row| (id, row.as_slice())));
        base.chain(live)
    }

    /// Iterate every forward-link edge as `(source, targets)`. Zero-copy.
    pub fn iter_forward_links(&self) -> impl Iterator<Item = (NodeId, &[NodeId])> {
        Self::iter_side(&self.fwd_offsets, &self.fwd_targets, &self.fwd_delta)
    }

    /// Iterate every back-link edge as `(target, sources)`. Zero-copy.
    pub fn iter_back_links(&self) -> impl Iterator<Item = (NodeId, &[NodeId])> {
        Self::iter_side(&self.bwd_offsets, &self.bwd_targets, &self.bwd_delta)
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

    type LinkMap = std::collections::BTreeMap<String, std::collections::BTreeSet<String>>;
    type TagSet = std::collections::BTreeSet<String>;

    /// Full graph state keyed by path: forward edges, back edges, tag nodes.
    /// Comparing paths (not arena ids) makes two independently built arenas
    /// comparable.
    fn graph_view(graph: &NoteGraph, arena: &StringArena) -> (LinkMap, LinkMap, TagSet) {
        let name = |id: NodeId| arena.get_string(id).expect("graph id is interned").to_string();
        let forward = graph
            .iter_forward_links()
            .map(|(src, targets)| (name(src), targets.iter().map(|&t| name(t)).collect()))
            .collect();
        let back = graph
            .iter_back_links()
            .map(|(target, sources)| (name(target), sources.iter().map(|&s| name(s)).collect()))
            .collect();
        let tags = graph.iter_tag_nodes().map(name).collect();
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
        assert!(graph.is_tag_node(id_proj));
        assert!(graph.is_tag_node(id_proj_alpha));
        assert!(graph.is_tag_node(id_standalone));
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
        assert_eq!(graph.iter_tag_nodes().count(), 2, "both #x and #x/y present");

        // Removing the only note using the x/ subtree must drop the whole tree.
        graph.remove_note("a.md", &mut arena);
        assert!(
            graph.iter_tag_nodes().next().is_none(),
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

    #[test]
    fn serialize_preserves_uncompacted_live_edits() {
        let mut graph = NoteGraph::new();
        let mut arena = StringArena::new();
        let ma = FileMetadata {
            links: vec!["target.md".into()].into(),
            ..FileMetadata::new()
        };
        let a_id = graph.add_note("a.md", &ma, &mut arena);
        let t_id = arena.get_id("target.md").unwrap();
        // Do NOT call compact(); serialize directly with live deltas.
        let json = serde_json::to_string(&graph).expect("serialize graph");
        let restored: NoteGraph = serde_json::from_str(&json).expect("deserialize graph");
        assert!(
            restored
                .get_forward_links(a_id)
                .is_some_and(|links| links.contains(&t_id)),
            "serialized graph must preserve uncompacted forward edges"
        );
        assert!(
            restored
                .get_back_links(t_id)
                .is_some_and(|links| links.contains(&a_id)),
            "serialized graph must preserve uncompacted backlink edges"
        );
    }
}
