//! Folder-lens grouping, aggregate area links, and overview backbone selection.
//!
//! Every function here is deterministic: inputs are filtered leaf nodes plus
//! their directed edges, and all ordering is tie-broken by stable keys.

use std::collections::{BTreeMap, HashMap, HashSet};

use super::{
    MapArea, MapAreaLink, MapOverview, PROVENANCE_FOLDER, PROVENANCE_OTHER, PROVENANCE_ROOT,
};

const MIN_OVERVIEW_AREAS: usize = 20;
const MAX_OVERVIEW_AREAS: usize = 300;
const TOP_TAGS_PER_AREA: usize = 3;
const PER_AREA_BACKBONE_NEIGHBORS: usize = 3;

struct FolderAssignment {
    key: String,
    label: String,
    provenance: u8,
}

fn normalize_dir(path: &str) -> String {
    let path = path.replace('\\', "/");
    match path.rsplit_once('/') {
        Some((dir, _)) => dir.to_string(),
        None => String::new(),
    }
}

fn parent_key(key: &str) -> String {
    key.rsplit_once('/').map(|(p, _)| p.to_string()).unwrap_or_default()
}

fn assign_folder(path: &str, depth: usize) -> FolderAssignment {
    let dir = normalize_dir(path);
    if dir.is_empty() {
        return FolderAssignment {
            key: String::new(),
            label: "Root".to_string(),
            provenance: PROVENANCE_ROOT,
        };
    }
    let parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
    let take = depth.min(parts.len()).max(1);
    let key = parts[..take].join("/");
    let label = parts[take - 1].to_string();
    FolderAssignment {
        key,
        label,
        provenance: PROVENANCE_FOLDER,
    }
}

fn count_areas_at_depth(leaf_dirs: &[String], depth: usize) -> usize {
    let mut keys: HashSet<String> = HashSet::new();
    for dir in leaf_dirs {
        if dir.is_empty() {
            keys.insert(String::new());
            continue;
        }
        let parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
        let take = depth.min(parts.len()).max(1);
        keys.insert(parts[..take].join("/"));
    }
    keys.len()
}

fn choose_depth(leaf_dirs: &[String]) -> usize {
    let max_depth = leaf_dirs
        .iter()
        .map(|d| d.split('/').filter(|p| !p.is_empty()).count())
        .max()
        .unwrap_or(0)
        .max(1);
    let mut deepest_within_cap = 1usize;
    let mut depth = 1usize;
    while depth <= max_depth {
        let count = count_areas_at_depth(leaf_dirs, depth);
        if count > MAX_OVERVIEW_AREAS {
            break;
        }
        if count >= MIN_OVERVIEW_AREAS {
            return depth;
        }
        deepest_within_cap = depth;
        depth += 1;
    }
    deepest_within_cap
}

fn existing_other_groups(label: &str) -> usize {
    label
        .strip_prefix("Other (")
        .and_then(|s| s.strip_suffix(')'))
        .and_then(|s| s.parse().ok())
        .unwrap_or(1)
}

fn roll_up_excess_areas(areas: &mut Vec<MapArea>, members: &mut Vec<Vec<u32>>) {
    while areas.len() > MAX_OVERVIEW_AREAS {
        let excess = areas.len() - MAX_OVERVIEW_AREAS;
        let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        for (idx, area) in areas.iter().enumerate() {
            groups.entry(parent_key(&area.key)).or_default().push(idx);
        }
        let chosen = groups
            .into_iter()
            .filter(|(_, list)| list.len() >= 2)
            .max_by(|(pa, a), (pb, b)| a.len().cmp(&b.len()).then_with(|| pb.cmp(pa)));
        let Some((parent, indices)) = chosen else {
            break;
        };
        let other_key = if parent.is_empty() {
            "__other__".to_string()
        } else {
            format!("{parent}/__other__")
        };
        let existing_other = indices
            .iter()
            .copied()
            .find(|&i| areas[i].provenance == PROVENANCE_OTHER);
        let mut candidates: Vec<usize> = indices
            .iter()
            .copied()
            .filter(|&i| Some(i) != existing_other)
            .collect();
        candidates.sort_by(|&a, &b| {
            members[a]
                .len()
                .cmp(&members[b].len())
                .then_with(|| areas[a].key.cmp(&areas[b].key))
        });
        let merged: Vec<usize> = if let Some(other_idx) = existing_other {
            let merge_count = excess.min(candidates.len()).max(1);
            let merged: Vec<usize> = candidates.into_iter().take(merge_count).collect();
            let mut notes = std::mem::take(&mut members[other_idx]);
            let mut groups_count = existing_other_groups(&areas[other_idx].label);
            for &idx in &merged {
                notes.append(&mut members[idx]);
                groups_count += 1;
            }
            areas[other_idx].member_count = notes.len() as u32;
            areas[other_idx].label = format!("Other ({groups_count})");
            members[other_idx] = notes;
            merged
        } else {
            let merge_count = (excess + 1).min(candidates.len()).max(2);
            candidates.into_iter().take(merge_count).collect()
        };
        if existing_other.is_none() {
            let mut notes = Vec::new();
            for &idx in &merged {
                notes.append(&mut members[idx]);
            }
            let first = merged[0];
            areas[first] = MapArea {
                key: other_key,
                label: format!("Other ({})", merged.len()),
                provenance: PROVENANCE_OTHER,
                member_count: notes.len() as u32,
                top_tags: Vec::new(),
                x: 0.0,
                y: 0.0,
                size: 0.0,
                landmark: 0.0,
            };
            members[first] = notes;
            for &idx in merged.iter().skip(1).rev() {
                areas.remove(idx);
                members.remove(idx);
            }
        } else {
            for &idx in merged.iter().rev() {
                areas.remove(idx);
                members.remove(idx);
            }
        }
    }
}

