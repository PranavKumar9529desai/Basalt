//! Tags-lens hierarchy: slash-separated tag areas with overlapping ancestor
//! memberships, an explicit `Untagged` aggregate, and truthful crossing-link
//! attribution across every endpoint membership pair.

use std::collections::{BTreeMap, HashSet};

use super::shared::{links_from_memberships, select_backbone_links, top_tags_for_members};
use super::{MapArea, MapOverview, PROVENANCE_OTHER, PROVENANCE_TAG, PROVENANCE_UNTAGGED};

const TARGET_MIN_AREAS: usize = 20;
const MAX_AREAS: usize = 300;

fn tag_prefixes(tag: &str) -> Vec<String> {
    let cleaned = tag.trim().trim_start_matches('#');
    let mut out = Vec::new();
    let mut current = String::new();
    for part in cleaned.split('/').filter(|p| !p.is_empty()) {
        if !current.is_empty() {
            current.push('/');
        }
        current.push_str(part);
        out.push(current.clone());
    }
    out
}

fn chosen_tag_depth(prefix_depths: &BTreeMap<String, usize>, untagged: usize) -> usize {
    let max_depth = prefix_depths.values().copied().max().unwrap_or(0).max(1);
    let mut best = 1usize;
    for depth in 1..=max_depth {
        let count = prefix_depths
            .values()
            .filter(|&&d| d <= depth)
            .count()
            + untagged;
        if count > MAX_AREAS {
            break;
        }
        best = depth;
        if count >= TARGET_MIN_AREAS {
            break;
        }
    }
    best
}

struct AreaDraft {
    key: String,
    label: String,
    provenance: u8,
    members: Vec<u32>,
}

fn roll_up_tag_areas(areas: &mut Vec<AreaDraft>) {
    if areas.len() <= MAX_AREAS {
        return;
    }
    let untagged_count = usize::from(
        areas
            .iter()
            .any(|a| a.provenance == PROVENANCE_UNTAGGED),
    );
    let keep_tag_areas = MAX_AREAS.saturating_sub(untagged_count + 1);
    let mut ranked: Vec<usize> = areas
        .iter()
        .enumerate()
        .filter(|(_, a)| a.provenance == PROVENANCE_TAG)
        .map(|(i, _)| i)
        .collect();
    ranked.sort_by(|&a, &b| {
        areas[b]
            .members
            .len()
            .cmp(&areas[a].members.len())
            .then_with(|| areas[a].key.cmp(&areas[b].key))
    });
    if ranked.len() <= keep_tag_areas {
        return;
    }
    let kept: HashSet<usize> = ranked.into_iter().take(keep_tag_areas).collect();
    let mut rolled_members: Vec<u32> = Vec::new();
    let mut rolled_count = 0usize;
    let mut next: Vec<AreaDraft> = Vec::with_capacity(MAX_AREAS);
    for (idx, area) in areas.drain(..).enumerate() {
        if area.provenance == PROVENANCE_TAG && !kept.contains(&idx) {
            rolled_members.extend(area.members);
            rolled_count += 1;
        } else {
            next.push(area);
        }
    }
    rolled_members.sort_unstable();
    rolled_members.dedup();
    if rolled_count > 0 {
        next.push(AreaDraft {
            key: "__other_tags__".to_string(),
            label: format!("Other ({rolled_count})"),
            provenance: PROVENANCE_OTHER,
            members: rolled_members,
        });
    }
    *areas = next;
}

/// Build the Tags-lens overview grouping visible leaves by slash-separated tags.
pub fn build_tag_overview(
    _paths: &[String],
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
    let mut prefix_depths: BTreeMap<String, usize> = BTreeMap::new();
    let mut prefix_members: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    let mut untagged_nodes: Vec<u32> = Vec::new();

    for &node in &leaf_nodes {
        let mut prefixes: HashSet<String> = HashSet::new();
        for tag in tags.get(node as usize).map(Vec::as_slice).unwrap_or(&[]) {
            for prefix in tag_prefixes(tag) {
                prefixes.insert(prefix);
            }
        }
        if prefixes.is_empty() {
            untagged_nodes.push(node);
            continue;
        }
        for prefix in prefixes {
            let depth = prefix.split('/').count();
            prefix_depths
                .entry(prefix.clone())
                .and_modify(|d| *d = (*d).min(depth))
                .or_insert(depth);
            prefix_members.entry(prefix).or_default().push(node);
        }
    }

    let depth = chosen_tag_depth(
        &prefix_depths,
        usize::from(!untagged_nodes.is_empty()),
    );
    let mut drafts: Vec<AreaDraft> = Vec::new();
    for (key, members) in prefix_members {
        if key.split('/').count() > depth {
            continue;
        }
        drafts.push(AreaDraft {
            label: format!("#{key}"),
            key,
            provenance: PROVENANCE_TAG,
            members,
        });
    }
    if !untagged_nodes.is_empty() {
        drafts.push(AreaDraft {
            key: "__untagged__".to_string(),
            label: "Untagged".to_string(),
            provenance: PROVENANCE_UNTAGGED,
            members: untagged_nodes,
        });
    }
    roll_up_tag_areas(&mut drafts);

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
