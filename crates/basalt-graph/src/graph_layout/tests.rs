use crate::arena::StringArena;
use crate::graph_layout::{ForceGraph, GraphParams, LayoutGraph, LayoutMode};
use basalt_types::FileMetadata;

fn synthetic_graph(n: usize, links_per_node: usize) -> crate::graph::NoteGraph {
    let mut arena = StringArena::new();
    let mut graph = crate::graph::NoteGraph::new();
    let mut state: u64 = 0x1234_5678;
    let mut rng = || {
        // xorshift64* — deterministic, no external dep.
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    for i in 0..n {
        let path = format!("note-{:05}.md", i);
        let mut meta = FileMetadata::new();
        meta.links = (0..links_per_node)
            .map(|_| {
                basalt_types::CompactString::from(format!("note-{:05}.md", (rng() as usize) % n))
            })
            .collect();
        graph.add_note(&path, &meta, &mut arena);
    }
    graph
}

#[test]
fn layout_graph_remaps_dense_and_preserves_edges() {
    let g = synthetic_graph(50, 2);
    let lg = LayoutGraph::from_note_graph(&g);
    assert_eq!(lg.node_count, 50);
    assert!(!lg.edges.is_empty());
    for &(u, v) in &lg.edges {
        assert!(u < 50 && v < 50);
    }
}

#[test]
fn layout_graph_remaps_sparse_ids_after_removal() {
    let mut graph = crate::graph::NoteGraph::new();
    let mut arena = StringArena::new();
    graph.add_note("removed.md", &FileMetadata::new(), &mut arena);
    graph.remove_note("removed.md", &mut arena);

    let linked = FileMetadata {
        links: vec!["target.md".into()].into(),
        ..FileMetadata::new()
    };
    graph.add_note("source.md", &linked, &mut arena);

    let layout = LayoutGraph::from_note_graph(&graph);
    assert_eq!(layout.node_count, 2);
    assert_eq!(layout.edges, vec![(0, 1)]);
}

#[test]
fn layout_graph_handles_empty_graph() {
    let layout = LayoutGraph::from_note_graph(&crate::graph::NoteGraph::new());
    assert_eq!(layout.node_count, 0);
    assert!(layout.edges.is_empty());
}

#[test]
fn layout_graph_falls_back_for_highly_sparse_ids() {
    let mut graph = crate::graph::NoteGraph::new();
    let mut arena = StringArena::new();
    for i in 0..10 {
        graph.add_note(&format!("note-{i}.md"), &FileMetadata::new(), &mut arena);
    }
    for i in 0..9 {
        graph.remove_note(&format!("note-{i}.md"), &mut arena);
    }

    let layout = LayoutGraph::from_note_graph(&graph);
    assert_eq!(layout.node_count, 1);
    assert!(layout.edges.is_empty());
}

#[test]
fn graph_stays_finite_and_bounded() {
    let g = synthetic_graph(500, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    for _ in 0..200 {
        graph.step();
    }
    for &p in graph.positions() {
        assert!(p.is_finite(), "position became non-finite: {p}");
        assert!(p.abs() < 1e6, "position diverged: {p}");
    }
}

#[test]
fn graph_settles_over_time() {
    let g = synthetic_graph(300, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    for _ in 0..10 {
        graph.step();
    }
    let early = graph.avg_speed();
    for _ in 0..400 {
        graph.step();
    }
    let late = graph.avg_speed();
    assert!(
        late < early,
        "graph did not settle: early={early}, late={late}"
    );
    assert!(late.is_finite());
}

#[test]
fn layout_graph_tags_marked_as_tag_nodes() {
    let mut graph = crate::graph::NoteGraph::new();
    let mut arena = StringArena::new();
    let meta = FileMetadata {
        tags: vec!["area/sub".into()].into(),
        ..FileMetadata::new()
    };
    graph.add_note("note.md", &meta, &mut arena);

    let lg = LayoutGraph::from_note_graph(&graph);
    // note.md + #area + #area/sub = 3 nodes
    assert_eq!(lg.node_count, 3);
    assert!(lg.node_types.contains(&1), "expected a tag node");
    assert!(lg.node_types.contains(&0), "expected a note node");
}

#[test]
fn default_theta_matches_primary_obsidian_kernel() {
    assert_eq!(GraphParams::default().theta, 0.9);
}

/// Run one step from a fixed fixture and return the simulator.
///
/// The recorded oracle values below are the pre-`complete` velocities from
/// Obsidian 1.14.4's graph kernel for the same positions, edges, and slider
/// defaults. They were recorded with the worker's post-decay alpha
/// (`0.9772372`) and `velocityDecay: 0.0` keeps our post-step velocities
/// comparable to that pre-`complete` state.
fn reference_step(
    degrees: Vec<u32>,
    edges: Vec<(u32, u32)>,
    positions: &[(f32, f32)],
    params: GraphParams,
) -> ForceGraph {
    let n = positions.len();
    let layout = LayoutGraph::new(n, edges, degrees, vec![0u8; n]);
    let mut graph = ForceGraph::new(&layout, params);
    for (i, &(x, y)) in positions.iter().enumerate() {
        graph.set_position(i, x, y);
    }
    graph.unpin();
    graph.step();
    graph
}

#[test]
fn link_impulse_matches_reference_worker() {
    let graph = reference_step(
        vec![2, 1, 1],
        vec![(0, 1), (0, 2)],
        &[(0.0, 0.0), (500.0, 0.0), (-500.0, 0.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.0,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    let expected = [-26.52757f32, -162.872_9, 215.92804];
    for (i, &value) in expected.iter().enumerate() {
        let (vx, _) = graph.velocity(i);
        assert!((vx - value).abs() < 0.02, "node {i}: {vx} vs {value}");
    }
}

#[test]
fn link_degree_bias_matches_sim_wasm_min_degree_divisor() {
    let graph = reference_step(
        vec![2, 2, 1, 1],
        vec![(0, 1), (0, 2), (1, 3)],
        &[(0.0, 0.0), (500.0, 0.0), (0.0, 250.0), (500.0, 250.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.0,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    // Verified against real Obsidian sim.wasm: each edge's spring strength is
    // divided by min(deg_u, deg_v).
    let (vx, vy) = graph.velocity(0);
    assert!((vx - 60.51).abs() < 0.15, "vx {vx}");
    assert!((vy - 2.34).abs() < 0.15, "vy {vy}");
}

#[test]
fn collision_impulse_ignores_alpha() {
    let graph = reference_step(
        vec![0, 0],
        vec![],
        &[(0.0, 0.0), (10.0, 0.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.0,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    // forceCollide radius 60 + 60, strength 0.5, equal-radius split 0.5:
    // (120 - 10) / 10 * 0.25 = 27.5, with no cooling-alpha factor.
    assert!((graph.velocity(0).0 + 27.5).abs() < 0.02);
    assert!((graph.velocity(1).0 - 27.5).abs() < 0.02);
}

#[test]
fn centre_force_pulls_each_node_toward_the_origin() {
    let graph = reference_step(
        vec![0],
        vec![],
        &[(100.0, 0.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.1,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    let alpha = graph.alpha();
    assert!((graph.positions()[0] - (100.0 - 10.0 * alpha)).abs() < 0.02);
    assert!((graph.velocity(0).0 + 10.0 * alpha).abs() < 0.02);

    let pair = reference_step(
        vec![0, 0],
        vec![],
        &[(-100.0, 0.0), (100.0, 0.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.1,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    // forceCenter would leave the mean-centred pair untouched; the primary
    // kernel moves both nodes inward by 10% of their distance from the origin.
    assert!((pair.velocity(0).0 - 10.0 * alpha).abs() < 0.02);
    assert!((pair.velocity(1).0 + 10.0 * alpha).abs() < 0.02);
}

#[test]
fn damping_retains_sixty_percent_of_velocity() {
    let graph = reference_step(
        vec![0],
        vec![],
        &[(100.0, 0.0)],
        GraphParams {
            repulsion: 0.0,
            gravity: 0.1,
            velocity_decay: 0.4,
            ..GraphParams::default()
        },
    );
    let alpha = graph.alpha();
    let expected_v = -10.0 * alpha * 0.6;
    assert!((graph.velocity(0).0 - expected_v).abs() < 0.02);
    assert!((graph.positions()[0] - (100.0 + expected_v)).abs() < 0.02);
}

#[test]
fn repulsion_impulse_matches_reference_worker() {
    let graph = reference_step(
        vec![0, 0],
        vec![],
        &[(0.0, 0.0), (200.0, 0.0)],
        GraphParams {
            repulsion: 1000.0,
            gravity: 0.0,
            velocity_decay: 0.0,
            ..GraphParams::default()
        },
    );
    let alpha = graph.alpha();
    assert!((graph.velocity(0).0 + 5.0 * alpha).abs() < 0.02);
    assert!((graph.velocity(1).0 - 5.0 * alpha).abs() < 0.02);
}

/// `(edge count, mean length, p95 length, max length, radius of gyration)`.
fn shape_stats(graph: &ForceGraph) -> (usize, f32, f32, f32, f32) {
    let pos = graph.positions();
    let mut lengths: Vec<f32> = graph
        .edges()
        .iter()
        .map(|&(u, v)| {
            let ui = u as usize * 2;
            let vi = v as usize * 2;
            let dx = pos[ui] - pos[vi];
            let dy = pos[ui + 1] - pos[vi + 1];
            (dx * dx + dy * dy).sqrt()
        })
        .collect();
    if lengths.is_empty() {
        return (0, 0.0, 0.0, 0.0, 0.0);
    }
    lengths.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mean = lengths.iter().sum::<f32>() / lengths.len() as f32;
    let p95_index = ((lengths.len() as f32 - 1.0) * 0.95).round() as usize;
    let p95 = lengths[p95_index.min(lengths.len() - 1)];
    let max = *lengths.last().unwrap_or(&0.0);

    let count = pos.len() / 2;
    let mut cx = 0.0f32;
    let mut cy = 0.0f32;
    for i in 0..count {
        cx += pos[i * 2];
        cy += pos[i * 2 + 1];
    }
    cx /= count as f32;
    cy /= count as f32;
    let mut sum_sq = 0.0f32;
    for i in 0..count {
        let dx = pos[i * 2] - cx;
        let dy = pos[i * 2 + 1] - cy;
        sum_sq += dx * dx + dy * dy;
    }
    let rg = (sum_sq / count as f32).sqrt();
    (lengths.len(), mean, p95, max, rg)
}

#[test]
fn budgeted_step_is_identical_to_full_step() {
    // ADR-0140 §30: tick-splitting must not change physics — alpha decays
    // once per completed step and every phase runs in the same order.
    let g = synthetic_graph(400, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut whole = ForceGraph::new(&lg, GraphParams::default());
    let mut ticked = ForceGraph::new(&lg, GraphParams::default());
    whole.step();
    let mut ticks = 0usize;
    while !ticked.step_budgeted(7) {
        ticks += 1;
        assert!(ticks < 100_000, "budgeted step never completed");
    }
    assert!(
        ticks > 10,
        "tiny budget should split across many ticks ({ticks})"
    );
    assert_eq!(
        whole.positions(),
        ticked.positions(),
        "ticked positions diverged"
    );
    assert_eq!(
        whole.alpha(),
        ticked.alpha(),
        "alpha must decay once per step"
    );
    assert!(!ticked.in_step());
}

#[test]
fn budgeted_step_makes_progress_and_reports_incomplete() {
    let g = synthetic_graph(120, 2);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    assert!(!graph.in_step());
    assert!(
        !graph.step_budgeted(1),
        "1-item budget cannot finish a 120-node step"
    );
    assert!(graph.in_step());
    let mut guard = 0;
    while !graph.step_budgeted(3) {
        guard += 1;
        assert!(guard < 100_000);
    }
    assert!(!graph.in_step());
}

#[test]
fn non_finite_state_recovers_without_rebuild() {
    // ADR-0140 §33: poisoned native state sanitizes on the next step and
    // the layout keeps evolving instead of staying NaN forever.
    let g = synthetic_graph(60, 2);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    graph.set_position(0, f32::NAN, f32::INFINITY);
    graph.unpin();
    for _ in 0..20 {
        graph.step();
    }
    for &p in graph.positions() {
        assert!(
            p.is_finite(),
            "position stayed non-finite after recovery: {p}"
        );
    }
    assert!(graph.avg_speed().is_finite());
}

#[test]
fn no_barnes_hut_drops_in_normal_layout() {
    let g = synthetic_graph(2000, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    for _ in 0..10 {
        graph.step();
    }
    assert_eq!(graph.bh_drops(), 0, "subtrees dropped at the stack bound");
    graph.reset_bh_drops();
    assert_eq!(graph.bh_drops(), 0);
}

#[test]
fn layout_shape_stats_are_finite_and_bounded() {
    let g = synthetic_graph(300, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let mut graph = ForceGraph::new(&lg, GraphParams::default());
    for _ in 0..600 {
        graph.step();
    }
    let (count, mean, p95, max, rg) = shape_stats(&graph);
    assert!(count > 100, "edge count {count}");
    assert!(mean > 450.0 && mean < 700.0, "mean edge {mean}");
    assert!(p95 > mean && p95 < 1_200.0, "p95 edge {p95}");
    assert!(max < 2_000.0, "max edge {max}");
    assert!(rg > 550.0 && rg < 1_200.0, "radius of gyration {rg}");
}

#[test]
fn clustered_mode_skips_classic_buffers_and_reports_lower_session_ram() {
    let g = synthetic_graph(5_000, 3);
    let lg = LayoutGraph::from_note_graph(&g);
    let classic = ForceGraph::new(&lg, GraphParams::default());
    let clustered = ForceGraph::new_with_mode(&lg, GraphParams::default(), LayoutMode::Clustered);
    assert_eq!(clustered.classic_buffer_bytes(), 0);
    assert_eq!(classic.clustered_buffer_bytes(), 0);
    assert!(classic.classic_buffer_bytes() > 0);
    assert!(clustered.clustered_buffer_bytes() > 0);
    assert!(
        clustered.clustered_buffer_bytes() < classic.classic_buffer_bytes(),
        "clustered buffers {} should be lighter than classic-only buffers {}",
        clustered.clustered_buffer_bytes(),
        classic.classic_buffer_bytes()
    );
}
