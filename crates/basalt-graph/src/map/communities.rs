//! Communities lens: deterministic recursive Louvain grouping (<=500 notes,
//! depth <=4), evidence-based labels with `Community N` fallback, and explicit
//! `derived` provenance for every area.

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::graph_layout::detect_communities;

use super::shared::{links_from_memberships, select_backbone_links, top_tags_for_members};
use super::{MapArea, MapOverview, PROVENANCE_DERIVED};

const MAX_COMMUNITY_SIZE: usize = 500;
const MAX_COMMUNITY_DEPTH: usize = 4;
const MAX_AREAS: usize = 300;

const TITLE_STOPWORDS: &[&str] = &[
    "the", "and", "for", "with", "from", "this", "that", "into", "about", "note", "notes",
    "untitled", "index", "moc", "todo", "readme",
];

fn chunk_members(mut members: Vec<u32>) -> Vec<Vec<u32>> {
    members.sort_unstable();
    members
        .chunks(MAX_COMMUNITY_SIZE)
        .map(<[u32]>::to_vec)
        .collect()
}

fn build_leaf_neighbors(
    leaf_nodes: &[u32],
    directed_edges: &[(u32, u32)],
) -> HashMap<u32, Vec<u32>> {
    let leaf_set: HashSet<u32> = leaf_nodes.iter().copied().collect();
    let mut neighbors: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(u, v) in directed_edges {
        if u == v || !leaf_set.contains(&u) || !leaf_set.contains(&v) {
            continue;
        }
        neighbors.entry(u).or_default().push(v);
        neighbors.entry(v).or_default().push(u);
    }
    for list in neighbors.values_mut() {
        list.sort_unstable();
        list.dedup();
    }
    neighbors
}

fn louvain_groups(
    members: &[u32],
    neighbors: &HashMap<u32, Vec<u32>>,
) -> Vec<Vec<u32>> {
    let k = members.len();
    if k == 0 {
        return Vec::new();
    }
    let mut local: HashMap<u32, u32> = HashMap::with_capacity(k);
    for (i, &node) in members.iter().enumerate() {
        local.insert(node, i as u32);
    }
    let mut edges: Vec<(u32, u32)> = Vec::new();
    for (i, &node) in members.iter().enumerate() {
        if let Some(list) = neighbors.get(&node) {
            for &other in list {
                if let Some(&j) = local.get(&other) {
                    if i < j as usize {
                        edges.push((i as u32, j));
                    }
                }
            }
        }
    }
    edges.sort_unstable();
    edges.dedup();
    if edges.is_empty() {
        return chunk_members(members.to_vec());
    }
    let labels = detect_communities(k, &edges).labels;
    let mut grouped: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for (i, &node) in members.iter().enumerate() {
        grouped
            .entry(labels.get(i).copied().unwrap_or(0))
            .or_default()
            .push(node);
    }
    let degree = |node: u32, local: &HashMap<u32, u32>| -> bool {
        let idx = local[&node];
        edges.iter().any(|&(a, b)| a == idx || b == idx)
    };
    let mut singles = Vec::new();
    let mut out = Vec::new();
    for (_, mut group) in grouped {
        group.sort_unstable();
        if group.len() == 1 && !degree(group[0], &local) {
            singles.push(group[0]);
        } else {
            out.push(group);
        }
    }
    if !singles.is_empty() {
        out.extend(chunk_members(singles));
    }
    out.sort_by_key(|group| group.first().copied().unwrap_or(u32::MAX));
    out
}

fn split_recursive(
    members: Vec<u32>,
    depth: usize,
    neighbors: &HashMap<u32, Vec<u32>>,
    out: &mut Vec<Vec<u32>>,
    force_louvain: bool,
) {
    let should_split = depth < MAX_COMMUNITY_DEPTH
        && members.len() > 1
        && (force_louvain || members.len() > MAX_COMMUNITY_SIZE);
    if !should_split {
        if members.len() > MAX_COMMUNITY_SIZE {
            out.extend(chunk_members(members));
        } else {
            out.push(members);
        }
        return;
    }
    let groups = louvain_groups(&members, neighbors);
    if groups.len() <= 1 {
        if members.len() > MAX_COMMUNITY_SIZE {
            out.extend(chunk_members(members));
        } else {
            out.push(members);
        }
        return;
    }
    for group in groups {
        if group.len() > MAX_COMMUNITY_SIZE && depth + 1 >= MAX_COMMUNITY_DEPTH {
            out.extend(chunk_members(group));
        } else {
            split_recursive(group, depth + 1, neighbors, out, false);
        }
    }
}

fn title_tokens(path: &str) -> Vec<String> {
    let file = path.rsplit('/').next().unwrap_or(path);
    let stem = file.strip_suffix(".md").unwrap_or(file);
    stem.split(|c: char| !c.is_alphanumeric())
        .map(|word| word.to_lowercase())
        .filter(|word| word.len() >= 3 && !TITLE_STOPWORDS.contains(&word.as_str()))
        .collect()
}

