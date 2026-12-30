//! Graph snapshot construction for the force simulation (ADR-014/ADR-014).
//!
//! Lives in `basalt-vault` (not `basalt-graph`) because it is a pure
//! projection of `Vault` state — arena strings, metadata cache, forward links,
//! tag nodes — and `basalt-graph` cannot depend on the vault crate. The app's
//! `get_graph` command is a thin wrapper over [`build_graph_snapshot`].

use std::borrow::Cow;
use std::cmp::Ordering;
use std::path::Path;

use basalt_graph::NodeId;
use basalt_types::path_utils::simplified;
use basalt_types::DocumentKind;
use rayon::prelude::*;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{Serialize, Serializer};

use crate::links::{FolderClaims, LinkResolver, PreparedTarget, ResolvedTarget};
use crate::{FlatTreeNode, NodeKind, Vault};
#[derive(Default)]
struct FastHasher(u64);

impl std::hash::Hasher for FastHasher {
    #[inline]
    fn finish(&self) -> u64 {
        self.0
    }
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.0 = self.0.rotate_left(5) ^ (byte as u64);
        }
    }
    #[inline]
    fn write_u64(&mut self, i: u64) {
        const K: u64 = 0x517cc1b727220a95;
        self.0 = (self.0.rotate_left(5) ^ i).wrapping_mul(K);
    }
}

type FastBuildHasher = std::hash::BuildHasherDefault<FastHasher>;
type FastHashMap<K, V> = std::collections::HashMap<K, V, FastBuildHasher>;

/// Errors produced while building or encoding a graph snapshot.
#[derive(Debug, thiserror::Error)]
pub enum GraphSnapshotError {
    /// A note path from the metadata cache is not interned in the arena.
    #[error("note {0} not interned in vault arena")]
    NotInterned(String),
    /// Node metadata failed to serialize for the binary envelope.
    #[error("failed to serialize graph node metadata: {0}")]
    Serialize(String),
}

const FLAG_TAG: u8 = 1 << 0;
const FLAG_FOLDER: u8 = 1 << 1;
const FLAG_ATTACHMENT: u8 = 1 << 2;
const FLAG_UNRESOLVED: u8 = 1 << 3;
const LEAF_KIND_SHIFT: u8 = 4;
const LEAF_KIND_MASK: u8 = 0b111 << LEAF_KIND_SHIFT;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GraphNodeMeta {
    /// Vault-relative path — the node's stable id on the frontend.
    pub path: String,
    /// Frontmatter/in-body tags, used for filters and color groups.
    pub tags: Vec<String>,
    /// Packed booleans + leaf kind: bit 0 tag, bit 1 folder, bit 2 attachment,
    /// bit 3 unresolved, bits 4..6 leaf-kind code (0 = none).
    flags: u8,
    /// Connected-component id (union-find over the snapshot graph); lets the
    /// frontend auto-color clusters without re-deriving topology on the client.
    pub cluster: u32,
}

impl GraphNodeMeta {
    #[must_use]
    pub fn new(path: String, tags: Vec<String>, cluster: u32, flags: u8) -> Self {
        Self {
            path,
            tags,
            flags,
            cluster,
        }
    }

    /// Pack the boolean/small-enum set into one byte using the same bit layout
    /// as the binary graph snapshot flags column.
    #[must_use]
    pub const fn pack_flags(
        is_attachment: bool,
        is_tag: bool,
        is_folder: bool,
        is_unresolved: bool,
        leaf_kind: Option<DocumentKind>,
    ) -> u8 {
        let mut flags = 0u8;
        if is_attachment {
            flags |= FLAG_ATTACHMENT;
        }
        if is_tag {
            flags |= FLAG_TAG;
        }
        if is_folder {
            flags |= FLAG_FOLDER;
        }
        if is_unresolved {
            flags |= FLAG_UNRESOLVED;
        }
        let kind_bits = match leaf_kind {
            None => 0u8,
            Some(DocumentKind::Markdown) => 1u8,
            Some(DocumentKind::Drawing) => 2u8,
            Some(DocumentKind::Canvas) => 3u8,
            Some(DocumentKind::Kanban) => 4u8,
            Some(DocumentKind::Calendar) => 5u8,
        };
        flags | (kind_bits << LEAF_KIND_SHIFT)
    }

    /// Packed flags byte, matching the binary snapshot flags column.
    #[must_use]
    pub const fn flags(&self) -> u8 {
        self.flags
    }

    /// True for non-`.md` files (images, PDFs, …) shown/toggled as attachments.
    #[must_use]
    pub const fn is_attachment(&self) -> bool {
        self.flags & FLAG_ATTACHMENT != 0
    }

    /// True for tag-tree nodes (e.g. `project/alpha`); styled/filtered
    /// separately from notes.
    #[must_use]
    pub const fn is_tag(&self) -> bool {
        self.flags & FLAG_TAG != 0
    }

    /// True for folder nodes — rendered as distinct shapes in the graph,
    /// click reveals in File Explorer.
    #[must_use]
    pub const fn is_folder(&self) -> bool {
        self.flags & FLAG_FOLDER != 0
    }

    /// True for unresolved wikilinks (ghost/redlink notes that do not exist on disk).
    #[must_use]
    pub const fn is_unresolved(&self) -> bool {
        self.flags & FLAG_UNRESOLVED != 0
    }

    /// "kanban"`. Absent for tag nodes and unclassified paths — the frontend
    /// resolves those through the backend instead of guessing.
    #[must_use]
    pub const fn leaf_kind(&self) -> Option<DocumentKind> {
        match (self.flags & LEAF_KIND_MASK) >> LEAF_KIND_SHIFT {
            0 => None,
            1 => Some(DocumentKind::Markdown),
            2 => Some(DocumentKind::Drawing),
            3 => Some(DocumentKind::Canvas),
            4 => Some(DocumentKind::Kanban),
            5 => Some(DocumentKind::Calendar),
            _ => None,
        }
    }
}

impl Serialize for GraphNodeMeta {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct GraphNodeMetaRef<'a> {
            path: &'a str,
            tags: &'a [String],
            is_attachment: bool,
            is_tag: bool,
            is_folder: bool,
            is_unresolved: bool,
            cluster: u32,
            #[serde(skip_serializing_if = "Option::is_none")]
            leaf_kind: Option<DocumentKind>,
        }
        GraphNodeMetaRef {
            path: &self.path,
            tags: &self.tags,
            is_attachment: self.is_attachment(),
            is_tag: self.is_tag(),
            is_folder: self.is_folder(),
            is_unresolved: self.is_unresolved(),
            cluster: self.cluster,
            leaf_kind: self.leaf_kind(),
        }
        .serialize(serializer)
    }
}

