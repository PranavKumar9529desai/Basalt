//! Graph snapshot construction for the force simulation (ADR-044/ADR-021).
//!
//! Lives in `basalt-vault` (not `basalt-graph`) because it is a pure
//! projection of `Vault` state — arena strings, metadata cache, forward links,
//! tag nodes — and `basalt-graph` cannot depend on the vault crate. The app's
//! `get_graph` command is a thin wrapper over [`build_graph_snapshot`].

use std::collections::HashMap;
use std::path::Path;

use basalt_graph::NodeId;
use basalt_types::LeafKind;
use serde::Serialize;

use crate::Vault;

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

#[derive(Serialize)]
pub struct GraphNodeMeta {
    /// Vault-relative path — the node's stable id on the frontend.
    pub path: String,
    /// Frontmatter/in-body tags, used for filters and color groups.
    pub tags: Vec<String>,
    /// True for non-`.md` files (images, PDFs, …) shown/toggled as attachments.
    pub is_attachment: bool,
    /// True for tag-tree nodes (e.g. `project/alpha`); styled/filtered
    /// separately from notes.
    pub is_tag: bool,
    /// Connected-component id (union-find over the snapshot graph); lets the
    /// frontend auto-color clusters without re-deriving topology on the client.
    pub cluster: u32,
    /// Indexed leaf kind (ADR-052): `"markdown" | "drawing" | "canvas" |
    /// "kanban"`. Absent for tag nodes and unclassified paths — the frontend
    /// resolves those through the backend instead of guessing. Skipped when
    /// `None` so the 25k-node JSON stays compact.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leaf_kind: Option<LeafKind>,
}

#[derive(Serialize)]
pub struct GraphSnapshot {
    pub node_count: u32,
    /// One entry per node, index = dense id used in `edges`.
    pub nodes: Vec<GraphNodeMeta>,
    /// Flat directed pairs `[src0, dst0, src1, dst1, ...]` by dense id.
    /// Springs are treated as undirected; arrows render the `src -> dst` direction.
    pub edges: Vec<u32>,
    pub edge_weights: Vec<f32>,
}

