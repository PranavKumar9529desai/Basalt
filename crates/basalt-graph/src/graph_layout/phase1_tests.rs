use crate::graph_layout::{
    compute_multilevel_positions, detect_communities, ForceGraph, GraphParams, LayoutGraph,
    LayoutMode, PhysicsModel,
};

use super::collision::CollisionGrid;

fn build_hub_and_clusters_layout() -> LayoutGraph {
    let mut edges = Vec::new();
    let n = 1_200usize;
    let mut degree = vec![0u32; n];
    // Cluster 0: mega-hub tag (node 0) connected to 1050 notes (degree > 1000).
    for i in 1..=1_050 {
        edges.push((0u32, i as u32));
        degree[0] += 1;
        degree[i] += 1;
    }
    // Small ring/chain inside cluster 1 (nodes 1..=600) and cluster 2 (601..=1199).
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
    node_types[0] = 1; // tag mega-hub
    edges.sort_unstable();
    LayoutGraph::new(n, edges, degree, node_types)
}

#[test]
fn parallel_collision_matches_serial_grid() {
    let n = 500usize;
    let mut pos = vec![0.0f32; n * 2];
    let mut state: u64 = 0xDEAD_BEEF_9876;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 40) as f32 / 16_777_216.0
    };
    for i in 0..n {
        pos[i * 2] = (next() - 0.5) * 1_400.0;
        pos[i * 2 + 1] = (next() - 0.5) * 1_400.0;
    }

    let mut vel_par = vec![0.0f32; n * 2];
    let mut vel_ser = vec![0.0f32; n * 2];
    let mut grid_par = CollisionGrid::with_capacity(n);
    let mut grid_ser = CollisionGrid::with_capacity(n);
    grid_par.apply(&pos, &mut vel_par);
    grid_ser.apply_serial(&pos, &mut vel_ser);

    for i in 0..n * 2 {
        assert!(
            (vel_par[i] - vel_ser[i]).abs() < 1e-4,
            "idx {i}: parallel={} vs serial={}",
            vel_par[i],
            vel_ser[i]
        );
    }
}

#[test]
fn parallel_barnes_hut_matches_serial_repulsion() {
    let n = 600usize;
    let mut pos = vec![0.0f32; n * 2];
    let mut state: u64 = 0xCAFE_BABE_1234;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 40) as f32 / 16_777_216.0
    };
    for i in 0..n {
        pos[i * 2] = (next() - 0.5) * 2_000.0;
        pos[i * 2 + 1] = (next() - 0.5) * 2_000.0;
    }
    let mass = vec![1.0f32; n];
    let mut tree = super::quadtree::QuadTree::with_capacity(n);
    tree.begin_build(&pos);
    tree.insert_range(&pos, &mass, 0, n);
    tree.finish_build(0.81, &pos, &mass);

    let mut serial = vec![0.0f32; n * 2];
    for i in 0..n {
        let (fx, fy) = tree.repulsion_at(i as u32, pos[i * 2], pos[i * 2 + 1], 1_000.0);
        serial[i * 2] = fx;
        serial[i * 2 + 1] = fy;
    }

    let layout = LayoutGraph::new(n, Vec::new(), vec![0; n], vec![0; n]);
    let params = GraphParams {
        gravity: 0.0,
        velocity_decay: 0.0,
        ..GraphParams::default()
    };
    let mut fg_par = ForceGraph::new(&layout, params.clone());
    fg_par.set_positions(&pos);
    let mut fg_ser = ForceGraph::new(&layout, params);
    fg_ser.set_positions(&pos);

    fg_par.step();
    // Run serial body-by-body with budget < 256 to force serial branch.
    while !fg_ser.step_budgeted(100) {}

    let (par_p, ser_p) = (fg_par.positions(), fg_ser.positions());
    for i in 0..n * 2 {
        assert!(
            (par_p[i] - ser_p[i]).abs() < 1e-3,
            "idx {i}: parallel={} vs serial={}",
            par_p[i],
            ser_p[i]
        );
    }
    assert!(serial.iter().all(|v| v.is_finite()));
}