#[derive(Serialize)]
pub struct GraphSnapshot {
    pub node_count: u32,
    /// One entry per node, index = dense id used in `edges`.
    pub nodes: Vec<GraphNodeMeta>,
    /// Creation sort key per node in Unix seconds (`min(ctime, mtime)` for
    /// files, `0` for synthesized tag/folder/unresolved nodes). The frontend
    /// derives a tag/ghost reveal time from its source notes.
    pub times: Vec<u32>,
    /// Flat directed pairs `[src0, dst0, src1, dst1, ...]` by dense id.
    /// Springs are treated as undirected; arrows render the `src -> dst` direction.
    pub edges: Vec<u32>,
    pub edge_weights: Vec<f32>,
}

#[inline]
fn forward_slash_cow(p: &str) -> Cow<'_, str> {
    if p.contains('\\') {
        Cow::Owned(p.replace('\\', "/"))
    } else {
        Cow::Borrowed(p)
    }
}

#[inline]
fn relative_virtual_path_cow<'a>(path: &'a str, root_simplified: &Path) -> Option<Cow<'a, str>> {
    if !Path::new(path).is_absolute() {
        return Some(forward_slash_cow(path));
    }
    let p = simplified(Path::new(path));
    p.strip_prefix(root_simplified)
        .ok()
        .and_then(Path::to_str)
        .map(|rel| Cow::Owned(forward_slash_cow(rel).into_owned()))
}

