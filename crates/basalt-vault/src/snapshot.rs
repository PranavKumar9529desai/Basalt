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
    /// True for folder nodes — rendered as distinct shapes in the graph,
    /// click reveals in File Explorer.
    pub is_folder: bool,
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
            is_folder: false,
            cluster: 0,
            leaf_kind,
        });
        dense.insert(id, i as u32);
    }

    // Collect all unique folder paths from the note paths
    let folder_paths: Vec<String> = paths
        .iter()
        .flat_map(|p| {
            Path::new(p)
                .parent()
                .and_then(|parent| parent.strip_prefix(root).ok())
                .and_then(|p| p.to_str())
                .map(|s| s.trim_start_matches('/').to_string())
                .filter(|s| !s.is_empty())
        })
        .collect();
    // Also get intermediate parent folders
    let mut all_folders: std::collections::HashSet<String> = folder_paths.iter().cloned().collect();
    for p in &folder_paths {
        let mut current = Path::new(p);
        while let Some(parent) = current.parent() {
            if let Some(parent_str) = parent.strip_prefix(root).ok().and_then(|p| p.to_str()) {
                let ps = parent_str.trim_start_matches('/').to_string();
                if !ps.is_empty() {
                    all_folders.insert(ps);
                }
            } else {
                break;
            }
            current = parent;
        }
    }
    let mut folder_paths: Vec<String> = all_folders.into_iter().collect();
    folder_paths.sort();

    // Add folder nodes
    let folder_start_idx = nodes.len();
    let mut folder_dense: HashMap<String, u32> = HashMap::new();
    for (fi, fp) in folder_paths.iter().enumerate() {
        let idx = (folder_start_idx + fi) as u32;
        // Register folder in resolver so `[[folder]]` resolves
        resolver.insert(fp.to_lowercase(), idx);
        nodes.push(GraphNodeMeta {
            path: fp.clone(),
            tags: vec![],
            is_attachment: false,
            is_tag: false,
            is_folder: true,
            cluster: 0,
            leaf_kind: None,
        });
        folder_dense.insert(fp.clone(), idx);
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
                is_folder: false,
                cluster: 0,
                leaf_kind: None,
            });
        }
    }

    // Build edges
    let mut pair_counts: HashMap<u64, u32> = HashMap::new();
    
    // Note-to-note/tag edges (existing logic)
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

    // Folder hierarchy edges (parent -> child folders)
    for fp in &folder_paths {
        if let Some(parent) = Path::new(fp).parent() {
            if let Some(parent_str) = parent.strip_prefix(root).ok().and_then(|p| p.to_str()) {
                let parent_fp = parent_str.trim_start_matches('/').to_string();
                if !parent_fp.is_empty() && folder_dense.contains_key(&parent_fp) {
                    if let (Some(&u), Some(&v)) = (folder_dense.get(&parent_fp), folder_dense.get(fp)) {
                        let key = (u as u64) << 32 | (v as u64);
                        *pair_counts.entry(key).or_insert(0) += 10; // Strong spring for folder hierarchy
                    }
                }
            }
        }
    }

    // Folder -> note edges (note's immediate parent folder)
    for (i, p) in paths.iter().enumerate() {
        let note_idx = i as u32;
        if let Some(parent) = Path::new(p).parent() {
            if let Some(parent_str) = parent.strip_prefix(root).ok().and_then(|p| p.to_str()) {
                let parent_fp = parent_str.trim_start_matches('/').to_string();
                if !parent_fp.is_empty() && folder_dense.contains_key(&parent_fp) {
                    if let Some(&folder_idx) = folder_dense.get(&parent_fp) {
                        let key = (folder_idx as u64) << 32 | (note_idx as u64);
                        *pair_counts.entry(key).or_insert(0) += 5; // Medium spring for folder->note
                    }
                }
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

    let mut buf = Vec::with_capacity(24 + json_bytes.len() + edge_count as usize * 12);
    buf.extend_from_slice(b"BGRP");
    buf.extend_from_slice(&1u32.to_le_bytes());
    buf.extend_from_slice(&(snap.node_count).to_le_bytes());
    buf.extend_from_slice(&edge_count.to_le_bytes());
    buf.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    let pad_bytes = (4 - (json_bytes.len() % 4)) % 4;
    buf.extend_from_slice(&pad_bytes.to_le_bytes());
    buf.extend_from_slice(&json_bytes);
    buf.extend(std::iter::repeat(0u8).take(pad_bytes));
    for e in &snap.edges {
        buf.extend_from_slice(&e.to_le_bytes());
    }
    for w in &snap.edge_weights {
        buf.extend_from_slice(&w.to_le_bytes());
    }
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
fn cc_clusters(node_count: usize, edges: &[u32]) -> Vec<u32> {
    let mut parent: Vec<u32> = (0..node_count as u32).collect();
    for pair in edges.chunks(2) {
        let u = pair[0];
        let v = pair[1];
        let ru = cc_find(&mut parent, u);
        let rv = cc_find(&mut parent, v);
        if ru != rv {
            parent[rv as usize] = ru;
        }
    }
    let mut root_to_cluster = HashMap::new();
    let mut next_cluster = 0;
    let mut clusters = vec![0u32; node_count];
    for i in 0..node_count {
        let r = cc_find(&mut parent, i as u32);
        let cluster = *root_to_cluster.entry(r).or_insert_with(|| {
            let c = next_cluster;
            next_cluster += 1;
            c
        });
        clusters[i] = cluster;
    }
    clusters
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use basalt_types::FileMetadata;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_vault() -> (Vault, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let vault_path = dir.path().to_path_buf();
        let mut vault = Vault::new();

        // Helper to write a note
        let write_note = |vault: &mut Vault, rel: &str, content: &str| {
            let path = vault_path.join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, content).unwrap();
            vault.add_note(rel, content);
        };

        write_note(&mut vault, "a.md", "[[b]]");
        write_note(&mut vault, "b.md", "");
        write_note(&mut vault, "folder/c.md", "[[a]]");
        write_note(&mut vault, "folder/d.md", "");
        write_note(&mut vault, "folder/sub/e.md", "");
        write_note(&mut vault, "attach.png", "");

        (vault, vault_path)
    }

    #[test]
    fn test_build_graph_snapshot_includes_folders() {
        let (vault, vault_path) = make_vault();
        let snap = build_graph_snapshot(&vault, &vault_path).unwrap();
        
        // Should have notes + folders + tags
        let folder_nodes: Vec<_> = snap.nodes.iter().filter(|n| n.is_folder).collect();
        assert!(!folder_nodes.is_empty(), "should have folder nodes");
        
        // Check specific folders exist
        let folder_paths: std::collections::HashSet<_> = folder_nodes.iter().map(|n| n.path.as_str()).collect();
        assert!(folder_paths.contains("folder"), "should have 'folder'");
        assert!(folder_paths.contains("folder/sub"), "should have 'folder/sub'");
        
        // Folder nodes should have is_folder = true
        for n in &folder_nodes {
            assert!(n.is_folder, "folder node should have is_folder=true");
            assert!(!n.is_tag, "folder should not be is_tag");
            assert!(!n.is_attachment, "folder should not be attachment");
        }
    }

    #[test]
    fn test_encode_graph_snapshot_binary() {
        let snap = GraphSnapshot {
            node_count: 2,
            nodes: vec![
                GraphNodeMeta {
                    path: "a.md".to_string(),
                    tags: vec![],
                    is_attachment: false,
                    is_tag: false,
                    is_folder: false,
                    cluster: 0,
                    leaf_kind: Some(LeafKind::Markdown),
                },
                GraphNodeMeta {
                    path: "folder".to_string(),
                    tags: vec![],
                    is_attachment: false,
                    is_tag: false,
                    is_folder: true,
                    cluster: 0,
                    leaf_kind: None,
                },
            ],
            edges: vec![0, 1],
            edge_weights: vec![1.0],
        };
        let bytes = encode_graph_snapshot_binary(&snap).unwrap();
        assert_eq!(&bytes[0..4], b"BGRP");
        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        assert_eq!(version, 1);
        let node_count = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        assert_eq!(node_count, 2);
    }
}