#[test]
fn extreme_sliders_stay_finite_and_bounded_with_megahub() {
    let layout = build_hub_and_clusters_layout();
    let params = GraphParams {
        repulsion: 8_000.0,
        spring_strength: 1.0,
        spring_length: 250.0,
        gravity: 0.1,
        ..GraphParams::default()
    };
    let mut graph = ForceGraph::new(&layout, params);
    for _ in 0..500 {
        graph.step();
    }
    let mut max_r = 0.0f32;
    for chunk in graph.positions().as_chunks::<2>().0 {
        assert!(chunk[0].is_finite() && chunk[1].is_finite());
        let r = (chunk[0] * chunk[0] + chunk[1] * chunk[1]).sqrt();
        max_r = max_r.max(r);
    }
    assert!(
        max_r < 1e5,
        "extreme sliders caused unbounded radius: {max_r}"
    );
}

#[test]
fn alpha_target_keeps_sim_alive_during_drag_and_cools_on_release() {
    let layout = LayoutGraph::new(4, vec![(0, 1), (1, 2), (2, 3)], vec![1, 2, 2, 1], vec![0; 4]);
    let mut graph = ForceGraph::new(&layout, GraphParams::default());

    // Drag start: keep simulation warm around alpha_target = 0.3.
    graph.set_alpha_target(0.3);
    for _ in 0..400 {
        graph.step();
    }
    assert!(
        (graph.alpha() - 0.3).abs() < 0.01,
        "alpha should converge to 0.3 while dragging, got {}",
        graph.alpha()
    );
    assert!(!graph.is_settled(), "sim must stay alive when alpha_target > 0");

    // Drag release: cool smoothly to rest.
    graph.set_alpha_target(0.0);
    for _ in 0..400 {
        graph.step();
    }
    assert!(
        graph.is_settled(),
        "sim should settle after releasing alpha_target, alpha={}",
        graph.alpha()
    );
}

fn build_four_cliques_graph(clique_size: usize) -> (usize, Vec<(u32, u32)>, Vec<u32>) {
    let n = clique_size * 4;
    let mut edges = Vec::new();
    let mut degree = vec![0u32; n];
    for c in 0..4 {
        let base = c * clique_size;
        for i in 0..clique_size {
            for j in (i + 1)..clique_size {
                edges.push(((base + i) as u32, (base + j) as u32));
                degree[base + i] += 1;
                degree[base + j] += 1;
            }
        }
    }
    // 4 bridge edges forming a cycle between cliques.
    for c in 0..4 {
        let u = (c * clique_size) as u32;
        let v = (((c + 1) % 4) * clique_size) as u32;
        edges.push((u, v));
        degree[u as usize] += 1;
        degree[v as usize] += 1;
    }
    (n, edges, degree)
}

#[test]
fn louvain_recovers_planted_communities() {
    let (n, edges, _) = build_four_cliques_graph(20);
    let r1 = detect_communities(n, &edges);
    let r2 = detect_communities(n, &edges);

    assert_eq!(r1.count, 4, "expected 4 communities, got {}", r1.count);
    assert!(
        r1.modularity > 0.55,
        "expected modularity > 0.55, got {}",
        r1.modularity
    );
    assert_eq!(r1.labels, r2.labels, "Louvain must be deterministic");
    assert_eq!(r1.count, r2.count);

    for c in 0..4 {
        let expected = r1.labels[c * 20];
        for i in 1..20 {
            assert_eq!(
                r1.labels[c * 20 + i],
                expected,
                "clique {c} node {i} split across communities"
            );
        }
    }
}

#[test]
fn clustered_mode_separates_communities_and_stays_finite() {
    let (n, edges, degree) = build_four_cliques_graph(20);
    let mut node_types = vec![0u8; n];
    for c in 0..4 {
        node_types[c * 20] = 1; // tag hubs bridging communities
    }
    let comm = detect_communities(n, &edges);
    let layout = LayoutGraph::new(n, edges, degree, node_types);
    let mut sim = ForceGraph::new_with_mode(
        &layout,
        GraphParams::default(),
        LayoutMode::Clustered,
        Some(&comm.labels),
    );
    assert_eq!(sim.mode(), LayoutMode::Clustered);

    for _ in 0..120 {
        sim.step();
    }

    let pos = sim.positions();
    let mut max_r = 0.0f32;
    let mut centroids = vec![(0.0f32, 0.0f32, 0usize); comm.count];
    for i in 0..n {
        let (x, y) = (pos[i * 2], pos[i * 2 + 1]);
        assert!(x.is_finite() && y.is_finite(), "non-finite coord at {i}");
        max_r = max_r.max(x.hypot(y));
        let entry = &mut centroids[comm.labels[i] as usize];
        entry.0 += x;
        entry.1 += y;
        entry.2 += 1;
    }
    assert!(max_r < 1e5, "clustered layout radius blew up: {max_r}");

    let centers: Vec<(f32, f32)> = centroids
        .iter()
        .map(|&(sx, sy, cnt)| (sx / cnt as f32, sy / cnt as f32))
        .collect();

    let mut intra_sum = 0.0f32;
    for i in 0..n {
        let (cx, cy) = centers[comm.labels[i] as usize];
        intra_sum += (pos[i * 2] - cx).hypot(pos[i * 2 + 1] - cy);
    }
    let avg_intra = intra_sum / n as f32;

    let mut inter_sum = 0.0f32;
    let mut pairs = 0usize;
    for i in 0..centers.len() {
        for j in (i + 1)..centers.len() {
            inter_sum += (centers[i].0 - centers[j].0).hypot(centers[i].1 - centers[j].1);
            pairs += 1;
        }
    }
    let avg_inter = inter_sum / pairs as f32;
    assert!(
        avg_intra < avg_inter * 0.5,
        "expected intra ({avg_intra}) << inter ({avg_inter})"
    );
}