fn evidence_label(
    members: &[u32],
    paths: &[String],
    tags: &[Vec<String>],
    fallback_index: usize,
) -> String {
    let mut folder_counts: HashMap<String, usize> = HashMap::new();
    let mut tag_counts: HashMap<String, usize> = HashMap::new();
    let mut word_counts: HashMap<String, usize> = HashMap::new();
    for &node in members {
        let path = paths
            .get(node as usize)
            .map(String::as_str)
            .unwrap_or("");
        if let Some((dir, _)) = path.rsplit_once('/') {
            let folder = dir.rsplit('/').next().unwrap_or(dir);
            if !folder.is_empty() {
                *folder_counts.entry(folder.to_string()).or_insert(0) += 1;
            }
        }
        for tag in tags.get(node as usize).map(Vec::as_slice).unwrap_or(&[]) {
            let cleaned = tag.trim().trim_start_matches('#');
            if !cleaned.is_empty() {
                *tag_counts.entry(cleaned.to_string()).or_insert(0) += 1;
            }
        }
        for token in title_tokens(path) {
            *word_counts.entry(token).or_insert(0) += 1;
        }
    }
    let mut evidence: Vec<(usize, u8, String)> = Vec::new();
    for (name, count) in folder_counts {
        evidence.push((count, 0, name));
    }
    for (name, count) in tag_counts {
        evidence.push((count, 1, name));
    }
    evidence.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.cmp(&b.1))
            .then_with(|| a.2.cmp(&b.2))
    });
    if let Some((_, _, name)) = evidence.into_iter().next() {
        return name;
    }
    let mut words: Vec<(String, usize)> = word_counts.into_iter().collect();
    words.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    if let Some((word, _)) = words.into_iter().next() {
        return word;
    }
    format!("Community {}", fallback_index + 1)
}

struct Draft {
    key: String,
    label: String,
    provenance: u8,
    members: Vec<u32>,
}

fn roll_up_communities(drafts: &mut Vec<Draft>) {
    if drafts.len() <= MAX_AREAS {
        return;
    }
    let mut ranked: Vec<usize> = (0..drafts.len()).collect();
    ranked.sort_by(|&a, &b| {
        drafts[b]
            .members
            .len()
            .cmp(&drafts[a].members.len())
            .then_with(|| drafts[a].key.cmp(&drafts[b].key))
    });
    let keep: HashSet<usize> = ranked.into_iter().take(MAX_AREAS - 1).collect();
    let mut rolled: Vec<u32> = Vec::new();
    let mut rolled_groups = 0usize;
    let mut next = Vec::with_capacity(MAX_AREAS);
    for (idx, draft) in drafts.drain(..).enumerate() {
        if keep.contains(&idx) {
            next.push(draft);
        } else {
            rolled.extend(draft.members);
            rolled_groups += 1;
        }
    }
    rolled.sort_unstable();
    if rolled_groups > 0 {
        next.push(Draft {
            key: "__other_communities__".to_string(),
            label: format!("Other ({rolled_groups})"),
            provenance: PROVENANCE_DERIVED,
            members: rolled,
        });
    }
    *drafts = next;
}

/// Build the Communities-lens overview from deterministic recursive Louvain groups.
pub fn build_community_overview(
    paths: &[String],
    is_leaf: &[bool],
    directed_edges: &[(u32, u32)],
    tags: &[Vec<String>],
) -> MapOverview {
    let leaf_nodes: Vec<u32> = is_leaf
        .iter()
        .enumerate()
        .filter_map(|(i, &leaf)| leaf.then_some(i as u32))
        .collect();
    if leaf_nodes.is_empty() {
        return MapOverview::default();
    }
    let neighbors = build_leaf_neighbors(&leaf_nodes, directed_edges);
    let mut groups = Vec::new();
    split_recursive(leaf_nodes.clone(), 0, &neighbors, &mut groups, true);
    groups.sort_by(|a, b| {
        a.first()
            .copied()
            .unwrap_or(u32::MAX)
            .cmp(&b.first().copied().unwrap_or(u32::MAX))
    });
    let mut drafts = Vec::with_capacity(groups.len());
    for (idx, members) in groups.into_iter().enumerate() {
        let label = evidence_label(&members, paths, tags, idx);
        drafts.push(Draft {
            key: format!("community/{idx}"),
            label,
            provenance: PROVENANCE_DERIVED,
            members,
        });
    }
    roll_up_communities(&mut drafts);
    let mut areas = Vec::with_capacity(drafts.len());
    let mut members = Vec::with_capacity(drafts.len());
    for draft in drafts {
        areas.push(MapArea {
            key: draft.key,
            label: draft.label,
            provenance: draft.provenance,
            member_count: draft.members.len() as u32,
            top_tags: Vec::new(),
            x: 0.0,
            y: 0.0,
            size: 0.0,
            landmark: 0.0,
        });
        members.push(draft.members);
    }
    for (idx, area) in areas.iter_mut().enumerate() {
        area.top_tags = top_tags_for_members(&members[idx], tags);
    }
    let all_links = links_from_memberships(&members, directed_edges);
    let backbone = select_backbone_links(areas.len(), &all_links);
    super::finalize_overview(areas, backbone, &all_links, leaf_nodes.len() as u32)
}
