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
#[test]
fn tag_overview_supports_ancestor_overlap_untagged_and_membership_links() {
    let paths: Vec<String> = ["a.md", "b.md", "c.md", "d.md"]
        .into_iter()
        .map(String::from)
        .collect();
    let is_leaf = vec![true, true, true, true];
    let tags = vec![
        vec!["work".to_string(), "work/proj".to_string()],
        vec!["work".to_string()],
        vec!["home".to_string()],
        vec![],
    ];
    let edges = vec![(0, 2), (2, 0), (0, 1), (1, 2)];
    let overview = build_tag_overview(&paths, &is_leaf, &edges, &tags);
    let keys: Vec<&str> = overview.areas.iter().map(|a| a.key.as_str()).collect();
    assert_eq!(keys, vec!["home", "work", "work/proj", "__untagged__"]);
    let by_key = |key: &str| {
        overview
            .areas
            .iter()
            .find(|a| a.key == key)
            .unwrap_or_else(|| panic!("missing area {key}"))
    };
    assert_eq!(by_key("work").member_count, 2);
    assert_eq!(by_key("work/proj").member_count, 1);
    assert_eq!(by_key("home").member_count, 1);
    assert_eq!(by_key("__untagged__").member_count, 1);
    assert_eq!(by_key("work").label, "#work");
    assert_eq!(by_key("__untagged__").label, "Untagged");
    let weight = |a: u32, b: u32| {
        overview
            .links
            .iter()
            .find(|l| (l.a, l.b) == (a, b) || (l.a, l.b) == (b, a))
            .map_or(0, |l| l.weight)
    };
    let idx = |key: &str| {
        overview
            .areas
            .iter()
            .position(|a| a.key == key)
            .expect("area index") as u32
    };
    // a<->c contributes to (work,home) twice and (work/proj,home) twice.
    assert_eq!(weight(idx("work"), idx("home")), 3);
    assert_eq!(weight(idx("work/proj"), idx("home")), 2);
    assert_eq!(weight(idx("work"), idx("work/proj")), 1);
    assert_eq!(overview.visible_notes, 4);
}

#[test]
fn tag_overview_rolls_up_excess_top_level_tags() {
    let n = 320usize;
    let paths: Vec<String> = (0..n).map(|i| format!("n{i}.md")).collect();
    let is_leaf = vec![true; n];
    let tags: Vec<Vec<String>> = (0..n).map(|i| vec![format!("tag{i:03}")]).collect();
    let overview = build_tag_overview(&paths, &is_leaf, &[], &tags);
    assert_eq!(overview.areas.len(), 300);
    let other = overview
        .areas
        .iter()
        .find(|a| a.provenance == PROVENANCE_OTHER)
        .expect("rolled-up other area");
    assert_eq!(other.key, "__other_tags__");
    assert_eq!(other.label, "Other (21)");
    assert_eq!(other.member_count, 21);
}

#[test]
fn community_overview_recovers_planted_cliques_with_derived_evidence_labels() {
    let mut paths = Vec::new();
    let mut edges = Vec::new();
    for c in 0..4usize {
        for i in 0..20usize {
            paths.push(format!("cluster{c}/note{i}.md"));
        }
        for i in 0..20usize {
            for j in (i + 1)..20usize {
                let a = (c * 20 + i) as u32;
                let b = (c * 20 + j) as u32;
                edges.push((a, b));
                edges.push((b, a));
            }
        }
    }
    let n = paths.len();
    let tags = vec![Vec::new(); n];
    let overview = build_community_overview(&paths, &vec![true; n], &edges, &tags);
    assert_eq!(overview.areas.len(), 4);
    assert_eq!(overview.visible_notes as usize, n);
    let mut labels: Vec<&str> = overview.areas.iter().map(|a| a.label.as_str()).collect();
    labels.sort_unstable();
    assert_eq!(labels, vec!["cluster0", "cluster1", "cluster2", "cluster3"]);
    assert!(overview
        .areas
        .iter()
        .all(|a| a.provenance == PROVENANCE_DERIVED && a.member_count == 20));
}

#[test]
fn community_overview_falls_back_to_community_label_and_respects_size_cap() {
    let paths: Vec<String> = vec!["a.md".to_string(), "b.md".to_string()];
    let overview = build_community_overview(
        &paths,
        &[true, true],
        &[(0, 1), (1, 0)],
        &[vec![], vec![]],
    );
    assert_eq!(overview.areas.len(), 1);
    assert_eq!(overview.areas[0].label, "Community 1");
    assert_eq!(overview.areas[0].provenance, PROVENANCE_DERIVED);

    let n = 1_200usize;
    let paths: Vec<String> = (0..n).map(|i| format!("n{i:04}.md")).collect();
    let mut edges = Vec::new();
    for i in 0..600usize {
        edges.push((i as u32, ((i + 1) % 600) as u32));
        edges.push((((i + 1) % 600) as u32, i as u32));
        edges.push(((i + 600) as u32, ((i + 1) % 600 + 600) as u32));
        edges.push((((i + 1) % 600 + 600) as u32, (i + 600) as u32));
    }
    let overview = build_community_overview(&paths, &vec![true; n], &edges, &vec![Vec::new(); n]);
    assert!(overview.areas.len() >= 4);
    assert!(
        overview.areas.iter().all(|a| a.member_count <= 500),
        "community cap violated: {:?}",
        overview.areas.iter().map(|a| a.member_count).collect::<Vec<_>>()
    );
    assert_eq!(overview.visible_notes as usize, n);
}