#[test]
#[cfg(not(target_arch = "wasm32"))]
fn morton_16way_quadtree_matches_serial_repulsion() {
    let n = 2_000usize;
    let mut pos = vec![0.0f32; n * 2];
    let mut state: u64 = 0x1357_9BDF_2468;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state >> 40) as f32 / 16_777_216.0
    };
    for i in 0..n {
        pos[i * 2] = (next() - 0.5) * 4_000.0;
        pos[i * 2 + 1] = (next() - 0.5) * 4_000.0;
    }
    let mass = vec![1.0f32; n];
    let mut tree = super::quadtree::QuadTree::with_capacity(n);
    tree.begin_build(&pos);
    tree.insert_range(&pos, &mass, 0, n);
    tree.finish_build(0.81, &pos, &mass);
    assert_eq!(tree.morton_order().len(), n);
    assert!(tree.bounds().is_some());
    assert_eq!(tree.drops(), 0);

    let layout = LayoutGraph::new(n, Vec::new(), vec![0; n], vec![0; n]);
    let params = GraphParams {
        gravity: 0.0,
        velocity_decay: 0.0,
        ..GraphParams::default()
    };
    let mut fg_morton = ForceGraph::new(&layout, params.clone());
    fg_morton.set_positions(&pos);
    let mut fg_serial = ForceGraph::new(&layout, params);
    fg_serial.set_positions(&pos);

    fg_morton.step();
    while !fg_serial.step_budgeted(128) {}

    let (pm, ps) = (fg_morton.positions(), fg_serial.positions());
    for i in 0..n * 2 {
        assert!(
            (pm[i] - ps[i]).abs() < 1e-3,
            "morton idx {i}: morton={} vs serial={}",
            pm[i],
            ps[i]
        );
    }
}

#[test]
#[cfg(not(target_arch = "wasm32"))]
fn parallel_csr_links_stay_finite_and_match_symmetric_pull() {
    let n = 5_200usize;
    let mut edges = Vec::with_capacity(n);
    let mut degree = vec![0u32; n];
    // Ring graph: every node has degree 2, completely symmetric.
    for i in 0..n {
        let u = i as u32;
        let v = ((i + 1) % n) as u32;
        edges.push((u, v));
        degree[u as usize] += 1;
        degree[v as usize] += 1;
    }
    let layout = LayoutGraph::new(n, edges, degree, vec![0; n]);
    let params = GraphParams {
        repulsion: 0.0,
        gravity: 0.0,
        spring_length: 100.0,
        spring_strength: 0.25,
        ..GraphParams::default()
    };
    let mut fg_csr = ForceGraph::new(&layout, params.clone());
    let mut fg_seq = ForceGraph::new(&layout, params);

    // Space adjacent nodes by ~150 units (> COLLISION_RADIUS = 120) so springs
    // pull inward cleanly without collision dominating.
    let mut pos = vec![0.0f32; n * 2];
    let r = (n as f32 * 150.0) / std::f32::consts::TAU;
    for i in 0..n {
        let angle = std::f32::consts::TAU * (i as f32) / (n as f32);
        pos[i * 2] = r * angle.cos();
        pos[i * 2 + 1] = r * angle.sin();
    }
    fg_csr.set_positions(&pos);
    fg_seq.set_positions(&pos);

    for _ in 0..10 {
        fg_csr.step();
        while !fg_seq.step_budgeted(500) {}
    }

    let (pc, ps) = (fg_csr.positions(), fg_seq.positions());
    let expected_r = pc[0].hypot(pc[1]);
    assert!(expected_r < r, "ring should contract inward under springs");
    for i in 0..n {
        let (x, y) = (pc[i * 2], pc[i * 2 + 1]);
        assert!(x.is_finite() && y.is_finite(), "non-finite CSR position at {i}");
        let ri = x.hypot(y);
        assert!(
            (ri - expected_r).abs() < 1e-1,
            "CSR Jacobi should preserve rotational symmetry: node {i} r={ri} vs r0={expected_r}"
        );
        assert!(
            (x - ps[i * 2]).abs() < 2.5 && (y - ps[i * 2 + 1]).abs() < 2.5,
            "idx {i}: csr=({x}, {y}) vs seq=({}, {})",
            ps[i * 2],
            ps[i * 2 + 1]
        );
    }
}