/// Build the graph snapshot from the in-memory vault and the current flat tree.
///
/// The tree is supplied by the caller so graph construction never walks the
/// filesystem or checks each note path with `exists()`.
pub fn build_graph_snapshot(
    vault: &Vault,
    vault_path: &Path,
    flat_tree: &[FlatTreeNode],
) -> Result<GraphSnapshot, GraphSnapshotError> {
    let tree_files: FxHashSet<Cow<'_, str>> = flat_tree
        .iter()
        .filter(|node| node.kind == NodeKind::File)
        .map(|node| forward_slash_cow(&node.path))
        .collect();
    let root_simplified = simplified(vault_path);
    let mut selected: Vec<(NodeId, &str, crate::MetadataRef<'_>)> =
        Vec::with_capacity(vault.note_count());
    for (id, path, meta) in vault.notes() {
        if let Some(rel) = relative_virtual_path_cow(path, root_simplified) {
            if tree_files.contains(rel.as_ref()) {
                selected.push((id, path, meta));
            }
        }
    }
    selected.sort_unstable_by(|a, b| a.1.cmp(b.1));
    let note_count = selected.len();
    let arena_len = vault.arena.len();
    let mut dense: Vec<u32> = vec![u32::MAX; arena_len];
    let estimated_nodes = note_count + flat_tree.len() + 64;
    let built_nodes: Vec<(NodeId, GraphNodeMeta, u32)> = selected
        .par_iter()
        .map(|&(id, path, meta)| {
            let tags = meta.tags().to_string_vec();
            let time = vault
                .timestamps_for_id(id)
                .and_then(|(mtime, ctime)| match (mtime, ctime) {
                    (Some(m), Some(c)) => Some(m.min(c)),
                    (Some(m), None) => Some(m),
                    (None, Some(c)) => Some(c),
                    (None, None) => None,
                })
                .and_then(|seconds| u32::try_from(seconds).ok())
                .unwrap_or(0);
            let rel = if Path::new(path).is_absolute() {
                Path::new(path)
                    .strip_prefix(vault_path)
                    .ok()
                    .and_then(|s| s.to_str())
                    .map(|s| s.trim_start_matches('/').to_string())
                    .unwrap_or_else(|| path.to_string())
            } else {
                path.to_string()
            };
            let node = GraphNodeMeta::new(
                rel,
                tags,
                0,
                GraphNodeMeta::pack_flags(
                    !path.ends_with(".md"),
                    false,
                    false,
                    false,
                    meta.leaf_kind(),
                ),
            );
            (id, node, time)
        })
        .collect();
    let mut nodes: Vec<GraphNodeMeta> = Vec::with_capacity(estimated_nodes);
    let mut times: Vec<u32> = Vec::with_capacity(estimated_nodes);
    for (i, (id, node, time)) in built_nodes.into_iter().enumerate() {
        dense[id.index()] = i as u32;
        nodes.push(node);
        times.push(time);
    }

    // Sorted so the node list (and therefore every edge index the renderer's
    // layout key hashes) does not depend on the tree's traversal order.
    let mut folder_paths: Vec<String> = flat_tree
        .iter()
        .filter(|node| node.kind == NodeKind::Folder)
        .map(|node| node.path.clone())
        .collect();
    folder_paths.sort_unstable();

    // Every claim a note or folder publishes, resolved from the writing
    // note's position exactly like backlinks and the outgoing panel.
    let index = vault.link_key_index();
    let folder_claims = FolderClaims::build(&folder_paths);
    let resolver = LinkResolver::new(vault, &index, Some(&folder_claims));

    // Add folder nodes
    let folder_start_idx = nodes.len();
    let mut folder_dense: FxHashMap<&str, u32> =
        FxHashMap::with_capacity_and_hasher(folder_paths.len(), Default::default());
    for (fi, fp) in folder_paths.iter().enumerate() {
        let idx = (folder_start_idx + fi) as u32;
        nodes.push(GraphNodeMeta::new(
            fp.clone(),
            vec![],
            0,
            GraphNodeMeta::pack_flags(false, false, true, false, None),
        ));
        folder_dense.insert(fp.as_str(), idx);
        times.push(0);
    }

    // Tag nodes match Obsidian's flat tag set: one node per tag string a note
    // actually carries. `iter_tag_nodes` also contains the parent prefixes the
    // tag tree synthesizes for nested tags (`#a` for `#a/b`); Obsidian never
    // creates those, so they are dropped here rather than left as orphans once
    // the parent→child edges are filtered out below.
    //
    // `iter_tag_nodes` walks a HashSet, so sort by the tag string: node order is
    // part of the graph identity (the renderer's layout cache hashes it), and a
    // per-process hash seed must not change it.
    let tag_nodes: Vec<(String, NodeId)> = {
        let carried: FxHashSet<&str> = nodes
            .iter()
            .flat_map(|node| node.tags.iter().map(|t| t.trim_start_matches('#')))
            .collect();
        let mut ids: Vec<(&str, NodeId)> = vault
            .graph
            .iter_tag_nodes()
            .filter_map(|id| vault.arena.get_string(id).map(|tag| (tag, id)))
            .filter(|(tag, _)| carried.contains(tag.trim_start_matches('#')))
            .collect();
        ids.sort_unstable_by(|a, b| a.0.cmp(b.0));
        ids.into_iter()
            .map(|(tag, id)| (tag.to_string(), id))
            .collect()
    };
    for (tag_str, tag_id) in &tag_nodes {
        let idx = nodes.len() as u32;
        dense[tag_id.index()] = idx;
        nodes.push(GraphNodeMeta::new(
            tag_str.trim_start_matches('#').to_string(),
            vec![],
            0,
            GraphNodeMeta::pack_flags(false, true, false, false, None),
        ));
        times.push(0);
    }

    let mut pair_entries: Vec<(u32, u32, u32)> = Vec::with_capacity(note_count.saturating_mul(8));
    let mut unresolved_dense: FxHashMap<String, u32> = FxHashMap::default();

    // Note-to-note/tag/unresolved edges. Edge order does not affect the
    // deterministic sorted output; unresolved ghost nodes are created after
    // the pass in the same (source path, target spelling) order the sorted
    // traversal used to produce.
    let id_key = |id: NodeId| -> &str { vault.arena.get_string(id).unwrap_or("") };
    enum CachedTarget<'a> {
        FixedNote(NodeId),
        FixedUnresolved,
        Skip,
        SourceDependent(PreparedTarget<'a>),
    }
    let mut target_cache: Vec<Option<CachedTarget<'_>>> =
        std::iter::repeat_with(|| None).take(arena_len).collect();
    let mut pending_unresolved: Vec<(u32, &str, NodeId)> = Vec::new();
    for (src_id, targets) in vault.graph.iter_forward_links() {
        let u = dense[src_id.index()];
        if u == u32::MAX {
            continue;
        }
        let Some(source) = vault.arena.get_string(src_id) else {
            continue;
        };
        for &t in targets {
            let mut v = dense[t.index()];
            if v == u32::MAX {
                let Some(raw) = vault.arena.get_string(t) else {
                    continue;
                };
                if raw.starts_with('#') || raw.is_empty() {
                    continue;
                }
                let slot = &mut target_cache[t.index()];
                if slot.is_none() {
                    let prepared = PreparedTarget::from_raw(raw);
                    *slot = Some(if prepared.is_source_note() {
                        CachedTarget::Skip
                    } else {
                        match resolver.fixed_resolution(&prepared) {
                            Some(Some(id)) => CachedTarget::FixedNote(id),
                            Some(None) => CachedTarget::FixedUnresolved,
                            None => CachedTarget::SourceDependent(prepared),
                        }
                    });
                }
                let cached = slot.as_ref().expect("target cache just populated");
                match cached {
                    CachedTarget::Skip => continue,
                    CachedTarget::FixedNote(id) => {
                        v = dense[id.index()];
                        if v == u32::MAX {
                            continue;
                        }
                    }
                    CachedTarget::FixedUnresolved => {
                        pending_unresolved.push((u, source, t));
                        continue;
                    }
                    CachedTarget::SourceDependent(prepared) => {
                        match resolver.resolve(prepared, source) {
                            Some(ResolvedTarget::Note(id)) => {
                                v = dense[id.index()];
                                if v == u32::MAX {
                                    continue;
                                }
                            }
                            Some(ResolvedTarget::Folder(path)) => {
                                v = folder_dense.get(path).copied().unwrap_or(u32::MAX);
                                if v == u32::MAX {
                                    continue;
                                }
                            }
                            None => {
                                pending_unresolved.push((u, source, t));
                                continue;
                            }
                        }
                    }
                }
            }
            if u == v {
                continue;
            }
            // Obsidian's tag nodes are flat: a nested tag is linked from notes
            // only, never from its parent tag. Drop the synthesized parent→child
            // tag edges so the shape matches.
            if nodes[u as usize].is_tag() && nodes[v as usize].is_tag() {
                continue;
            }
            pair_entries.push((u, v, 1));
        }
    }

    if !pending_unresolved.is_empty() {
        pending_unresolved
            .sort_unstable_by(|a, b| a.1.cmp(b.1).then_with(|| id_key(a.2).cmp(id_key(b.2))));
        for (u, _, t) in pending_unresolved {
            let raw = vault.arena.get_string(t).unwrap_or("");
            let clean = raw.trim_start_matches('#').trim();
            if clean.is_empty() {
                continue;
            }
            let key = clean.to_lowercase();
            let v = if let Some(&existing) = unresolved_dense.get(&key) {
                existing
            } else {
                let unres_idx = nodes.len() as u32;
                unresolved_dense.insert(key, unres_idx);
                nodes.push(GraphNodeMeta::new(
                    clean.to_string(),
                    vec![],
                    0,
                    GraphNodeMeta::pack_flags(false, false, false, true, None),
                ));
                times.push(0);
                unres_idx
            };
            if u == v {
                continue;
            }
            if nodes[u as usize].is_tag() && nodes[v as usize].is_tag() {
                continue;
            }
            pair_entries.push((u, v as u32, 1));
        }
    }

    for fp in &folder_paths {
        let Some((parent, _)) = fp.rsplit_once('/') else {
            continue;
        };
        let (Some(&parent_idx), Some(&folder_idx)) =
            (folder_dense.get(parent), folder_dense.get(fp.as_str()))
        else {
            continue;
        };
        pair_entries.push((parent_idx, folder_idx, 10));
    }

    for (index, node) in nodes[..note_count].iter().enumerate() {
        let Some((parent, _)) = node.path.rsplit_once('/') else {
            continue;
        };
        let Some(&folder_idx) = folder_dense.get(parent) else {
            continue;
        };
        if !tree_files.contains(node.path.as_str()) {
            continue;
        }
        pair_entries.push((folder_idx, index as u32, 5));
    }

    // Dense sorted tag ids per node: the edge-weight shared-tag count is a
    // zero-allocation two-pointer merge over aligned `u32` slices. Tags are
    // numbered in sorted string order so already-sorted note carry slices need
    // no per-node re-sort.
    let tag_dictionary: FxHashMap<&str, u32> = tag_nodes
        .iter()
        .enumerate()
        .map(|(i, (tag, _))| (tag.trim_start_matches('#'), i as u32))
        .collect();
    let mut tag_offsets: Vec<u32> = Vec::with_capacity(nodes.len() + 1);
    let mut tag_ids: Vec<u32> = Vec::with_capacity(note_count.saturating_mul(3));
    tag_offsets.push(0);
    for node in &nodes {
        let start = tag_ids.len();
        let mut sorted = true;
        let mut has_dup = false;
        let mut previous: Option<&str> = None;
        for tag in &node.tags {
            let clean = tag.trim_start_matches('#');
            if let Some(prev) = previous {
                if prev > clean {
                    sorted = false;
                } else if prev == clean {
                    has_dup = true;
                }
            }
            previous = Some(clean);
            if let Some(&tag_id) = tag_dictionary.get(clean) {
                tag_ids.push(tag_id);
            }
        }
        let count = tag_ids.len().saturating_sub(start);
        if count > 1 && (!sorted || has_dup) {
            if !sorted {
                tag_ids[start..].sort_unstable();
            }
            // Deduplicate in-place over `tag_ids[start..]` so repeated tags on
            // the same note (e.g. frontmatter + body) never inflate `shared_tags`.
            let mut write = start + 1;
            for read in (start + 1)..tag_ids.len() {
                if tag_ids[read] != tag_ids[write - 1] {
                    tag_ids[write] = tag_ids[read];
                    write += 1;
                }
            }
            tag_ids.truncate(write);
        }
        tag_offsets.push(tag_ids.len() as u32);
    }
    drop(tag_dictionary);

    // Connection strength between two endpoints = number of resolved links
    // between them plus the count of tags they share. Co-tagged notes therefore
    // read as stronger edges even when they only meet through a shared tag hub.
    let shared_tags = |a: usize, b: usize| -> u32 {
        let (a_start, a_end) = (tag_offsets[a] as usize, tag_offsets[a + 1] as usize);
        let (b_start, b_end) = (tag_offsets[b] as usize, tag_offsets[b + 1] as usize);
        if a_start == a_end || b_start == b_end {
            return 0;
        }
        let (sa, sb) = (&tag_ids[a_start..a_end], &tag_ids[b_start..b_end]);
        let (mut i, mut j, mut count) = (0usize, 0usize, 0u32);
        while i < sa.len() && j < sb.len() {
            match sa[i].cmp(&sb[j]) {
                Ordering::Equal => {
                    count += 1;
                    i += 1;
                    j += 1;
                }
                Ordering::Less => i += 1,
                Ordering::Greater => j += 1,
            }
        }
        count
    };

    // Deterministic order: counting-sort pairs by packed `(src, dst)` and fold
    // duplicate endpoints into one weighted edge, unioning clusters in the
    // same sorted pass.
    let pair_entries = counting_sort_pairs(pair_entries, nodes.len());
    let real_count = nodes.len() - unresolved_dense.len();
    let mut parent: Vec<u32> = (0..real_count as u32).collect();
    let mut sizes: Vec<u32> = vec![1; real_count];
    let mut unres_source = vec![u32::MAX; nodes.len()];
    let mut edges: Vec<u32> = Vec::with_capacity(pair_entries.len() * 2);
    let mut edge_weights: Vec<f32> = Vec::with_capacity(pair_entries.len());
    let mut cursor = 0usize;
    while cursor < pair_entries.len() {
        let (u, v, mut links) = pair_entries[cursor];
        cursor += 1;
        while cursor < pair_entries.len() {
            let next = pair_entries[cursor];
            if next.0 != u || next.1 != v {
                break;
            }
            links += next.2;
            cursor += 1;
        }
        if (u as usize) < real_count && (v as usize) < real_count {
            let ru = cc_find(&mut parent, u);
            let rv = cc_find(&mut parent, v);
            if ru != rv {
                if sizes[ru as usize] < sizes[rv as usize] {
                    parent[ru as usize] = rv;
                    sizes[rv as usize] += sizes[ru as usize];
                } else {
                    parent[rv as usize] = ru;
                    sizes[ru as usize] += sizes[rv as usize];
                }
            }
        } else if (u as usize) < real_count
            && (v as usize) >= real_count
            && (v as usize) < nodes.len()
            && unres_source[v as usize] == u32::MAX
        {
            unres_source[v as usize] = u;
        }
        edges.push(u);
        edges.push(v);
        let weight = links + shared_tags(u as usize, v as usize);
        edge_weights.push(weight as f32);
    }

    let mut root_to_cluster = vec![u32::MAX; real_count];
    let mut next_cluster = 0u32;
    let mut clusters = vec![0u32; real_count];
    for (i, cluster) in clusters.iter_mut().enumerate() {
        let root = cc_find(&mut parent, i as u32);
        let slot = &mut root_to_cluster[root as usize];
        if *slot == u32::MAX {
            *slot = next_cluster;
            next_cluster += 1;
        }
        *cluster = *slot;
    }
    for i in 0..real_count {
        nodes[i].cluster = clusters[i];
    }
    for v in real_count..nodes.len() {
        let source = unres_source[v];
        nodes[v].cluster = if source == u32::MAX {
            0
        } else {
            clusters[source as usize]
        };
    }
    Ok(GraphSnapshot {
        node_count: nodes.len() as u32,
        nodes,
        times,
        edges,
        edge_weights,
    })
}

/// Serialize a `GraphSnapshot` to compact binary IPC bytes (ADR-014).
///
/// Layout:
/// - `0..4`: `b"BGRP"` magic
/// - `4..8`: version (1u32)
/// - `8..12`: node_count (u32)
/// - `12..16`: edge_count (u32, number of pairs)
/// - `16..20`: json_meta_len (u32)
/// - `20..24`: pad_bytes (u32) - pad to keep edges 4-byte aligned
/// - `24..24+json_meta_len`: JSON bytes of `nodes`
/// - `pad_bytes`: zero padding bytes
/// - `edges`: raw u32 bytes (length = edge_count * 2 * 4)
/// - `edge_weights`: raw f32 bytes (length = edge_count * 4)
#[inline]
fn pad_to_8(buf: &mut Vec<u8>) {
    let rem = buf.len() % 8;
    if rem != 0 {
        buf.extend(std::iter::repeat_n(0u8, 8 - rem));
    }
}

fn build_tag_dictionary(
    nodes: &[GraphNodeMeta],
) -> (Vec<u32>, Vec<u8>, Vec<u32>, Vec<u32>, u32, u32) {
    let mut unique_tags: Vec<String> = Vec::new();
    let mut tag_to_id: FastHashMap<String, u32> = FastHashMap::default();
    let mut node_tag_offsets = Vec::with_capacity(nodes.len() + 1);
    let mut node_tag_ids = Vec::new();

    node_tag_offsets.push(0u32);
    for node in nodes {
        for tag in &node.tags {
            let id = match tag_to_id.get(tag) {
                Some(&id) => id,
                None => {
                    let id = unique_tags.len() as u32;
                    unique_tags.push(tag.clone());
                    tag_to_id.insert(tag.clone(), id);
                    id
                }
            };
            node_tag_ids.push(id);
        }
        node_tag_offsets.push(node_tag_ids.len() as u32);
    }
    let unique_tag_count = unique_tags.len() as u32;
    let total_node_tags = node_tag_ids.len() as u32;

    let mut tag_offsets = Vec::with_capacity(unique_tags.len() + 1);
    let mut tag_payload = Vec::new();
    tag_offsets.push(0u32);
    for tag in &unique_tags {
        tag_payload.extend_from_slice(tag.as_bytes());
        tag_offsets.push(tag_payload.len() as u32);
    }
    (
        tag_offsets,
        tag_payload,
        node_tag_offsets,
        node_tag_ids,
        unique_tag_count,
        total_node_tags,
    )
}

fn build_path_table(nodes: &[GraphNodeMeta], n: usize) -> (Vec<u32>, Vec<u8>) {
    let mut path_offsets = Vec::with_capacity(n + 1);
    let mut path_payload = Vec::new();
    path_offsets.push(0u32);
    for node in nodes {
        path_payload.extend_from_slice(node.path.as_bytes());
        path_offsets.push(path_payload.len() as u32);
    }
    (path_offsets, path_payload)
}

fn build_directed_csr(n: usize, edges: &[u32], is_forward: bool) -> (Vec<u32>, Vec<u32>) {
    let mut offsets = vec![0u32; n + 1];
    for &[u, v] in edges.as_chunks::<2>().0 {
        let node = if is_forward { u } else { v } as usize;
        if node < n {
            offsets[node + 1] += 1;
        }
    }
    for i in 0..n {
        offsets[i + 1] += offsets[i];
    }
    let mut targets = vec![0u32; offsets[n] as usize];
    let mut cur = offsets.clone();
    for &[u, v] in edges.as_chunks::<2>().0 {
        let (src, dst) = if is_forward { (u, v) } else { (v, u) };
        if (src as usize) < n {
            let slot = cur[src as usize] as usize;
            targets[slot] = dst;
            cur[src as usize] += 1;
        }
    }
    (offsets, targets)
}

fn build_undirected_csr(n: usize, edges: &[u32]) -> (Vec<u32>, Vec<u32>) {
    let mut offsets = vec![0u32; n + 1];
    for &[u, v] in edges.as_chunks::<2>().0 {
        let (u, v) = (u as usize, v as usize);
        if u < n {
            offsets[u + 1] += 1;
        }
        if v < n {
            offsets[v + 1] += 1;
        }
    }
    for i in 0..n {
        offsets[i + 1] += offsets[i];
    }
    let mut targets = vec![0u32; offsets[n] as usize];
    let mut cur = offsets.clone();
    for &[u, v] in edges.as_chunks::<2>().0 {
        if (u as usize) < n {
            let slot = cur[u as usize] as usize;
            targets[slot] = v;
            cur[u as usize] += 1;
        }
        if (v as usize) < n {
            let slot = cur[v as usize] as usize;
            targets[slot] = u;
            cur[v as usize] += 1;
        }
    }
    (offsets, targets)
}

/// Obsidian's node importance is `getRelated().length`: every forward and
/// reverse link of the node. Notes therefore count their tag links too, tag
/// nodes count the notes that carry them, and unresolved ghosts count the notes
/// linking to them. Folder edges are a Basalt-only node type and are excluded
/// from note/tag importance so those sizes stay Obsidian-equivalent; folders
/// size by their direct note children.
fn compute_scale_inputs(
    nodes: &[GraphNodeMeta],
    adj_offsets: &[u32],
    adj_targets: &[u32],
) -> Vec<f32> {
    let n = nodes.len();
    let mut scale_inputs = Vec::with_capacity(n);
    for i in 0..n {
        let node = &nodes[i];
        let start = adj_offsets[i] as usize;
        let end = adj_offsets[i + 1] as usize;
        let mut d = 0;
        for &neighbor in &adj_targets[start..end] {
            let j = neighbor as usize;
            if j >= n {
                continue;
            }
            let other = &nodes[j];
            if other.is_folder() {
                // Folder hierarchy edges are Basalt-only.
                continue;
            }
            if node.is_folder() {
                // Folder importance: direct note children.
                if !other.is_tag() {
                    d += 1;
                }
            } else if node.is_tag() {
                // Tag importance: notes carrying the tag (no tag→tag edges).
                if !other.is_tag() {
                    d += 1;
                }
            } else {
                // Notes, attachments and unresolved ghosts: every non-folder
                // link, tags included, exactly like Obsidian's getRelated().
                d += 1;
            }
        }
        scale_inputs.push(d as f32);
    }
    scale_inputs
}

fn encode_flags_and_clusters(nodes: &[GraphNodeMeta]) -> (Vec<u8>, Vec<u32>) {
    let mut flags = Vec::with_capacity(nodes.len());
    let mut clusters = Vec::with_capacity(nodes.len());
    for node in nodes {
        flags.push(node.flags);
        clusters.push(node.cluster);
    }
    (flags, clusters)
}

/// Encode graph snapshot into zero-copy version 2 columnar envelope with precomputed CSR and dictionary tables.
pub fn encode_graph_snapshot_binary(snap: &GraphSnapshot) -> Result<Vec<u8>, GraphSnapshotError> {
    let n = snap.node_count as usize;
    let edge_count = (snap.edges.len() / 2) as u32;

    let (
        tag_offsets,
        tag_payload,
        node_tag_offsets,
        node_tag_ids,
        unique_tag_count,
        total_node_tags,
    ) = build_tag_dictionary(&snap.nodes);
    let (path_offsets, path_payload) = build_path_table(&snap.nodes, n);
    let (adj_offsets, adj_targets) = build_undirected_csr(n, &snap.edges);
    let (fwd_offsets, fwd_targets) = build_directed_csr(n, &snap.edges, true);
    let (bwd_offsets, bwd_targets) = build_directed_csr(n, &snap.edges, false);
    let scale_inputs = compute_scale_inputs(&snap.nodes, &adj_offsets, &adj_targets);
    let (flags, clusters) = encode_flags_and_clusters(&snap.nodes);

    let mut buf = Vec::with_capacity(80 + n * 32 + (edge_count as usize) * 24 + path_payload.len());
    buf.resize(80, 0u8);

    pad_to_8(&mut buf);
    let offset_flags = buf.len() as u32;
    buf.extend_from_slice(&flags);

    pad_to_8(&mut buf);
    let offset_clusters = buf.len() as u32;
    for c in clusters {
        buf.extend_from_slice(&c.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_scale_inputs = buf.len() as u32;
    for s in scale_inputs {
        buf.extend_from_slice(&s.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_edges = buf.len() as u32;
    for e in &snap.edges {
        buf.extend_from_slice(&e.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_edge_weights = buf.len() as u32;
    for w in &snap.edge_weights {
        buf.extend_from_slice(&w.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_adj = buf.len() as u32;
    for o in &adj_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    for t in &adj_targets {
        buf.extend_from_slice(&t.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_fwd = buf.len() as u32;
    for o in &fwd_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    for t in &fwd_targets {
        buf.extend_from_slice(&t.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_bwd = buf.len() as u32;
    for o in &bwd_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    for t in &bwd_targets {
        buf.extend_from_slice(&t.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_node_tags = buf.len() as u32;
    for o in &node_tag_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    for id in &node_tag_ids {
        buf.extend_from_slice(&id.to_le_bytes());
    }

    pad_to_8(&mut buf);
    let offset_tag_dict = buf.len() as u32;
    for o in &tag_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    let tag_payload_len = tag_payload.len() as u32;
    buf.extend_from_slice(&tag_payload_len.to_le_bytes());
    buf.extend_from_slice(&tag_payload);

    pad_to_8(&mut buf);
    let offset_paths = buf.len() as u32;
    for o in &path_offsets {
        buf.extend_from_slice(&o.to_le_bytes());
    }
    let path_payload_len = path_payload.len() as u32;
    buf.extend_from_slice(&path_payload_len.to_le_bytes());
    buf.extend_from_slice(&path_payload);

    pad_to_8(&mut buf);
    let offset_times = buf.len() as u32;
    for t in &snap.times {
        buf.extend_from_slice(&t.to_le_bytes());
    }

    buf[0..4].copy_from_slice(b"BGRP");
    buf[4..8].copy_from_slice(&3u32.to_le_bytes());
    buf[8..12].copy_from_slice(&(snap.node_count).to_le_bytes());
    buf[12..16].copy_from_slice(&edge_count.to_le_bytes());
    buf[16..20].copy_from_slice(&unique_tag_count.to_le_bytes());
    buf[20..24].copy_from_slice(&total_node_tags.to_le_bytes());
    buf[24..28].copy_from_slice(&offset_flags.to_le_bytes());
    buf[28..32].copy_from_slice(&offset_clusters.to_le_bytes());
    buf[32..36].copy_from_slice(&offset_scale_inputs.to_le_bytes());
    buf[36..40].copy_from_slice(&offset_edges.to_le_bytes());
    buf[40..44].copy_from_slice(&offset_edge_weights.to_le_bytes());
    buf[44..48].copy_from_slice(&offset_adj.to_le_bytes());
    buf[48..52].copy_from_slice(&offset_fwd.to_le_bytes());
    buf[52..56].copy_from_slice(&offset_bwd.to_le_bytes());
    buf[56..60].copy_from_slice(&offset_node_tags.to_le_bytes());
    buf[60..64].copy_from_slice(&offset_tag_dict.to_le_bytes());
    buf[64..68].copy_from_slice(&offset_paths.to_le_bytes());
    buf[68..72].copy_from_slice(&offset_times.to_le_bytes());

    Ok(buf)
}
// ---------------------------------------------------------------------------
// Connected components (union-find)
// ---------------------------------------------------------------------------

/// Union-find root lookup with path compression.
fn cc_find(parent: &mut [u32], mut x: u32) -> u32 {
    while parent[x as usize] != x {
        parent[x as usize] = parent[parent[x as usize] as usize];
        x = parent[x as usize];
    }
    x
}

/// Assign a deterministic 0-based cluster id to every node of a graph given
/// as flat dense pairs (`edges[0..2]` = src/dst of the first edge, and so
/// on). Deterministic order: union edges in `edges` order, then number
/// roots in node-index order — cluster ids are stable for a fixed snapshot.
fn counting_sort_pairs(entries: Vec<(u32, u32, u32)>, bound: usize) -> Vec<(u32, u32, u32)> {
    if entries.len() < 2 || bound == 0 {
        return entries;
    }
    let mut src = entries;
    let mut dst = vec![(0u32, 0u32, 0u32); src.len()];
    let mut counts = vec![0u32; bound + 1];
    for &(_, v, _) in &src {
        counts[v as usize + 1] += 1;
    }
    for i in 0..bound {
        counts[i + 1] += counts[i];
    }
    for &item in &src {
        let bucket = item.1 as usize;
        let pos = counts[bucket] as usize;
        dst[pos] = item;
        counts[bucket] += 1;
    }
    counts.fill(0);
    for &(u, _, _) in &dst {
        counts[u as usize + 1] += 1;
    }
    for i in 0..bound {
        counts[i + 1] += counts[i];
    }
    for &item in &dst {
        let bucket = item.0 as usize;
        let pos = counts[bucket] as usize;
        src[pos] = item;
        counts[bucket] += 1;
    }
    src
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::fs;
    use tempfile::TempDir;

    fn make_vault() -> (TempDir, Vault) {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        let write_note = |vault: &mut Vault, rel: &str, content: &str| {
            let path = dir.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
            vault.add_note(path.to_str().unwrap(), content);
        };

        write_note(&mut vault, "a.md", "[[b]]\n[[folder/sub]]");
        write_note(&mut vault, "b.md", "");
        write_note(&mut vault, "folder/c.md", "[[a]]");
        write_note(&mut vault, "folder/sub/e.md", "");
        write_note(&mut vault, "attach.png", "");
        fs::create_dir(dir.path().join("empty")).unwrap();

        (dir, vault)
    }

    #[test]
    fn build_graph_snapshot_includes_folder_hierarchy_and_links() {
        let (dir, vault) = make_vault();
        let tree = crate::build_flat_tree(&vault, dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();
        let folder_paths: HashSet<&str> = snapshot
            .nodes
            .iter()
            .filter(|node| node.is_folder())
            .map(|node| node.path.as_str())
            .collect();

        assert!(folder_paths.contains("folder"));
        assert!(folder_paths.contains("folder/sub"));
        assert!(folder_paths.contains("empty"));

        let node_index = |path: &str| {
            snapshot
                .nodes
                .iter()
                .position(|node| node.path == path || node.path.ends_with(path))
                .unwrap() as u32
        };
        let edge_pairs: Vec<(u32, u32)> = snapshot
            .edges
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&[a, b]| (a, b))
            .collect();

        assert!(edge_pairs.contains(&(node_index("folder"), node_index("folder/sub"))));
        assert!(edge_pairs.contains(&(node_index("folder"), node_index("c.md"))));
        assert!(edge_pairs.contains(&(node_index("a.md"), node_index("folder/sub"))));
        assert_eq!(snapshot.node_count as usize, snapshot.nodes.len());
    }
    #[test]
    fn graph_snapshot_orders_appended_nodes_deterministically() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        // Tags and folders are interned in parse/traversal order, but the
        // snapshot must expose them sorted: the renderer hashes node identity,
        // and a per-process hash seed must not move a node's index.
        for (rel, body) in [
            ("zeta.md", "#zeta"),
            ("alpha.md", "#alpha"),
            ("beta.md", "#beta/sub"),
            ("note.md", ""),
        ] {
            let path = dir.path().join(rel);
            fs::write(&path, body).unwrap();
            vault.add_note(path.to_str().unwrap(), body);
        }
        fs::create_dir_all(dir.path().join("zfolder")).unwrap();
        fs::create_dir_all(dir.path().join("afolder")).unwrap();
        let tree = crate::build_flat_tree(&vault, dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();

        let tag_paths: Vec<&str> = snapshot
            .nodes
            .iter()
            .filter(|node| node.is_tag())
            .map(|node| node.path.as_str())
            .collect();
        assert_eq!(tag_paths, ["alpha", "beta/sub", "zeta"]);
        assert!(
            folder_paths_are_sorted(&snapshot),
            "folder nodes must be sorted"
        );
        // Obsidian's tag nodes are flat: no parent→child tag edge may remain.
        for pair in snapshot.edges.as_chunks::<2>().0 {
            let a_tag = snapshot.nodes[pair[0] as usize].is_tag();
            let b_tag = snapshot.nodes[pair[1] as usize].is_tag();
            assert!(!(a_tag && b_tag), "tag→tag edge survived: {pair:?}");
        }
    }

    #[test]
    fn graph_snapshot_weights_match_obsidian_related_counts() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        let write = |vault: &mut Vault, rel: &str, body: &str| {
            let path = dir.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, body).unwrap();
            vault.add_note(path.to_str().unwrap(), body);
        };
        write(&mut vault, "a.md", "[[b]]\n#x\n");
        write(&mut vault, "b.md", "");
        write(&mut vault, "nested.md", "[[a]]\n#beta/sub");
        write(&mut vault, "folder/child.md", "");

        let tree = crate::build_flat_tree(&vault, dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();
        let n = snapshot.node_count as usize;
        let (offsets, targets) = build_undirected_csr(n, &snapshot.edges);
        let weights = compute_scale_inputs(&snapshot.nodes, &offsets, &targets);
        let weight = |path: &str| {
            let i = snapshot
                .nodes
                .iter()
                .position(|node| node.path == path)
                .unwrap_or_else(|| panic!("missing node {path}"));
            weights[i]
        };

        // Obsidian: getRelated().length = forward keys + reverse keys.
        // a: b + #x (forward) + nested (reverse) = 3.
        assert_eq!(weight("a.md"), 3.0);
        // b: a (reverse) = 1.
        assert_eq!(weight("b.md"), 1.0);
        // nested: a + #beta/sub = 2.
        assert_eq!(weight("nested.md"), 2.0);
        // Tags count the notes that carry them.
        assert_eq!(weight("x"), 1.0);
        assert_eq!(weight("beta/sub"), 1.0);
        // Basalt-only folder node: direct note children.
        assert_eq!(weight("folder"), 1.0);
        assert!(
            snapshot.nodes.iter().all(|node| node.path != "beta"),
            "parent-only tag node must not be emitted"
        );
    }

    fn folder_paths_are_sorted(snapshot: &GraphSnapshot) -> bool {
        let mut seen = false;
        let mut previous = "";
        for node in &snapshot.nodes {
            if !node.is_folder() {
                continue;
            }
            if seen && previous > node.path.as_str() {
                return false;
            }
            previous = node.path.as_str();
            seen = true;
        }
        true
    }

    #[test]
    fn graph_snapshot_uses_current_tree_files_for_note_membership() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        fs::write(dir.path().join("present.md"), "present").unwrap();
        vault.add_note("present.md", "present");
        vault.add_note("removed.md", "stale cache entry");

        let tree = crate::fast_scan_flat_tree(dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();

        let note_paths: HashSet<&str> = snapshot
            .nodes
            .iter()
            .filter(|node| !node.is_folder() && !node.is_tag() && !node.is_unresolved())
            .map(|node| node.path.as_str())
            .collect();
        assert_eq!(note_paths, HashSet::from(["present.md"]));
    }

    #[test]
    fn build_graph_snapshot_works_with_relative_paths_outside_cwd() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        let a_path = dir.path().join("a.md");
        let b_path = dir.path().join("b.md");
        fs::write(&a_path, "[[b]]").unwrap();
        fs::write(&b_path, "").unwrap();
        vault.add_note("a.md", "[[b]]");
        vault.add_note("b.md", "");

        let tree = crate::build_flat_tree(&vault, dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();
        assert_eq!(snapshot.node_count, 2);
        assert_eq!(snapshot.edges.len(), 2);
        assert_eq!(snapshot.nodes[0].path, "a.md");
        assert_eq!(snapshot.nodes[1].path, "b.md");
    }

    #[test]
    fn test_encode_graph_snapshot_binary() {
        let snap = GraphSnapshot {
            node_count: 2,
            nodes: vec![
                GraphNodeMeta::new(
                    "a.md".to_string(),
                    vec!["tag1".to_string()],
                    0,
                    GraphNodeMeta::pack_flags(
                        false,
                        false,
                        false,
                        false,
                        Some(DocumentKind::Markdown),
                    ),
                ),
                GraphNodeMeta::new(
                    "folder".to_string(),
                    vec!["tag1".to_string(), "tag2".to_string()],
                    0,
                    GraphNodeMeta::pack_flags(false, false, true, false, None),
                ),
            ],
            times: vec![1_700_000_000, 0],
            edges: vec![0, 1],
            edge_weights: vec![1.0],
        };
        let bytes = encode_graph_snapshot_binary(&snap).unwrap();
        assert_eq!(&bytes[0..4], b"BGRP");
        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        assert_eq!(version, 3);
        let node_count = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        assert_eq!(node_count, 2);
        let edge_count = u32::from_le_bytes(bytes[12..16].try_into().unwrap());
        assert_eq!(edge_count, 1);
        let unique_tags = u32::from_le_bytes(bytes[16..20].try_into().unwrap());
        assert_eq!(unique_tags, 2);
        // Verify offsets are all 8-byte aligned
        for i in 6..18 {
            let offset = u32::from_le_bytes(bytes[i * 4..(i + 1) * 4].try_into().unwrap()) as usize;
            assert_eq!(
                offset % 8,
                0,
                "offset at index {i} must be 8-byte aligned, got {offset}"
            );
        }
    }

    #[test]
    fn test_unresolved_links_do_not_merge_clusters() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();

        let a_path = dir.path().join("a.md");
        let b_path = dir.path().join("b.md");
        fs::write(&a_path, "Link to [[UnresolvedStub]]").unwrap();
        fs::write(&b_path, "Also links to [[UnresolvedStub]]").unwrap();

        vault.add_note(a_path.to_str().unwrap(), "Link to [[UnresolvedStub]]");
        vault.add_note(b_path.to_str().unwrap(), "Also links to [[UnresolvedStub]]");

        let tree = crate::build_flat_tree(&vault, dir.path());
        let snap = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();
        // 2 real notes + 1 unresolved node = 3 nodes
        assert_eq!(snap.node_count, 3);
        let unres = snap.nodes.iter().find(|n| n.is_unresolved()).unwrap();
        assert_eq!(unres.path, "UnresolvedStub");

        // a.md and b.md have no shared real edges, so their clusters MUST be distinct!
        let a_node = snap
            .nodes
            .iter()
            .find(|n| n.path.ends_with("a.md"))
            .unwrap();
        let b_node = snap
            .nodes
            .iter()
            .find(|n| n.path.ends_with("b.md"))
            .unwrap();
        assert_ne!(
            a_node.cluster, b_node.cluster,
            "Unresolved link bridged distinct clusters into a single component!"
        );
    }

    /// Index `files` under one temp vault and build the snapshot the graph
    /// view would receive.
    fn snapshot_fixture(files: &[(&str, &str)]) -> (TempDir, GraphSnapshot) {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Vault::new();
        for (rel, content) in files {
            let path = dir.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
            vault.add_note(path.to_str().unwrap(), content);
        }
        let tree = crate::build_flat_tree(&vault, dir.path());
        let snapshot = build_graph_snapshot(&vault, dir.path(), &tree).unwrap();
        (dir, snapshot)
    }

    /// Vault-relative fixture: indexed paths and the flat tree agree, so
    /// vault-root (`/…`) and source-relative spellings are exercised against
    /// production-shaped paths.
    fn snapshot_fixture_indexed(files: &[(&str, &str)]) -> GraphSnapshot {
        let mut vault = Vault::new();
        let mut tree = Vec::new();
        for (path, content) in files {
            vault.add_note(path, content);
            tree.push(FlatTreeNode {
                name: path.rsplit('/').next().unwrap_or(path).to_string(),
                path: (*path).to_string(),
                kind: NodeKind::File,
                depth: path.matches('/').count() as u32,
                child_count: 0,
                leaf_kind: Some(DocumentKind::Markdown),
                mtime: None,
                ctime: None,
            });
        }
        build_graph_snapshot(&vault, Path::new(""), &tree).unwrap()
    }

    fn node_of(snapshot: &GraphSnapshot, suffix: &str) -> u32 {
        snapshot
            .nodes
            .iter()
            .position(|node| node.path == suffix || node.path.ends_with(&format!("/{suffix}")))
            .unwrap_or_else(|| panic!("missing node {suffix}")) as u32
    }

    fn has_edge(snapshot: &GraphSnapshot, from: &str, to: &str) -> bool {
        let (from, to) = (node_of(snapshot, from), node_of(snapshot, to));
        snapshot
            .edges
            .as_chunks::<2>()
            .0
            .iter()
            .any(|&[a, b]| a == from && b == to)
    }

    fn unresolved_paths(snapshot: &GraphSnapshot) -> Vec<&str> {
        snapshot
            .nodes
            .iter()
            .filter(|node| node.is_unresolved())
            .map(|node| node.path.as_str())
            .collect()
    }

    #[test]
    fn graph_snapshot_maps_same_note_anchors_to_the_source_without_ghosts() {
        // `[[#Intro]]` is a self link even though a note named Intro exists:
        // it must never resolve to that note or to a ghost.
        let (_dir, snapshot) = snapshot_fixture(&[
            (
                "a.md",
                "[[#Intro]] [[#^blk]] [[#Missing]]\n# Intro\n\npara ^blk\n",
            ),
            ("Intro.md", ""),
        ]);
        assert!(
            unresolved_paths(&snapshot).is_empty(),
            "{:?}",
            unresolved_paths(&snapshot)
        );
        assert!(!has_edge(&snapshot, "a.md", "Intro.md"));
        assert!(snapshot.edges.is_empty(), "self anchors form no edge");
    }

    #[test]
    fn graph_snapshot_resolves_relative_and_root_links() {
        let snapshot = snapshot_fixture_indexed(&[
            (
                "notes/sub/source.md",
                "[[./local]] [[../up]] [[/notes/root]]",
            ),
            ("notes/sub/local.md", ""),
            ("notes/up.md", ""),
            ("notes/root.md", ""),
        ]);
        assert!(
            unresolved_paths(&snapshot).is_empty(),
            "{:?}",
            unresolved_paths(&snapshot)
        );
        assert!(has_edge(
            &snapshot,
            "notes/sub/source.md",
            "notes/sub/local.md"
        ));
        assert!(has_edge(&snapshot, "notes/sub/source.md", "notes/up.md"));
        assert!(has_edge(&snapshot, "notes/sub/source.md", "notes/root.md"));
    }

    #[test]
    fn graph_snapshot_resolves_ambiguous_names_like_backlinks() {
        let (_dir, snapshot) = snapshot_fixture(&[
            ("projects/source.md", "[[plan]]"),
            ("projects/plan.md", ""),
            ("archive/plan.md", ""),
        ]);
        assert!(
            unresolved_paths(&snapshot).is_empty(),
            "{:?}",
            unresolved_paths(&snapshot)
        );
        assert!(has_edge(
            &snapshot,
            "projects/source.md",
            "projects/plan.md"
        ));
        assert!(!has_edge(
            &snapshot,
            "projects/source.md",
            "archive/plan.md"
        ));
    }

    #[test]
    fn graph_snapshot_resolves_aliases_and_escaped_pipes() {
        let (_dir, snapshot) = snapshot_fixture(&[
            ("source.md", "[[Beta]] [[Note\\|shown]]"),
            ("b.md", "---\naliases:\n  - Beta\n---\n"),
            ("Note.md", ""),
        ]);
        assert!(
            unresolved_paths(&snapshot).is_empty(),
            "{:?}",
            unresolved_paths(&snapshot)
        );
        assert!(has_edge(&snapshot, "source.md", "b.md"));
        assert!(has_edge(&snapshot, "source.md", "Note.md"));
    }

    #[test]
    fn graph_snapshot_shared_tags_deduplicates_repeated_tags_on_notes() {
        let (_dir, snapshot) = snapshot_fixture(&[
            ("a.md", "---\ntags:\n  - rust\n---\n#rust [[b]]\n"),
            ("b.md", "---\ntags:\n  - rust\n---\n#rust body\n"),
        ]);
        let a_idx = snapshot
            .nodes
            .iter()
            .position(|n| n.path == "a.md")
            .unwrap() as u32;
        let b_idx = snapshot
            .nodes
            .iter()
            .position(|n| n.path == "b.md")
            .unwrap() as u32;
        let edge_idx = snapshot
            .edges
            .as_chunks::<2>()
            .0
            .iter()
            .position(|&[s, t]| (s == a_idx && t == b_idx) || (s == b_idx && t == a_idx))
            .expect("edge between a.md and b.md");
        // 1 link + 1 deduplicated shared tag `#rust` == weight 2.0 (not 3.0).
        assert!((snapshot.edge_weights[edge_idx] - 2.0).abs() < f32::EPSILON);
    }
}
