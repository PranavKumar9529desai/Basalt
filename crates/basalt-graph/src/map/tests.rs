//! Deterministic coarse layout over the overview areas.

use super::*;

fn area(key: &str, count: u32) -> MapArea {
    MapArea {
        key: key.to_string(),
        label: key.to_string(),
        provenance: PROVENANCE_FOLDER,
        member_count: count,
        top_tags: Vec::new(),
        x: 0.0,
        y: 0.0,
        size: 0.0,
        landmark: 0.0,
    }
}

#[test]
fn coarse_layout_is_deterministic_finite_and_spreads_linked_areas() {
    let links = vec![
        MapAreaLink { a: 0, b: 1, weight: 5 },
        MapAreaLink { a: 1, b: 2, weight: 3 },
        MapAreaLink { a: 0, b: 2, weight: 1 },
    ];
    let mut first: Vec<MapArea> = ["a", "b", "c"]
        .iter()
        .enumerate()
        .map(|(i, k)| area(k, (i + 1) as u32 * 4))
        .collect();
    let mut second = first.clone();
    layout_map_areas(&mut first, &links);
    layout_map_areas(&mut second, &links);
    for (a, b) in first.iter().zip(&second) {
        assert_eq!(a.x.to_bits(), b.x.to_bits());
        assert_eq!(a.y.to_bits(), b.y.to_bits());
        assert!(a.x.is_finite() && a.y.is_finite());
    }
    let spread = first
        .iter()
        .enumerate()
        .flat_map(|(i, a)| {
            first[i + 1..]
                .iter()
                .map(move |b| (a.x - b.x).hypot(a.y - b.y))
        })
        .fold(0.0f32, f32::max);
    assert!(spread > 10.0, "areas collapsed into one point: {spread}");
}

#[test]
fn single_area_centers_at_origin() {
    let mut areas = vec![area("only", 3)];
    layout_map_areas(&mut areas, &[]);
    assert_eq!((areas[0].x, areas[0].y), (0.0, 0.0));
}
#[test]
fn folder_overview_partitions_leaves_into_areas_with_root_and_weighted_links() {
    let paths: Vec<String> = [
        "root.md",
        "work/a.md",
        "work/b.md",
        "work/proj/c.md",
        "home/d.md",
        "work/tag.md",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    let is_leaf = vec![true, true, true, true, true, false];
    let edges = vec![
        (0, 1), // root -> work
        (1, 2), // intra work
        (2, 3), // intra work
        (3, 4), // work -> home
        (4, 0), // home -> root
        (4, 3), // home -> work
        (5, 0), // tag node must be ignored
    ];
    let tags = vec![
        vec!["misc".to_string()],
        vec!["work".to_string()],
        vec![],
        vec!["work/proj".to_string()],
        vec!["home".to_string(), "work".to_string()],
        vec![],
    ];
    let overview = build_folder_overview(&paths, &is_leaf, &edges, &tags);
    assert_eq!(overview.visible_notes, 5);
    let keys: Vec<&str> = overview.areas.iter().map(|a| a.key.as_str()).collect();
    assert_eq!(keys, vec!["", "home", "work", "work/proj"]);
    let root = &overview.areas[0];
    let home = &overview.areas[1];
    let work = &overview.areas[2];
    let proj = &overview.areas[3];
    assert_eq!(root.label, "Root");
    assert_eq!(root.provenance, PROVENANCE_ROOT);
    assert_eq!(root.member_count, 1);
    assert_eq!(home.member_count, 1);
    assert_eq!(work.member_count, 2);
    assert_eq!(proj.member_count, 1);
    assert_eq!(work.top_tags.first().map(String::as_str), Some("work"));

    let weight = |a: u32, b: u32| {
        overview
            .links
            .iter()
            .find(|l| (l.a, l.b) == (a, b) || (l.a, l.b) == (b, a))
            .map_or(0, |l| l.weight)
    };
    let root_idx = 0u32;
    let home_idx = 1u32;
    let work_idx = 2u32;
    let proj_idx = 3u32;
    assert_eq!(weight(root_idx, work_idx), 1); // root->work
    assert_eq!(weight(home_idx, proj_idx), 2); // work/proj<->home
    assert_eq!(weight(root_idx, home_idx), 1); // home->root
    assert_eq!(weight(work_idx, proj_idx), 1); // work->work/proj
    assert_eq!(weight(home_idx, work_idx), 0); // no direct home<->work crossing
    assert!(overview.areas.iter().all(|a| a.size >= 10.0 && a.x.is_finite() && a.y.is_finite()));
}

#[test]
fn folder_overview_rolls_up_excess_areas_into_other() {
    let mut paths = Vec::new();
    for i in 0..320 {
        paths.push(format!("f{i:03}/note.md"));
    }
    let n = paths.len();
    let is_leaf = vec![true; n];
    let edges: Vec<(u32, u32)> = (0..n - 1).map(|i| (i as u32, (i + 1) as u32)).collect();
    let tags = vec![Vec::new(); n];
    let overview = build_folder_overview(&paths, &is_leaf, &edges, &tags);
    assert!(overview.areas.len() <= 300, "expected <=300 areas, got {}", overview.areas.len());
    assert!(overview.areas.iter().any(|a| a.provenance == PROVENANCE_OTHER && a.label.starts_with("Other (")));
    assert_eq!(overview.visible_notes as usize, n);
}

#[test]
fn folder_overview_ignores_non_leaf_nodes_entirely() {
    let paths = vec!["a/x.md".to_string(), "tag".to_string()];
    let overview = build_folder_overview(&paths, &[true, false], &[(0, 1)], &[vec![], vec![]]);
    assert_eq!(overview.areas.len(), 1);
    assert_eq!(overview.areas[0].member_count, 1);
    assert!(overview.links.is_empty());
}
