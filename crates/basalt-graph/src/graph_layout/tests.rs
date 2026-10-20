use crate::arena::StringArena;
use crate::graph_layout::{ForceGraph, GraphParams, LayoutGraph};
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
fn default_theta_matches_large_graph_frame_budget_configuration() {
    assert_eq!(GraphParams::default().theta, 2.0);
}
