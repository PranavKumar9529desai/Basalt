use crate::graph_layout::{
    compute_multilevel_positions, ForceGraph, GraphParams, LayoutGraph, LayoutMode,
};

fn clique_graph(cliques: usize, size: usize) -> LayoutGraph {
    let n = cliques * size;
    let mut edges = Vec::new();
    let mut degree = vec![0u32; n];
    for c in 0..cliques {
        for i in 0..size {
            for j in (i + 1)..size {
                let a = (c * size + i) as u32;
                let b = (c * size + j) as u32;
                edges.push((a, b));
                edges.push((b, a));
                degree[a as usize] += 2;
                degree[b as usize] += 2;
            }
        }
    }
    LayoutGraph::new(n, edges, degree, vec![0; n])
}

fn hub_clusters_layout() -> LayoutGraph {
    let n = 1_200usize;
    let mut edges = Vec::new();
    let mut degree = vec![0u32; n];
    for i in 1..=1_050 {
        edges.push((0u32, i as u32));
        degree[0] += 1;
        degree[i] += 1;
    }
    for i in 1..600 {
        edges.push((i as u32, (i + 1) as u32));
        degree[i] += 1;
        degree[i + 1] += 1;
    }
    for i in 601..1_199 {
        edges.push((i as u32, (i + 1) as u32));
        degree[i] += 1;
        degree[i + 1] += 1;
    }
    let mut node_types = vec![0u8; n];
    node_types[0] = 1;
    LayoutGraph::new(n, edges, degree, node_types)
}

fn settle(graph: &mut ForceGraph, max_steps: usize) -> bool {
    for _ in 0..max_steps {
        graph.step();
        if graph.is_settled() {
            return true;
        }
    }
    false
}

#[test]
fn force_atlas2_cools_settles_freezes_and_wakes() {
    let layout = clique_graph(4, 12);
    let mut graph =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    assert!(settle(&mut graph, 1_000), "ForceAtlas2 did not settle");
    let frozen = graph.positions().to_vec();
    for _ in 0..40 {
        graph.step();
    }
    assert_eq!(graph.positions(), frozen.as_slice());

    let px = graph.positions()[0] + 250.0;
    let py = graph.positions()[1];
    graph.set_position(0, px, py);
    graph.set_alpha_target(0.3);
    graph.step();
    assert!(!graph.is_settled(), "pin must wake ForceAtlas2");
    for _ in 0..5 {
        graph.step();
    }
    assert_ne!(graph.positions(), frozen.as_slice());
    graph.unpin();
    graph.set_alpha_target(0.0);
    assert!(settle(&mut graph, 1_000), "did not re-settle after release");
    let refrozen = graph.positions().to_vec();
    for _ in 0..20 {
        graph.step();
    }
    assert_eq!(graph.positions(), refrozen.as_slice());

    // A pin held with alpha_target = 0 until alpha reaches its floor still wakes
    // on unpin and settles through the calm streak rather than staying frozen.
    graph.set_position(0, refrozen[0] + 120.0, refrozen[1]);
    graph.set_alpha_target(0.0);
    for _ in 0..320 {
        graph.step();
    }
    assert!(!graph.is_settled());
    graph.unpin();
    assert!(!graph.is_settled(), "unpin must clear the settled latch");
    graph.step();
    assert!(!graph.is_settled(), "release must not freeze immediately");
    assert!(
        settle(&mut graph, 1_000),
        "did not settle after floor-alpha release"
    );
}

#[test]
fn classic_settles_and_freezes() {
    let layout = clique_graph(4, 10);
    let mut graph = ForceGraph::new(&layout, GraphParams::default());
    assert!(settle(&mut graph, 1_000), "Classic did not settle");
    let frozen = graph.positions().to_vec();
    for _ in 0..30 {
        graph.step();
    }
    assert_eq!(graph.positions(), frozen.as_slice());
}

#[test]
fn multilevel_positions_are_deterministic_and_finite() {
    let layout = hub_clusters_layout();
    let params = GraphParams::default();
    let p1 = compute_multilevel_positions(&layout, &params);
    let p2 = compute_multilevel_positions(&layout, &params);
    assert_eq!(p1, p2, "multilevel layout must be deterministic");
    assert!(p1.iter().all(|v| v.is_finite()));
}

#[test]
fn force_atlas2_extreme_sliders_settle_and_stay_bounded_with_megahub() {
    let layout = hub_clusters_layout();
    let params = GraphParams {
        repulsion: 8_000.0,
        spring_strength: 1.0,
        spring_length: 250.0,
        gravity: 0.1,
        ..GraphParams::default()
    };
    let mut graph = ForceGraph::new_with_mode(&layout, params, LayoutMode::Clustered);
    let settled = settle(&mut graph, 2_000);
    let mut max_r = 0.0f32;
    for chunk in graph.positions().as_chunks::<2>().0 {
        assert!(chunk[0].is_finite() && chunk[1].is_finite());
        max_r = max_r.max((chunk[0] * chunk[0] + chunk[1] * chunk[1]).sqrt());
    }
    assert!(max_r < 1e5, "unbounded ForceAtlas2 radius: {max_r}");
    assert!(
        settled,
        "extreme ForceAtlas2 did not settle within 2000 steps"
    );
}