/// Build the graph snapshot (nodes + dense edges) from an in-memory `Vault`.
///
/// Pure with respect to Tauri state so it can be unit-tested directly; the
/// `get_graph` command is a thin wrapper over this. Tag-tree semantics:
/// notes link to their exact tags; nested tags chain parent->child.
pub fn build_graph_snapshot(
    vault: &Vault,
    vault_path: &Path,
) -> Result<GraphSnapshot, GraphSnapshotError> {
    // Every file still on disk is a node. `.md` notes carry tags from the
    // metadata cache; everything else is an "attachment".
    let mut paths: Vec<String> = vault
        .notes()
        .map(|(_, p, _)| p.to_string())
        .filter(|p| Path::new(p).exists())
        .collect();
    paths.sort();

    let root = vault_path;
    // dense: document NodeId -> dense index. resolver: normalized wikilink text
    // -> dense index, because `metadata.links` stores the raw wikilink target
    // (see `extract_metadata`), which is never the actual `.md` document path.
    let mut dense: HashMap<NodeId, u32> = HashMap::with_capacity(paths.len());
    let mut nodes: Vec<GraphNodeMeta> = Vec::with_capacity(paths.len());
    let mut resolver: HashMap<String, u32> = HashMap::with_capacity(paths.len() * 2);
    for (i, p) in paths.iter().enumerate() {
        let id = vault
            .arena
            .get_id(p)
            .ok_or_else(|| GraphSnapshotError::NotInterned(p.clone()))?;
        let rel = Path::new(p)
            .strip_prefix(root)
            .ok()
            .and_then(|s| s.to_str())
            .map(|s| s.trim_start_matches('/').to_string())
            .unwrap_or_else(|| p.clone());
        // Register normalized forms so `[[Note]]` (basename) and `[[Folder/Note]]`
        // (path) wikilinks both resolve to this note.
        resolver.insert(rel.to_lowercase(), i as u32);
        let rel_noext = rel.trim_end_matches(".md").to_lowercase();
        resolver.insert(rel_noext, i as u32);
        if let Some(base) = Path::new(&rel).file_stem().and_then(|s| s.to_str()) {
            resolver.insert(base.to_lowercase(), i as u32);
        }
        let tags = vault
            .metadata(p)
            .map(|m| m.tags.clone())
            .unwrap_or_default();
        let leaf_kind = vault.metadata(p).and_then(|m| m.leaf_kind.clone());
        nodes.push(GraphNodeMeta {
            path: p.clone(),
            tags,
            is_attachment: !p.ends_with(".md"),
            is_tag: false,
            cluster: 0,
            leaf_kind,
        });
        dense.insert(id, i as u32);
    }

    // Tag-tree nodes become graph nodes too, so co-tagged notes connect through
    // shared tag hubs (and the hierarchy renders as a tree).
    for tag_id in vault.graph.iter_tag_nodes() {
        if let Some(tag_str) = vault.arena.get_string(tag_id) {
            let idx = nodes.len() as u32;
            dense.insert(tag_id, idx);
            nodes.push(GraphNodeMeta {
                path: tag_str.trim_start_matches('#').to_string(),
                tags: vec![],
                is_attachment: false,
                is_tag: true,
                cluster: 0,
                leaf_kind: None,
            });
        }
    }
    let mut pair_counts: HashMap<u64, u32> = HashMap::new();
    for (src_id, targets) in vault.graph.iter_forward_links() {
        let Some(&u) = dense.get(&src_id) else {
            continue;
        };
        for t in targets {
            let v = if let Some(&idx) = dense.get(t) {
                Some(idx)
            } else if let Some(raw) = vault.arena.get_string(*t) {
                let lc = raw.to_lowercase();
                resolver
                    .get(&lc)
                    .copied()
                    .or_else(|| {
                        resolver
                            .get(&raw.trim_end_matches(".md").to_lowercase())
                            .copied()
                    })
                    .or_else(|| {
                        Path::new(raw.as_str())
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .and_then(|b| resolver.get(&b.to_lowercase()).copied())
                    })
            } else {
                None
            };
            if let Some(v) = v {
                if u == v {
                    continue;
                }
                let key = (u as u64) << 32 | (v as u64);
                *pair_counts.entry(key).or_insert(0) += 1;
            }
        }
    }

    // Connection strength between two endpoints = number of resolved links
    // between them plus the count of tags they share. Co-tagged notes therefore
    // read as stronger edges even when they only meet through a shared tag hub.
    let shared_tags = |a: usize, b: usize| -> u32 {
        if a >= nodes.len() || b >= nodes.len() {
            return 0;
        }
        let (ta, tb) = (&nodes[a].tags, &nodes[b].tags);
        if ta.is_empty() || tb.is_empty() {
            return 0;
        }
        let mut sa: Vec<&String> = ta.iter().collect();
        let mut sb: Vec<&String> = tb.iter().collect();
        sa.sort();
        sb.sort();
        let (mut i, mut j) = (0usize, 0usize);
        let mut c = 0u32;
        while i < sa.len() && j < sb.len() {
            if sa[i] == sb[j] {
                c += 1;
                i += 1;
                j += 1;
            } else if sa[i] < sb[j] {
                i += 1;
            } else {
                j += 1;
            }
        }
        c
    };

    // Deterministic order: sort deduped pairs by (src, dst).
    let mut pairs: Vec<(u32, u32)> = pair_counts
        .keys()
        .map(|k| (((*k >> 32) as u32), (*k & 0xffff_ffff) as u32))
        .collect();
    pairs.sort();
    let mut edges: Vec<u32> = Vec::with_capacity(pairs.len() * 2);
    let mut edge_weights: Vec<f32> = Vec::with_capacity(pairs.len());
    for (u, v) in pairs {
        edges.push(u);
        edges.push(v);
        let links = pair_counts[&((u as u64) << 32 | (v as u64))];
        let w = links + shared_tags(u as usize, v as usize);
        edge_weights.push(w as f32);
    }
    // Connected-component id per node so the frontend can auto-color clusters.
    let clusters = cc_clusters(nodes.len(), &edges);
    for (i, node) in nodes.iter_mut().enumerate() {
        node.cluster = clusters[i];
    }

    Ok(GraphSnapshot {
        node_count: nodes.len() as u32,
        nodes,
        edges,
        edge_weights,
    })
}