#[test]
fn force_atlas2_cools_settles_freezes_and_wakes() {
    let (n, edges, degree) = build_four_cliques_graph(12);
    let layout = LayoutGraph::new(n, edges, degree, vec![0; n]);
    let mut graph = ForceGraph::new_with_mode(
        &layout,
        GraphParams::default(),
        LayoutMode::Clustered,
        None,
    );
    let mut settled = false;
    for _ in 0..1_000 {
        graph.step();
        if graph.is_settled() {
            settled = true;
            break;
        }
    }
    assert!(settled, "ForceAtlas2 did not settle within 1000 steps");
    let frozen = graph.positions().to_vec();
    for _ in 0..40 {
        graph.step();
    }
    assert_eq!(graph.positions(), frozen.as_slice(), "settled layout must freeze");

    // A pin wakes the engine; releasing it lets the layout settle and freeze again.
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
    let mut re_settled = false;
    for _ in 0..1_000 {
        graph.step();
        if graph.is_settled() {
            re_settled = true;
            break;
        }
    }
    assert!(re_settled, "ForceAtlas2 did not re-settle after unpin");
    let refrozen = graph.positions().to_vec();
    for _ in 0..20 {
        graph.step();
    }
    assert_eq!(graph.positions(), refrozen.as_slice());
}

#[test]
fn classic_settles_and_freezes() {
    let (n, edges, degree) = build_four_cliques_graph(10);
    let layout = LayoutGraph::new(n, edges, degree, vec![0; n]);
    let mut graph = ForceGraph::new(&layout, GraphParams::default());
    let mut settled = false;
    for _ in 0..1_000 {
        graph.step();
        if graph.is_settled() {
            settled = true;
            break;
        }
    }
    assert!(settled, "Classic did not settle within 1000 steps");
    let frozen = graph.positions().to_vec();
    for _ in 0..30 {
        graph.step();
    }
    assert_eq!(graph.positions(), frozen.as_slice(), "classic settled layout must freeze");
}

#[test]
fn multilevel_positions_are_deterministic_and_finite() {
    let layout = build_hub_and_clusters_layout();
    let params = GraphParams::default();
    let p1 = compute_multilevel_positions(&layout, &params);
    let p2 = compute_multilevel_positions(&layout, &params);
    assert_eq!(p1, p2, "multilevel layout must be deterministic");
    assert!(p1.iter().all(|v| v.is_finite()));
}

#[test]
fn force_atlas2_multilevel_stays_finite_and_bounded_with_megahub() {
    let layout = build_hub_and_clusters_layout();
    let params = GraphParams {
        repulsion: 8_000.0,
        spring_strength: 1.0,
        spring_length: 250.0,
        gravity: 0.1,
        ..GraphParams::default()
    };
    let mut graph = ForceGraph::new_with_mode(&layout, params, LayoutMode::Clustered, None);
    assert_eq!(graph.physics_model(), PhysicsModel::ForceAtlas2);
    for _ in 0..200 {
        graph.step();
    }
    let mut max_r = 0.0f32;
    for chunk in graph.positions().as_chunks::<2>().0 {
        assert!(chunk[0].is_finite() && chunk[1].is_finite());
        max_r = max_r.max((chunk[0] * chunk[0] + chunk[1] * chunk[1]).sqrt());
    }
    assert!(max_r < 1e5, "unbounded ForceAtlas2 radius: {max_r}");
}
