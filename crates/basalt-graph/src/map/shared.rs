//! Shared helpers for graph map lenses: shared tag terms, weighted area links,
//! and overview backbone selection.

use std::collections::{HashMap, HashSet};

use super::MapAreaLink;

const TOP_TAGS_PER_AREA: usize = 3;
const PER_AREA_BACKBONE_NEIGHBORS: usize = 3;

pub(crate) fn top_tags_for_members(members: &[u32], tags: &[Vec<String>]) -> Vec<String> {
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

/// Aggregate directed note-to-note crossing references across area memberships.
/// A node may belong to several areas (overlapping Tag memberships); each
/// directed reference contributes once to every distinct unordered area pair
/// formed by endpoint memberships.
pub(crate) fn links_from_memberships(
    members: &[Vec<u32>],
    directed_edges: &[(u32, u32)],
) -> Vec<MapAreaLink> {
    let mut areas_of_node: HashMap<u32, Vec<u32>> = HashMap::new();
    for (area_idx, notes) in members.iter().enumerate() {
        for &node in notes {
            areas_of_node
                .entry(node)
                .or_default()
                .push(area_idx as u32);
        }
    }
    let mut weights: HashMap<(u32, u32), u32> = HashMap::new();
    for &(u, v) in directed_edges {
        let (Some(au), Some(av)) = (areas_of_node.get(&u), areas_of_node.get(&v)) else {
            continue;
        };
        if au.len() == 1 && av.len() == 1 {
            let (a, b) = (au[0], av[0]);
            if a == b {
                continue;
            }
            let pair = if a < b { (a, b) } else { (b, a) };
            *weights.entry(pair).or_insert(0) += 1;
            continue;
        }
        let mut pairs: Vec<(u32, u32)> = Vec::with_capacity(au.len() * av.len());
        for &a in au {
            for &b in av {
                if a == b {
                    continue;
                }
                pairs.push(if a < b { (a, b) } else { (b, a) });
            }
        }
        pairs.sort_unstable();
        pairs.dedup();
        for pair in pairs {
            *weights.entry(pair).or_insert(0) += 1;
        }
    }
    let mut links: Vec<MapAreaLink> = weights
        .into_iter()
        .map(|((a, b), weight)| MapAreaLink { a, b, weight })
        .collect();
    links.sort_by(|x, y| {
        y.weight
            .cmp(&x.weight)
            .then_with(|| x.a.cmp(&y.a))
            .then_with(|| x.b.cmp(&y.b))
    });
    links
}

pub(crate) fn select_backbone_links(areas: usize, all_links: &[MapAreaLink]) -> Vec<MapAreaLink> {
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