/// Serialize a `GraphSnapshot` to compact binary IPC bytes (ADR-044).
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
pub fn encode_graph_snapshot_binary(snap: &GraphSnapshot) -> Result<Vec<u8>, GraphSnapshotError> {
    let json_bytes = serde_json::to_vec(&snap.nodes)
        .map_err(|e| GraphSnapshotError::Serialize(e.to_string()))?;
    let edge_count = (snap.edges.len() / 2) as u32;
    let pad_bytes = ((4 - (json_bytes.len() % 4)) % 4) as u32;
    let total_size = 24
        + json_bytes.len()
        + pad_bytes as usize
        + snap.edges.len() * 4
        + snap.edge_weights.len() * 4;
    let mut out = Vec::with_capacity(total_size);
    out.extend_from_slice(b"BGRP");
    out.extend_from_slice(&1u32.to_le_bytes());
    out.extend_from_slice(&snap.node_count.to_le_bytes());
    out.extend_from_slice(&edge_count.to_le_bytes());
    out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&pad_bytes.to_le_bytes());
    out.extend_from_slice(&json_bytes);
    out.extend(std::iter::repeat_n(0u8, pad_bytes as usize));
    for &e in &snap.edges {
        out.extend_from_slice(&e.to_le_bytes());
    }
    for &w in &snap.edge_weights {
        out.extend_from_slice(&w.to_le_bytes());
    }
    Ok(out)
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
fn cc_clusters(node_count: usize, edges: &[u32]) -> Vec<u32> {
    // Union the endpoints of every edge into components.
    let mut parent: Vec<u32> = (0..node_count as u32).collect();
    for e in (0..edges.len()).step_by(2) {
        let a = edges[e];
        let b = edges[e + 1];
        let ra = cc_find(&mut parent, a);
        let rb = cc_find(&mut parent, b);
        if ra != rb {
            parent[ra as usize] = rb;
        }
    }
    // Number each connected component in node-index order.
    let mut root_to_id: HashMap<u32, u32> = HashMap::new();
    let mut next_id = 0u32;
    let mut clusters = vec![0u32; node_count];
    for i in 0..node_count as u32 {
        let r = cc_find(&mut parent, i);
        let id = *root_to_id.entry(r).or_insert_with(|| {
            let id = next_id;
            next_id += 1;
            id
        });
        clusters[i as usize] = id;
    }
    clusters
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    use basalt_types::FileMetadata;

    fn unique_temp_dir() -> PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let n = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("basalt-graph-test-{n}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn build_graph_snapshot_connects_cotagged_notes_through_tags() {
        let root = unique_temp_dir();
        let a = root.join("a.md");
        let b = root.join("b.md");
        fs::write(&a, "# A\n").unwrap();
        fs::write(&b, "# B\n").unwrap();

        let mut vault = Vault::new();
        let mut ma = FileMetadata::new();
        ma.tags = vec!["topic".to_string(), "project/alpha".to_string()];
        vault
            .graph
            .add_note(a.to_str().unwrap(), ma, &mut vault.arena);
        let mut mb = FileMetadata::new();
        mb.tags = vec!["topic".to_string()];
        vault
            .graph
            .add_note(b.to_str().unwrap(), mb, &mut vault.arena);

        let snap = build_graph_snapshot(&vault, &root).unwrap();

        // Note nodes keep the absolute on-disk path; tag nodes use the bare tag
        // string. Locate each by what's stable about it.
        let note_idx = |suffix: &str| {
            snap.nodes
                .iter()
                .position(|n| !n.is_tag && n.path.ends_with(suffix))
        };
        let a_idx = note_idx("a.md").expect("a.md node present");
        let b_idx = note_idx("b.md").expect("b.md node present");
        let tag_idx = |p: &str| snap.nodes.iter().position(|n| n.is_tag && n.path == p);
        let topic_idx = tag_idx("topic").expect("topic tag node present");
        let project_idx = tag_idx("project").expect("project tag node present");
        let proj_alpha_idx = tag_idx("project/alpha").expect("project/alpha tag node present");

        // Tag nodes are flagged so the renderer can style/filter them.
        assert!(snap.nodes[topic_idx].is_tag);
        assert!(snap.nodes[project_idx].is_tag);
        assert!(snap.nodes[proj_alpha_idx].is_tag);
        assert!(!snap.nodes[a_idx].is_tag);

        let edge_pairs: Vec<(u32, u32)> = snap
            .edges
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| (c[0], c[1]))
            .collect();

        // Notes link to their EXACT tag only (never the ancestor).
        assert!(
            edge_pairs.contains(&(a_idx as u32, topic_idx as u32)),
            "a -> topic"
        );
        assert!(
            edge_pairs.contains(&(a_idx as u32, proj_alpha_idx as u32)),
            "a -> project/alpha (exact leaf)"
        );
        assert!(
            !edge_pairs.contains(&(a_idx as u32, project_idx as u32)),
            "a must NOT link to ancestor tag `project`"
        );

        // Co-tagged notes share the `topic` hub -> they are connected.
        assert!(
            edge_pairs.contains(&(b_idx as u32, topic_idx as u32)),
            "b -> topic (shared hub)"
        );

        // Nested tags form a parent -> child tree edge.
        assert!(
            edge_pairs.contains(&(project_idx as u32, proj_alpha_idx as u32)),
            "project -> project/alpha"
        );

        // node_count matches the emitted node vector.
        assert_eq!(snap.node_count as usize, snap.nodes.len());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn build_graph_snapshot_weights_shared_tags_and_links() {
        let root = unique_temp_dir();
        let a = root.join("a.md");
        let b = root.join("b.md");
        fs::write(&a, "# A\n").unwrap();
        fs::write(&b, "# B\n").unwrap();
        let mut vault = Vault::new();
        let mut mb = FileMetadata::new();
        mb.tags = vec!["x".to_string(), "y".to_string()];
        vault
            .graph
            .add_note(b.to_str().unwrap(), mb, &mut vault.arena);
        let mut ma = FileMetadata::new();
        ma.tags = vec!["x".to_string(), "y".to_string()];
        ma.links = vec![b.to_str().unwrap().to_string()]; // direct link a -> b
        vault
            .graph
            .add_note(a.to_str().unwrap(), ma, &mut vault.arena);
        let snap = build_graph_snapshot(&vault, &root).unwrap();
        let note_idx = |suffix: &str| {
            snap.nodes
                .iter()
                .position(|n| !n.is_tag && n.path.ends_with(suffix))
        };
        let a_idx = note_idx("a.md").expect("a.md node present");
        let b_idx = note_idx("b.md").expect("b.md node present");
        let pair_w = snap
            .edges
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| (c[0], c[1]))
            .zip(&snap.edge_weights)
            .find(|((u, v), _)| {
                (*u == a_idx as u32 && *v == b_idx as u32)
                    || (*u == b_idx as u32 && *v == a_idx as u32)
            });
        let w = pair_w.map(|(_, wt)| *wt).unwrap_or(0.0);
        // One direct link + two shared tags = 3.
        assert_eq!(w, 3.0, "a<->b weight = links + shared tags");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn build_graph_snapshot_cluster_ids_separate_disconnected_notes() {
        let root = unique_temp_dir();
        let a = root.join("a.md");
        let b = root.join("b.md");
        fs::write(&a, "# A\n").unwrap();
        fs::write(&b, "# B\n").unwrap();
        let mut vault = Vault::new();
        let mut ma = FileMetadata::new();
        ma.tags = vec!["p".to_string()];
        vault
            .graph
            .add_note(a.to_str().unwrap(), ma, &mut vault.arena);
        let mut mb = FileMetadata::new();
        mb.tags = vec!["q".to_string()];
        vault
            .graph
            .add_note(b.to_str().unwrap(), mb, &mut vault.arena);
        let snap = build_graph_snapshot(&vault, &root).unwrap();
        let a_idx = snap
            .nodes
            .iter()
            .position(|n| !n.is_tag && n.path.ends_with("a.md"))
            .unwrap();
        let b_idx = snap
            .nodes
            .iter()
            .position(|n| !n.is_tag && n.path.ends_with("b.md"))
            .unwrap();
        // No link and no shared tag => distinct connected components.
        assert_ne!(
            snap.nodes[a_idx].cluster, snap.nodes[b_idx].cluster,
            "disconnected notes => distinct clusters"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_encode_graph_snapshot_binary() {
        let snap = GraphSnapshot {
            node_count: 2,
            nodes: vec![
                GraphNodeMeta {
                    path: "a.md".to_string(),
                    tags: vec!["tag1".to_string()],
                    is_attachment: false,
                    is_tag: false,
                    cluster: 1,
                    leaf_kind: Some(LeafKind::Markdown),
                },
                GraphNodeMeta {
                    path: "b.md".to_string(),
                    tags: vec![],
                    is_attachment: false,
                    is_tag: false,
                    cluster: 1,
                    leaf_kind: Some(LeafKind::Markdown),
                },
            ],
            edges: vec![0, 1],
            edge_weights: vec![1.5],
        };
        let bytes = encode_graph_snapshot_binary(&snap).unwrap();
        assert_eq!(&bytes[0..4], b"BGRP");
        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        assert_eq!(version, 1);
        let node_count = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        assert_eq!(node_count, 2);
        let edge_count = u32::from_le_bytes(bytes[12..16].try_into().unwrap());
        assert_eq!(edge_count, 1);
        let json_len = u32::from_le_bytes(bytes[16..20].try_into().unwrap()) as usize;
        let pad = u32::from_le_bytes(bytes[20..24].try_into().unwrap()) as usize;
        assert_eq!((json_len + pad) % 4, 0);

        let edges_offset = 24 + json_len + pad;
        let u0 = u32::from_le_bytes(bytes[edges_offset..edges_offset + 4].try_into().unwrap());
        let v0 = u32::from_le_bytes(
            bytes[edges_offset + 4..edges_offset + 8]
                .try_into()
                .unwrap(),
        );
        assert_eq!((u0, v0), (0, 1));

        let weights_offset = edges_offset + 8;
        let w0 = f32::from_le_bytes(
            bytes[weights_offset..weights_offset + 4]
                .try_into()
                .unwrap(),
        );
        assert_eq!(w0, 1.5);
    }
}