fn top_tags_for_members(members: &[u32], tags: &[Vec<String>]) -> Vec<String> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for &idx in members {
        if let Some(list) = tags.get(idx as usize) {
            for tag in list {
                *counts.entry(tag.as_str()).or_insert(0) += 1;
            }
        }
    }
    let mut scored: Vec<(&str, usize)> = counts.into_iter().collect();
    scored.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
    scored
        .into_iter()
        .take(TOP_TAGS_PER_AREA)
        .map(|(tag, _)| tag.to_string())
        .collect()
}

fn select_backbone_links(areas: usize, all_links: &[MapAreaLink]) -> Vec<MapAreaLink> {
    if areas == 0 || all_links.is_empty() {
        return Vec::new();
    }
    let cap = (areas * 2).max(1).min(all_links.len());
    let mut selected: HashSet<usize> = HashSet::new();
    let mut incident: Vec<Vec<usize>> = vec![Vec::new(); areas];
    for (idx, link) in all_links.iter().enumerate() {
        incident[link.a as usize].push(idx);
        incident[link.b as usize].push(idx);
    }
    for list in incident.iter_mut() {
        list.sort_by(|&x, &y| {
            let lx = &all_links[x];
            let ly = &all_links[y];
            ly.weight
                .cmp(&lx.weight)
                .then_with(|| lx.a.cmp(&ly.a))
                .then_with(|| lx.b.cmp(&ly.b))
        });
    }
    for list in &incident {
        for &idx in list.iter().take(PER_AREA_BACKBONE_NEIGHBORS) {
            selected.insert(idx);
        }
    }
    if selected.len() > cap {
        let mut ranked: Vec<usize> = selected.into_iter().collect();
        ranked.sort_by(|&x, &y| {
            let lx = &all_links[x];
            let ly = &all_links[y];
            ly.weight
                .cmp(&lx.weight)
                .then_with(|| lx.a.cmp(&ly.a))
                .then_with(|| lx.b.cmp(&ly.b))
        });
        ranked.truncate(cap);
        selected = ranked.into_iter().collect();
    } else {
        let mut remaining: Vec<usize> = (0..all_links.len())
            .filter(|idx| !selected.contains(idx))
            .collect();
        remaining.sort_by(|&x, &y| {
            let lx = &all_links[x];
            let ly = &all_links[y];
            ly.weight
                .cmp(&lx.weight)
                .then_with(|| lx.a.cmp(&ly.a))
                .then_with(|| lx.b.cmp(&ly.b))
        });
        for idx in remaining {
            if selected.len() >= cap {
                break;
            }
            selected.insert(idx);
        }
    }
    let mut out: Vec<MapAreaLink> = selected
        .into_iter()
        .map(|idx| all_links[idx].clone())
        .collect();
    out.sort_by(|a, b| {
        b.weight
            .cmp(&a.weight)
            .then_with(|| a.a.cmp(&b.a))
            .then_with(|| a.b.cmp(&b.b))
    });
    out
}

/// Build the Folder-lens area hierarchy, aggregate links, and overview backbone.
pub fn build_folder_overview(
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
    let leaf_dirs: Vec<String> = leaf_nodes
        .iter()
        .map(|&i| normalize_dir(&paths[i as usize]))
        .collect();
    let depth = choose_depth(&leaf_dirs);

    let mut area_map: BTreeMap<String, (u8, String, Vec<u32>)> = BTreeMap::new();
    for &node_idx in &leaf_nodes {
        let assigned = assign_folder(&paths[node_idx as usize], depth);
        area_map
            .entry(assigned.key)
            .or_insert_with(|| (assigned.provenance, assigned.label, Vec::new()))
            .2
            .push(node_idx);
    }

    let mut areas: Vec<MapArea> = Vec::with_capacity(area_map.len());
    let mut members: Vec<Vec<u32>> = Vec::with_capacity(area_map.len());
    for (key, (provenance, label, note_indices)) in area_map {
        areas.push(MapArea {
            key,
            label,
            provenance,
            member_count: note_indices.len() as u32,
            top_tags: Vec::new(),
            x: 0.0,
            y: 0.0,
            size: 0.0,
            landmark: 0.0,
        });
        members.push(note_indices);
    }
    roll_up_excess_areas(&mut areas, &mut members);

    let mut area_of_node: HashMap<u32, u32> = HashMap::new();
    for (area_idx, notes) in members.iter().enumerate() {
        for &node in notes {
            area_of_node.insert(node, area_idx as u32);
        }
    }

    let mut link_weights: HashMap<(u32, u32), u32> = HashMap::new();
    for &(u, v) in directed_edges {
        let (Some(&au), Some(&av)) = (area_of_node.get(&u), area_of_node.get(&v)) else {
            continue;
        };
        if au == av {
            continue;
        }
        let (a, b) = if au < av { (au, av) } else { (av, au) };
        *link_weights.entry((a, b)).or_insert(0) += 1;
    }
    let mut all_links: Vec<MapAreaLink> = link_weights
        .into_iter()
        .map(|((a, b), weight)| MapAreaLink { a, b, weight })
        .collect();
    all_links.sort_by(|x, y| {
        y.weight
            .cmp(&x.weight)
            .then_with(|| x.a.cmp(&y.a))
            .then_with(|| x.b.cmp(&y.b))
    });
    let backbone = select_backbone_links(areas.len(), &all_links);
    for (idx, area) in areas.iter_mut().enumerate() {
        area.top_tags = top_tags_for_members(&members[idx], tags);
        area.member_count = members[idx].len() as u32;
    }
    super::finalize_overview(areas, backbone, &all_links, leaf_nodes.len() as u32)
}