#[test]
fn force_atlas2_step_budgeted_matches_step() {
    let layout = clique_graph(2, 8);
    let mut full =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    let mut budgeted =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    for _ in 0..12 {
        full.step();
        assert!(budgeted.step_budgeted(0));
    }
    assert_eq!(full.positions(), budgeted.positions());
}

#[test]
fn force_atlas2_rejects_non_finite_pins_and_stays_awake_for_active_target() {
    let layout = clique_graph(2, 6);
    let mut graph =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    assert!(settle(&mut graph, 1_000));
    graph.set_position(0, f32::NAN, f32::INFINITY);
    graph.step();
    assert!(graph.positions().iter().all(|v| v.is_finite()));

    graph.set_alpha_target(0.3);
    for _ in 0..120 {
        graph.step();
        assert!(
            !graph.is_settled(),
            "active alpha_target must keep FA2 awake"
        );
        assert!(
            !graph.fa2_latched_for_test(),
            "inner FA2 latch must stay open"
        );
    }
    graph.set_alpha_target(0.0);
    assert!(settle(&mut graph, 1_000));
}

#[test]
fn force_atlas2_wakes_on_force_change_and_reheat() {
    let layout = clique_graph(2, 6);
    let mut graph =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    assert!(settle(&mut graph, 1_000));
    let frozen = graph.positions().to_vec();
    graph.update_params(2_000.0, 250.0, 1.0, 0.1);
    assert!(!graph.is_settled());
    for _ in 0..5 {
        graph.step();
    }
    assert_ne!(graph.positions(), frozen.as_slice());
    assert!(settle(&mut graph, 1_000));
    let refrozen = graph.positions().to_vec();
    graph.reheat();
    assert!(!graph.is_settled());
    for _ in 0..5 {
        graph.step();
    }
    assert_ne!(graph.positions(), refrozen.as_slice());
    assert!(settle(&mut graph, 1_000));
}

#[test]
fn force_atlas2_step_timed_matches_step_and_reports_phase_timings() {
    let layout = clique_graph(2, 8);
    let mut timed =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    let mut plain =
        ForceGraph::new_with_mode(&layout, GraphParams::default(), LayoutMode::Clustered);
    for _ in 0..4 {
        assert!(!timed.is_settled());
        let t = timed.step_timed();
        plain.step();
        for value in [t.tree_ms, t.repel_ms, t.collide_ms, t.links_ms, t.integ_ms] {
            assert!(value.is_finite() && value >= 0.0);
        }
        assert_eq!(timed.positions(), plain.positions());
        assert_eq!(timed.is_settled(), plain.is_settled());
    }
}

#[test]
fn clustered_seeded_constructor_skips_multilevel_and_splits_mode_buffers() {
    let layout = hub_clusters_layout();
    let seed: Vec<f32> = (0..layout.node_count)
        .flat_map(|i| [i as f32 * 0.5, -(i as f32) * 0.25])
        .collect();
    let graph = ForceGraph::new_with_mode_and_seed(
        &layout,
        GraphParams::default(),
        LayoutMode::Clustered,
        Some(seed.clone()),
    );
    assert!(graph.used_incremental_seed());
    assert_eq!(graph.mode(), LayoutMode::Clustered);
    assert_eq!(graph.positions(), seed.as_slice());
    assert_eq!(graph.classic_buffer_bytes(), 0);
    assert!(graph.clustered_buffer_bytes() > 0);

    let classic = ForceGraph::new(&layout, GraphParams::default());
    assert!(!classic.used_incremental_seed());
    assert_eq!(classic.clustered_buffer_bytes(), 0);
    assert!(classic.classic_buffer_bytes() > 0);
}

#[test]
fn clustered_periodic_morton_permutation_preserves_external_mapping() {
    let n = 600usize;
    let mut edges = Vec::with_capacity(n);
    let mut degree = vec![0u32; n];
    for i in 0..n {
        let u = i as u32;
        let v = ((i + 1) % n) as u32;
        edges.push((u, v));
        degree[u as usize] += 1;
        degree[v as usize] += 1;
    }
    let layout = LayoutGraph::new(n, edges, degree, vec![0; n]);
    let seed: Vec<f32> = (0..n)
        .flat_map(|i| [(i % 30) as f32 * 80.0, (i / 30) as f32 * 80.0])
        .collect();
    let mut graph = ForceGraph::new_with_mode_and_seed(
        &layout,
        GraphParams::default(),
        LayoutMode::Clustered,
        Some(seed),
    );
    // 40 steps crosses the periodic Morton reorder interval (32).
    for _ in 0..40 {
        graph.step();
    }
    assert!(graph.positions().iter().all(|v| v.is_finite()));
    graph.set_position(5, 42.0, -17.0);
    assert_eq!(graph.positions()[5 * 2], 42.0);
    assert_eq!(graph.positions()[5 * 2 + 1], -17.0);
    assert_eq!(graph.velocity(5), (0.0, 0.0));
}
