//! Lensed graph map: area hierarchy, aggregate links, and deterministic coarse layout.

mod communities;
mod folders;
mod layout;
mod shared;
mod tags;

#[cfg(test)]
mod tests;

pub use communities::build_community_overview;
pub use folders::build_folder_overview;
pub use layout::layout_map_areas;
pub use tags::build_tag_overview;

/// Folder lens provenance: the area is a real folder path.
pub const PROVENANCE_FOLDER: u8 = 0;
/// Folder lens provenance: the explicit root-level notes area.
pub const PROVENANCE_ROOT: u8 = 1;
/// Folder lens provenance: an explicit rolled-up `Other (n)` aggregate.
pub const PROVENANCE_OTHER: u8 = 2;
/// Community lens provenance: derived grouping.
pub const PROVENANCE_DERIVED: u8 = 3;
/// Tags lens provenance: the area is a tags-tree prefix.
pub const PROVENANCE_TAG: u8 = 4;
/// Tags lens provenance: explicit untagged-notes aggregate.
pub const PROVENANCE_UNTAGGED: u8 = 5;

#[derive(Debug, Clone, PartialEq)]
pub struct MapArea {
    pub key: String,
    pub label: String,
    pub provenance: u8,
    pub member_count: u32,
    pub top_tags: Vec<String>,
    pub x: f32,
    pub y: f32,
    pub size: f32,
    pub landmark: f32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapAreaLink {
    pub a: u32,
    pub b: u32,
    pub weight: u32,
}

#[derive(Debug, Clone, Default)]
pub struct MapOverview {
    pub areas: Vec<MapArea>,
    /// Backbone links drawn at overview (already capped and weighted).
    pub links: Vec<MapAreaLink>,
    /// Visible leaf notes represented by the areas.
    pub visible_notes: u32,
}

/// Fill glyph size/landmark metrics from member count and aggregate link degree,
/// then run the deterministic coarse layout over the overview backbone.
pub(crate) fn finalize_overview(
    mut areas: Vec<MapArea>,
    links: Vec<MapAreaLink>,
    all_links: &[MapAreaLink],
    visible_notes: u32,
) -> MapOverview {
    let mut weighted_degree = vec![0u32; areas.len()];
    for link in all_links {
        weighted_degree[link.a as usize] += link.weight;
        weighted_degree[link.b as usize] += link.weight;
    }
    for (idx, area) in areas.iter_mut().enumerate() {
        let members = area.member_count as f32;
        let degree = weighted_degree[idx] as f32;
        area.size = (10.0 + 2.2 * members.sqrt() + 1.6 * degree.sqrt()).clamp(10.0, 34.0);
        area.landmark = members + 0.5 * degree;
    }
    layout_map_areas(&mut areas, &links);
    MapOverview {
        areas,
        links,
        visible_notes,
    }
}
