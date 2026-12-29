use crate::arena::NodeId;
use crate::graph::NoteGraph;
use std::collections::HashMap;

/// Sparse graph reduced to the dense form the simulator needs.
#[derive(Debug, Clone)]
pub struct LayoutGraph {
    pub node_count: usize,
    /// Edges as dense index pairs `(u, v)`.
    pub edges: Vec<(u32, u32)>,
    /// Combined in+out degree per node (used as inertia mass).
    pub degree: Vec<u32>,
    /// Per-node kind: `0` = note, `1` = tag. Parallel to the dense node order.
    /// Lets the renderer style/filter tags and the local graph traverse through
    /// them.
    pub node_types: Vec<u8>,
}

impl LayoutGraph {
    /// Build the dense layout graph from a `NoteGraph`, collapsing the sparse
    /// arena ids into `0..n`. Nodes are the union of every note that has
    /// outgoing links and every note referenced as a link target (so dangling
    /// link targets appear as nodes, matching Obsidian with "existing files
    /// only" off) **plus every tag node** (notes link to the tags they carry,
    /// and nested tags link parent->child, so the tag tree is present). Edges are
    /// the forward links.
    pub fn from_note_graph(g: &NoteGraph) -> Self {
        let mut ids: Vec<NodeId> = g
            .iter_forward_links()
            .map(|(id, _)| id)
            .chain(g.iter_back_links().map(|(id, _)| id))
            .collect();
        ids.sort_unstable();
        ids.dedup();

        let mut degree = vec![0u32; ids.len()];
        let edge_capacity = g
            .iter_forward_links()
            .map(|(_, targets)| targets.len())
            .sum();
        let mut edges = Vec::with_capacity(edge_capacity);
        let max_id = ids.last().map_or(0, |id| id.as_u32() as usize);

        if !ids.is_empty() && max_id < ids.len().saturating_mul(4) {
            let mut remap = vec![u32::MAX; max_id + 1];
            for (dense_id, id) in ids.iter().enumerate() {
                remap[id.as_u32() as usize] = dense_id as u32;
            }
            for (src, targets) in g.iter_forward_links() {
                let u = remap[src.as_u32() as usize];
                for target in targets {
                    let Some(&v) = remap.get(target.as_u32() as usize) else {
                        continue;
                    };
                    if v != u32::MAX {
                        edges.push((u, v));
                        degree[u as usize] += 1;
                        degree[v as usize] += 1;
                    }
                }
            }
        } else {
            let remap: HashMap<NodeId, u32> = ids
                .iter()
                .enumerate()
                .map(|(i, id)| (*id, i as u32))
                .collect();
            for (src, targets) in g.iter_forward_links() {
                let Some(&u) = remap.get(&src) else {
                    continue;
                };
                for target in targets {
                    if let Some(&v) = remap.get(target) {
                        edges.push((u, v));
                        degree[u as usize] += 1;
                        degree[v as usize] += 1;
                    }
                }
            }
        }

        // Sort edges so layout seeding and link impulses are deterministic regardless of HashMap order.
        edges.sort_unstable();

        let node_types = ids
            .iter()
            .map(|id| if g.is_tag_node(*id) { 1 } else { 0 })
            .collect::<Vec<_>>();

        Self {
            node_count: ids.len(),
            edges,
            degree,
            node_types,
        }
    }

    pub fn new(
        node_count: usize,
        edges: Vec<(u32, u32)>,
        degree: Vec<u32>,
        node_types: Vec<u8>,
    ) -> Self {
        Self {
            node_count,
            edges,
            degree,
            node_types,
        }
    }
}
