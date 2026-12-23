use std::collections::HashMap;
use std::f32::consts::PI;
use std::sync::Arc;

use basalt_types::GenerationSource;

use super::wire::{OPEN_HEADER_BYTES, OPEN_MAGIC, OPEN_VERSION, STEP_HEADER_BYTES, STEP_MAGIC};
use super::*;

struct DecodedMapArea {
    key: String,
    label: String,
    member_count: u32,
    provenance: u8,
    top_tags: Vec<String>,
}

struct DecodedOpen {
    node_count: u32,
    edge_count: u32,
    alpha: f32,
    settled: bool,
    unchanged: bool,
    local_root_idx: i32,
    positions: Vec<f32>,
    sizes: Vec<f32>,
    landmark_scores: Vec<f32>,
    reveal_times: Vec<u32>,
    clusters: Vec<u32>,
    edges: Vec<(u32, u32)>,
    color_group_indices: Vec<u8>,
    node_flags: Vec<u8>,
    edge_flags: Vec<u8>,
    paths: Vec<String>,
    effective_mode: u8,
    lens: u8,
    visible_notes: u32,
    map_weights: Vec<u32>,
    map_areas: Vec<DecodedMapArea>,
}

struct DecodedStep {
    node_count: u32,
    alpha: f32,
    settled: bool,
    positions: Vec<f32>,
}

fn read_u16(bytes: &[u8], off: &mut usize) -> u16 {
    let v = u16::from_le_bytes(bytes[*off..*off + 2].try_into().expect("u16"));
    *off += 2;
    v
}

fn read_u32(bytes: &[u8], off: &mut usize) -> u32 {
    let v = u32::from_le_bytes(bytes[*off..*off + 4].try_into().expect("u32"));
    *off += 4;
    v
}

fn read_i32(bytes: &[u8], off: &mut usize) -> i32 {
    let v = i32::from_le_bytes(bytes[*off..*off + 4].try_into().expect("i32"));
    *off += 4;
    v
}

fn read_f32(bytes: &[u8], off: &mut usize) -> f32 {
    let v = f32::from_le_bytes(bytes[*off..*off + 4].try_into().expect("f32"));
    *off += 4;
    v
}

fn read_f32_vec(bytes: &[u8], off: &mut usize, count: usize) -> Vec<f32> {
    assert_eq!(*off % 4, 0, "f32 array must be 4-byte aligned at {off}");
    (0..count).map(|_| read_f32(bytes, off)).collect()
}

fn read_u32_vec_unaligned(bytes: &[u8], off: &mut usize, count: usize) -> Vec<u32> {
    (0..count).map(|_| read_u32(bytes, off)).collect()
}

fn read_u32_vec(bytes: &[u8], off: &mut usize, count: usize) -> Vec<u32> {
    assert_eq!(*off % 4, 0, "u32 array must be 4-byte aligned at {off}");
    (0..count).map(|_| read_u32(bytes, off)).collect()
}

fn read_string(bytes: &[u8], off: &mut usize) -> String {
    let len = read_u16(bytes, off) as usize;
    let s = std::str::from_utf8(&bytes[*off..*off + len])
        .expect("utf8 string")
        .to_string();
    *off += len;
    s
}

fn decode_open(bytes: &[u8]) -> DecodedOpen {
    assert!(bytes.len() >= OPEN_HEADER_BYTES);
    assert_eq!(&bytes[0..4], OPEN_MAGIC);
    let mut off = 4;
    assert_eq!(read_u32(bytes, &mut off), OPEN_VERSION);
    let node_count = read_u32(bytes, &mut off);
    let edge_count = read_u32(bytes, &mut off);
    let _rev_hash = u64::from_le_bytes(bytes[off..off + 8].try_into().expect("u64"));
    off += 8;
    let alpha = read_f32(bytes, &mut off);
    let settled = bytes[off] != 0;
    let unchanged = bytes[off + 1] != 0;
    off += 4;
    let local_root_idx = read_i32(bytes, &mut off);
    assert_eq!(off, OPEN_HEADER_BYTES);

    let n = node_count as usize;
    let e = edge_count as usize;
    let positions = read_f32_vec(bytes, &mut off, n * 2);
    if unchanged {
        assert_eq!(off, bytes.len());
        return DecodedOpen {
            node_count,
            edge_count,
            alpha,
            settled,
            unchanged,
            local_root_idx,
            positions,
            sizes: Vec::new(),
            landmark_scores: Vec::new(),
            reveal_times: Vec::new(),
            clusters: Vec::new(),
            edges: Vec::new(),
            color_group_indices: Vec::new(),
            node_flags: Vec::new(),
            edge_flags: Vec::new(),
            paths: Vec::new(),
            effective_mode: 0,
            lens: 0,
            visible_notes: 0,
            map_weights: Vec::new(),
            map_areas: Vec::new(),
        };
    }

    let sizes = read_f32_vec(bytes, &mut off, n);
    let landmark_scores = read_f32_vec(bytes, &mut off, n);
    let reveal_times = read_u32_vec(bytes, &mut off, n);
    let clusters = read_u32_vec(bytes, &mut off, n);
    assert_eq!(off % 4, 0, "edge array must be 4-byte aligned");
    let edges = (0..e)
        .map(|_| {
            let u = read_u32(bytes, &mut off);
            let v = read_u32(bytes, &mut off);
            (u, v)
        })
        .collect();
    let color_group_indices = bytes[off..off + n].to_vec();
    off += n;
    let node_flags = bytes[off..off + n].to_vec();
    off += n;
    let edge_flags = bytes[off..off + e].to_vec();
    off += e;
    let mut paths = Vec::with_capacity(n);
    for _ in 0..n {
        paths.push(read_string(bytes, &mut off));
    }
    let effective_mode = bytes[off];
    let lens = bytes[off + 1];
    off += 2;
    let _reserved = read_u16(bytes, &mut off);
    let visible_notes = read_u32(bytes, &mut off);
    let mut map_weights = Vec::new();
    let mut map_areas = Vec::new();
    if effective_mode == 1 {
        let link_count = read_u32(bytes, &mut off) as usize;
        assert_eq!(link_count, e, "map trailer link count must match edge count");
        map_weights = read_u32_vec_unaligned(bytes, &mut off, link_count);
        map_areas = Vec::with_capacity(n);
        for _ in 0..n {
            let key = read_string(bytes, &mut off);
            let label = read_string(bytes, &mut off);
            let member_count = read_u32(bytes, &mut off);
            let provenance = bytes[off];
            off += 1;
            let tag_count = bytes[off] as usize;
            off += 1;
            let mut top_tags = Vec::with_capacity(tag_count);
            for _ in 0..tag_count {
                top_tags.push(read_string(bytes, &mut off));
            }
            map_areas.push(DecodedMapArea {
                key,
                label,
                member_count,
                provenance,
                top_tags,
            });
        }
    }
    assert_eq!(off, bytes.len());
    DecodedOpen {
        node_count,
        edge_count,
        alpha,
        settled,
        unchanged,
        local_root_idx,
        positions,
        sizes,
        landmark_scores,
        reveal_times,
        clusters,
        edges,
        color_group_indices,
        node_flags,
        edge_flags,
        paths,
        effective_mode,
        lens,
        visible_notes,
        map_weights,
        map_areas,
    }
}

fn decode_step(bytes: &[u8]) -> DecodedStep {
    assert!(bytes.len() >= STEP_HEADER_BYTES);
    assert_eq!(&bytes[0..4], STEP_MAGIC);
    let mut off = 4;
    let node_count = read_u32(bytes, &mut off);
    let alpha = read_f32(bytes, &mut off);
    let settled = bytes[off] != 0;
    off += 4;
    assert_eq!(off, STEP_HEADER_BYTES);
    let positions = read_f32_vec(bytes, &mut off, (node_count as usize) * 2);
    assert_eq!(off, bytes.len());
    DecodedStep {
        node_count,
        alpha,
        settled,
        positions,
    }
}

fn default_forces() -> GraphForcesArgs {
    GraphForcesArgs {
        center_strength: 0.518,
        repel_strength: 10.0,
        link_strength: 1.0,
        link_distance: 250.0,
    }
}

fn default_open(session_id: &str) -> GraphSessionOpenArgs {
    GraphSessionOpenArgs {
        session_id: session_id.to_string(),
        query: String::new(),
        show_orphans: true,
        show_tags: true,
        show_folders: false,
        show_attach: false,
        hide_unresolved: false,
        local: false,
        local_root: None,
        local_depth: 1,
        local_forelinks: true,
        local_backlinks: true,
        local_interlinks: true,
        color_groups: Vec::new(),
        forces: default_forces(),
        layout_mode: GraphLayoutMode::default(),
        lens: None,
        reheat: None,
        seed_paths: None,
        seed_positions: None,
    }
}

fn make_test_state() -> (tempfile::TempDir, AppState, GenerationSource) {
    let dir = tempfile::tempdir().expect("tempdir");
    let source = GenerationSource::new(0);
    let token = source.token();
    let session = Arc::new(VaultSession::new(dir.path().to_path_buf(), token));
    let state = AppState::default();
    *state.session.write() = Some(session);
    (dir, state, source)
}

fn add_note(state: &AppState, rel: &str, content: &str, time: u64) {
    let session = state.session().expect("session");
    let mut vault = session.vault.write();
    vault.add_note(rel, content);
    vault.set_timestamps(rel, Some(time), Some(time));
}

fn path_index(decoded: &DecodedOpen, target: &str) -> usize {
    decoded
        .paths
        .iter()
        .position(|p| p == target)
        .unwrap_or_else(|| panic!("missing path {target} in {:?}", decoded.paths))
}

#[tokio::test]
async fn open_global_graph_decodes_flags_sizes_landmarks_times_and_bidir_edges() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "a.md", "#proj\n[[b]]\n[[missing]]\n[[c]]\n[[d]]\n[[e]]\n[[f]]\n[[g]]", 100);
    add_note(&state, "b.md", "[[a]]", 200);
    add_note(&state, "c.md", "", 210);
    add_note(&state, "d.md", "", 220);
    add_note(&state, "e.md", "", 230);
    add_note(&state, "f.md", "", 240);
    add_note(&state, "g.md", "", 250);
    add_note(&state, "orphan.md", "lonely", 300);

    let bytes = graph_session_open(&state, default_open("s1"))
        .await
        .expect("open");
    let d = decode_open(&bytes);
    assert!(!d.unchanged);
    assert_eq!(d.edge_count as usize, d.edges.len());
    assert_eq!(d.clusters.len(), d.node_count as usize);
    assert!(d.alpha > 0.9);
    assert!(!d.settled);
    assert_eq!(d.local_root_idx, -1);

    let a = path_index(&d, "a.md");
    let b = path_index(&d, "b.md");
    let tag = path_index(&d, "proj");
    let missing = path_index(&d, "missing");
    let orphan = path_index(&d, "orphan.md");

    assert_eq!(d.node_flags[tag] & 1, 1);
    assert_eq!(d.node_flags[missing] & 8, 8);
    assert_eq!(d.sizes[orphan], 8.0);
    assert!(d.sizes[a] > d.sizes[b]);
    assert!(d.landmark_scores[tag] > 1.0);
    assert_eq!(d.reveal_times[a], 100);
    assert_eq!(d.reveal_times[tag], 100);
    assert_eq!(d.reveal_times[missing], 100);

    let ab_flags: Vec<u8> = d
        .edges
        .iter()
        .zip(&d.edge_flags)
        .filter(|(&(u, v), _)| (u == a as u32 && v == b as u32) || (u == b as u32 && v == a as u32))
        .map(|(_, &f)| f)
        .collect();
    assert_eq!(ab_flags.len(), 2, "both directed edges must remain on wire");
    assert_eq!(ab_flags.iter().filter(|&&f| (f & 0x02) != 0).count(), 1);

    // Repeat open with identical revision/config hits compact unchanged=1 frame.
    let repeat = graph_session_open(&state, default_open("s1"))
        .await
        .expect("repeat open");
    let d_repeat = decode_open(&repeat);
    assert!(d_repeat.unchanged);
    assert_eq!(d_repeat.node_count, d.node_count);
    assert_eq!(d_repeat.positions, d.positions);
}

#[tokio::test]
async fn filters_and_ordered_color_groups_match_contract() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "work/a.md", "#alpha\n[[work/b]]", 10);
    add_note(&state, "work/b.md", "#beta", 20);
    add_note(&state, "personal/c.md", "plain", 30);
    add_note(&state, "work/img.png", "", 40);
    add_note(&state, "work/d.md", "[[ghost]]", 50);

    let mut args = default_open("f1");
    args.query = "tag:#alpha".into();
    args.show_tags = false;
    let d = decode_open(&graph_session_open(&state, args).await.expect("open"));
    assert!(d.paths.iter().any(|p| p == "work/a.md"));
    assert!(
        d.paths.iter().any(|p| p == "alpha"),
        "tag query keeps matching tag node visible even when show_tags=false"
    );
    assert!(!d.paths.iter().any(|p| p == "work/b.md"));

    let mut args2 = default_open("f2");
    args2.query = "path:work -path:img".into();
    args2.show_orphans = false;
    args2.show_tags = false;
    args2.hide_unresolved = true;
    args2.show_folders = true;
    args2.color_groups = vec![
        GraphColorGroupRule {
            query: "#beta".into(),
        },
        GraphColorGroupRule {
            query: "path:work".into(),
        },
    ];
    let d2 = decode_open(&graph_session_open(&state, args2).await.expect("open"));
    assert!(!d2.paths.iter().any(|p| p == "personal/c.md"));
    assert!(!d2.paths.iter().any(|p| p == "ghost"));
    let b = path_index(&d2, "work/b.md");
    let a = path_index(&d2, "work/a.md");
    assert_eq!(d2.color_group_indices[b], 0);
    assert_eq!(d2.color_group_indices[a], 1);

    let mut args3 = default_open("f3");
    args3.query = "-c".into();
    args3.show_tags = false;
    args3.color_groups = vec![GraphColorGroupRule {
        query: "-tag:alpha".into(),
    }];
    let d3 = decode_open(&graph_session_open(&state, args3).await.expect("open"));
    assert!(!d3.paths.iter().any(|p| p == "personal/c.md"));
    let a3 = path_index(&d3, "work/a.md");
    assert_eq!(d3.color_group_indices[a3], 255);
}

#[tokio::test]
async fn local_graph_bfs_respects_direction_depth_interlinks_and_root_size() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "root.md", "[[out]]", 10);
    add_note(&state, "out.md", "[[two]]", 20);
    add_note(&state, "in.md", "[[root]]\n[[out]]", 30);
    add_note(&state, "two.md", "", 40);

    let mut args = default_open("loc1");
    args.local = true;
    args.local_root = Some("root.md".into());
    args.local_depth = 1;
    args.local_forelinks = true;
    args.local_backlinks = false;
    let d = decode_open(&graph_session_open(&state, args).await.expect("open"));
    assert!(d.paths.iter().any(|p| p == "root.md"));
    assert!(d.paths.iter().any(|p| p == "out.md"));
    assert!(!d.paths.iter().any(|p| p == "in.md"));
    assert!(!d.paths.iter().any(|p| p == "two.md"));
    let r = d.local_root_idx as usize;
    assert_eq!(d.paths[r], "root.md");
    assert_eq!(d.sizes[r], 30.0);
    assert!(d.landmark_scores[r] >= 1000.0);

    let mut args2 = default_open("loc2");
    args2.local = true;
    args2.local_root = Some("root.md".into());
    args2.local_depth = 1;
    args2.local_forelinks = true;
    args2.local_backlinks = true;
    args2.local_interlinks = false;
    let d2 = decode_open(&graph_session_open(&state, args2).await.expect("open"));
    assert_eq!(d2.paths.len(), 3);
    assert!(
        d2.edges
            .iter()
            .all(|&(u, v)| u == d2.local_root_idx as u32 || v == d2.local_root_idx as u32),
        "interlinks=false keeps only edges touching local_root"
    );
}

#[tokio::test]
async fn incremental_edit_preserves_survivors_and_seeds_new_nodes_correctly() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "a.md", "[[b]]", 10);
    add_note(&state, "b.md", "[[c]]", 20);
    add_note(&state, "c.md", "", 30);

    let first = decode_open(
        &graph_session_open(&state, default_open("inc"))
            .await
            .expect("open"),
    );
    let mut last_step = None;
    for _ in 0..5 {
        let bytes = graph_session_step(
            &state,
            GraphSessionStepArgs {
                session_id: "inc".into(),
                pin: None,
                unpin: None,
                alpha_target: None,
                forces: None,
                reheat: None,
            },
        )
        .await
        .expect("step");
        last_step = Some(decode_step(&bytes));
    }
    let stepped = last_step.expect("stepped");
    assert!(stepped.alpha < 1.0);
    let mut old_pos = HashMap::new();
    let mut max_r = 0.0f32;
    for (i, path) in first.paths.iter().enumerate() {
        let x = stepped.positions[i * 2];
        let y = stepped.positions[i * 2 + 1];
        max_r = max_r.max(x.hypot(y));
        old_pos.insert(path.clone(), (x, y));
    }

    // Add a connected node and an unlinked orphan node.
    add_note(&state, "linked.md", "[[a]]", 40);
    add_note(&state, "unlinked.md", "", 50);

    let second = decode_open(
        &graph_session_open(&state, default_open("inc"))
            .await
            .expect("reopen"),
    );
    assert!(!second.unchanged);
    for (path, (x, y)) in &old_pos {
        let idx = path_index(&second, path);
        assert_eq!(second.positions[idx * 2], *x);
        assert_eq!(second.positions[idx * 2 + 1], *y);
    }

    let linked = path_index(&second, "linked.md");
    let (ax, ay) = old_pos["a.md"];
    let dist = (second.positions[linked * 2] - ax).hypot(second.positions[linked * 2 + 1] - ay);
    assert!(dist <= 16.0, "connected node should seed near neighbor, got {dist}");

    let unlinked = path_index(&second, "unlinked.md");
    let r = second.positions[unlinked * 2].hypot(second.positions[unlinked * 2 + 1]);
    let outer_delta = (3600.0_f32 / PI + max_r * max_r).sqrt() - max_r;
    assert!(
        r >= max_r - 1e-2 && r <= max_r + outer_delta + 1e-2,
        "unlinked node radius {r} must lie in [{max_r}, {}]",
        max_r + outer_delta
    );
}

#[tokio::test]
async fn step_pin_unpin_and_respawn_seed_restoration() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "a.md", "[[b]]", 10);
    add_note(&state, "b.md", "", 20);

    let opened = decode_open(
        &graph_session_open(&state, default_open("drag"))
            .await
            .expect("open"),
    );
    let a = path_index(&opened, "a.md");
    let pinned = decode_step(
        &graph_session_step(
            &state,
            GraphSessionStepArgs {
                session_id: "drag".into(),
                pin: Some(GraphPinArgs {
                    index: a as u32,
                    x: 42.0,
                    y: -17.0,
                }),
                unpin: None,
                alpha_target: Some(0.3),
                forces: None,
                reheat: None,
            },
        )
        .await
        .expect("pin step"),
    );
    assert_eq!(pinned.positions[a * 2], 42.0);
    assert_eq!(pinned.positions[a * 2 + 1], -17.0);
    assert!(!pinned.settled);

    let unpinned = decode_step(
        &graph_session_step(
            &state,
            GraphSessionStepArgs {
                session_id: "drag".into(),
                pin: None,
                unpin: Some(true),
                alpha_target: Some(0.0),
                forces: None,
                reheat: None,
            },
        )
        .await
        .expect("unpin step"),
    );
    assert_eq!(unpinned.node_count, 2);

    // Respawn recovery seed restores positions when opening a fresh session id.
    let mut respawn = default_open("respawn");
    respawn.seed_paths = Some(vec!["a.md".into(), "b.md".into()]);
    respawn.seed_positions = Some(vec![11.0, 22.0, 33.0, 44.0]);
    let restored = decode_open(&graph_session_open(&state, respawn).await.expect("respawn"));
    let ra = path_index(&restored, "a.md");
    let rb = path_index(&restored, "b.md");
    assert_eq!((restored.positions[ra * 2], restored.positions[ra * 2 + 1]), (11.0, 22.0));
    assert_eq!((restored.positions[rb * 2], restored.positions[rb * 2 + 1]), (33.0, 44.0));
}

#[tokio::test]
async fn session_cap_evicts_oldest_idle_close_and_rejects_stale_token() {
    let (_dir, state, source) = make_test_state();
    add_note(&state, "a.md", "hello", 10);

    for i in 0..=MAX_GRAPH_SESSIONS {
        let id = format!("sess-{i}");
        graph_session_open(&state, default_open(&id))
            .await
            .expect("open session");
    }
    {
        let session = state.session().expect("session");
        let cache = session.graph_sessions.lock();
        assert_eq!(cache.len(), MAX_GRAPH_SESSIONS);
        assert!(!cache.contains("sess-0"), "oldest idle session must be evicted");
        assert!(cache.contains(&format!("sess-{MAX_GRAPH_SESSIONS}")));
    }

    assert!(graph_session_close(
        &state,
        GraphSessionCloseArgs {
            session_id: "sess-1".into(),
        }
    )
    .expect("close"));
    assert!(!graph_session_close(
        &state,
        GraphSessionCloseArgs {
            session_id: "sess-1".into(),
        }
    )
    .expect("double close"));

    source.bump();
    assert!(graph_session_open(&state, default_open("stale")).await.is_err());
    assert!(graph_session_step(
        &state,
        GraphSessionStepArgs {
            session_id: "sess-2".into(),
            pin: None,
            unpin: None,
            alpha_target: None,
            forces: None,
            reheat: None,
        }
    )
    .await
    .is_err());
    assert!(graph_session_close(
        &state,
        GraphSessionCloseArgs {
            session_id: "sess-2".into(),
        }
    )
    .is_err());
}

#[tokio::test]
async fn layout_mode_auto_classic_map_and_edge_importance_order() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "c1/a.md", "[[c1/b]]\n[[c1/c]]\n[[c2/a]]", 10);
    add_note(&state, "c1/b.md", "[[c1/a]]", 20);
    add_note(&state, "c1/c.md", "[[c1/a]]", 30);
    add_note(&state, "c2/a.md", "[[c2/b]]\n[[c1/a]]", 40);
    add_note(&state, "c2/b.md", "[[c2/a]]", 50);
    add_note(&state, "leaf.md", "[[c1/a]]", 60);

    // 1. Auto picks Classic on small graphs.
    let mut auto_args = default_open("lm");
    auto_args.show_tags = false;
    auto_args.layout_mode = GraphLayoutMode::Auto;
    let d_auto = decode_open(&graph_session_open(&state, auto_args).await.expect("auto"));
    assert_eq!(d_auto.effective_mode, 0);
    {
        let session = state.session().expect("session");
        let cache = session.graph_sessions.lock();
        let entry = cache.entries.iter().find(|e| e.session_id == "lm").expect("entry");
        assert_eq!(entry.last_effective_mode, SessionMode::Classic);
    }

    // 2. Explicit Classic stays unchanged=false when switching from Auto.
    let mut classic_args = default_open("lm");
    classic_args.show_tags = false;
    classic_args.layout_mode = GraphLayoutMode::Classic;
    let d_classic = decode_open(&graph_session_open(&state, classic_args).await.expect("classic"));
    assert!(!d_classic.unchanged);
    assert_eq!(d_classic.effective_mode, 0);
    assert_eq!(d_classic.positions, d_auto.positions, "Auto on small graph matches Classic");

    // 3. Explicit Map emits a Folder overview frame with areas/links, no leaf dots.
    let mut map_args = default_open("lm");
    map_args.show_tags = false;
    map_args.layout_mode = GraphLayoutMode::Map;
    let d_map = decode_open(
        &graph_session_open(&state, map_args.clone())
            .await
            .expect("map"),
    );
    assert!(!d_map.unchanged);
    assert_eq!(d_map.effective_mode, 1);
    assert_eq!(d_map.map_areas.len(), d_map.node_count as usize);
    assert_eq!(d_map.map_weights.len(), d_map.edge_count as usize);
    assert!(d_map.map_areas.iter().all(|a| a.top_tags.is_empty()));
    let keys: Vec<&str> = d_map.map_areas.iter().map(|a| a.key.as_str()).collect();
    assert_eq!(keys, vec!["", "c1", "c2"]);
    assert_eq!(
        d_map.map_areas.iter().map(|a| a.label.as_str()).collect::<Vec<_>>(),
        vec!["Root", "c1", "c2"]
    );
    assert_eq!(d_map.map_areas[0].provenance, 1);
    assert_eq!(d_map.map_areas[1].provenance, 0);
    assert!(d_map.map_areas.iter().all(|a| a.member_count > 0));
    assert_eq!(d_map.map_weights.len(), d_map.edge_count as usize);
    assert!(d_map.map_areas.iter().all(|a| a.top_tags.is_empty()));
    assert!(d_map.node_count < d_classic.node_count, "Map must not emit leaf nodes");
    assert_eq!(d_map.visible_notes, 6);
    assert_eq!(d_map.lens, 0);
    {
        let session = state.session().expect("session");
        let cache = session.graph_sessions.lock();
        let entry = cache.entries.iter().find(|e| e.session_id == "lm").expect("entry");
        assert_eq!(entry.last_effective_mode, SessionMode::Map);
    }
    // Repeat open on Map returns the compact unchanged frame with area positions.
    let repeat = decode_open(
        &graph_session_open(&state, map_args)
            .await
            .expect("map repeat"),
    );
    assert!(repeat.unchanged);
    assert_eq!(repeat.positions, d_map.positions);

    // 4. Verify importance-ordered edge packing in the Classic frame.
    let mut seen_dup = false;
    let mut prev_score = f32::INFINITY;
    let d = d_classic;
    for (&(u, v), &flag) in d.edges.iter().zip(&d.edge_flags) {
        let is_dup = (flag & 0x02) != 0;
        if is_dup {
            seen_dup = true;
            continue;
        }
        assert!(
            !seen_dup,
            "non-duplicate edge ({u}, {v}) appeared after a reverse duplicate"
        );
        let su = d.landmark_scores[u as usize];
        let sv = d.landmark_scores[v as usize];
        let score = su.max(sv) + 0.35 * su.min(sv);
        assert!(
            score <= prev_score + 1e-5,
            "unique edges must be sorted descending by importance: {score} > {prev_score}"
        );
        prev_score = score;
    }
    assert!(seen_dup, "expected at least one reverse duplicate edge in fixture");
}

#[test]
fn auto_mode_thresholds_hysteresis_local_and_manual_override() {
    use SessionMode::*;
    // Below both enter thresholds -> Classic.
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 5_000, 12_000, false, None), Classic);
    // Either enter threshold crossed -> Map.
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 5_001, 0, false, None), Map);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 0, 12_001, false, None), Map);
    // Previously Map: stays Map until both exit thresholds are undercut.
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 4_500, 9_500, false, Some(Map)), Map);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 3_999, 9_500, false, Some(Map)), Map);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 4_500, 8_999, false, Some(Map)), Map);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 3_999, 8_999, false, Some(Map)), Classic);
    // Manual overrides win, except local graphs always use Classic.
    assert_eq!(resolve_session_mode(GraphLayoutMode::Map, 1, 0, false, None), Map);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Classic, 99_999, 999_999, false, None), Classic);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Map, 99_999, 999_999, true, None), Classic);
    assert_eq!(resolve_session_mode(GraphLayoutMode::Auto, 99_999, 999_999, true, Some(Map)), Classic);
}

#[tokio::test]
async fn map_auto_lens_prefers_folders_then_tags_then_communities() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "a.md", "#alpha\n[[b]]", 10);
    add_note(&state, "b.md", "#alpha\n[[c]]", 20);
    add_note(&state, "c.md", "#alpha\n[[a]]", 30);
    let mut args = default_open("lens-tags");
    args.show_tags = false;
    args.layout_mode = GraphLayoutMode::Map;
    args.lens = None;
    let d = decode_open(&graph_session_open(&state, args).await.expect("tags map"));
    assert_eq!(d.effective_mode, 1);
    assert_eq!(d.lens, 1, "flat tagged vault should auto-select Tags");
    assert_eq!(d.map_areas.len(), 1);
    assert_eq!(d.map_areas[0].label, "#alpha");
    assert_eq!(d.map_areas[0].provenance, 4);

    let (_dir2, state2, _src2) = make_test_state();
    add_note(&state2, "a.md", "[[b]]", 10);
    add_note(&state2, "b.md", "[[a]]", 20);
    add_note(&state2, "c.md", "[[a]]", 30);
    let mut args2 = default_open("lens-communities");
    args2.layout_mode = GraphLayoutMode::Map;
    args2.lens = None;
    let d2 = decode_open(
        &graph_session_open(&state2, args2)
            .await
            .expect("communities map"),
    );
    assert_eq!(d2.lens, 2, "flat untagged vault should auto-select Communities");
    assert!(d2.map_areas.iter().all(|a| a.provenance == 3));
    assert_eq!(d2.map_areas[0].label, "Community 1");

    // Explicit lens overrides the automatic heuristic.
    let mut args3 = default_open("lens-explicit");
    args3.layout_mode = GraphLayoutMode::Map;
    args3.lens = Some(GraphMapLens::Folders);
    let d3 = decode_open(&graph_session_open(&state, args3).await.expect("folders map"));
    assert_eq!(d3.lens, 0);
    assert_eq!(d3.map_areas[0].label, "Root");
}

#[tokio::test]
async fn snapshot_cache_hits_on_filter_toggle_and_invalidates_on_revision_bump() {
    let (_dir, state, _src) = make_test_state();
    add_note(&state, "a.md", "#tag1\n[[b]]", 10);
    add_note(&state, "b.md", "[[a]]", 20);
    add_note(&state, "orphan.md", "", 30);

    let session = state.session().expect("session");
    let (snap1, rev1) = build_snapshot(&session, &state.cached_tree).expect("snap1");

    // Toggle filter flags through graph_session_open: snapshot cache must stay the exact same Arc.
    let mut args = default_open("snap-cache");
    args.show_orphans = false;
    let _ = graph_session_open(&state, args).await.expect("open no orphans");
    let (snap2, rev2) = build_snapshot(&session, &state.cached_tree).expect("snap2");
    assert_eq!(rev1, rev2);
    assert!(
        Arc::ptr_eq(&snap1, &snap2),
        "filter toggle must reuse cached Arc<GraphSnapshot>"
    );

    // Mutate vault -> revision bumps -> snapshot cache must rebuild.
    add_note(&state, "c.md", "[[a]]", 40);
    let (snap3, rev3) = build_snapshot(&session, &state.cached_tree).expect("snap3");
    assert_ne!(rev1, rev3);
    assert!(
        !Arc::ptr_eq(&snap1, &snap3),
        "revision bump must invalidate cached Arc<GraphSnapshot>"
    );
}

#[test]
fn fast_path_filtering_matches_lowered_query_path() {
    use basalt_vault::{GraphNodeMeta, GraphSnapshot};

    let nodes = vec![
        GraphNodeMeta {
            path: "Notes/Alpha.md".into(),
            tags: vec!["work".into()],
            is_tag: false,
            is_folder: false,
            is_attachment: false,
            is_unresolved: false,
            leaf_kind: Some(basalt_types::DocumentKind::Markdown),
            cluster: 0,
        },
        GraphNodeMeta {
            path: "Notes/Beta.md".into(),
            tags: vec!["home".into()],
            is_tag: false,
            is_folder: false,
            is_attachment: false,
            is_unresolved: false,
            leaf_kind: Some(basalt_types::DocumentKind::Markdown),
            cluster: 0,
        },
        GraphNodeMeta {
            path: "work".into(),
            tags: vec![],
            is_tag: true,
            is_folder: false,
            is_attachment: false,
            is_unresolved: false,
            leaf_kind: None,
            cluster: 0,
        },
        GraphNodeMeta {
            path: "Orphan.md".into(),
            tags: vec![],
            is_tag: false,
            is_folder: false,
            is_attachment: false,
            is_unresolved: false,
            leaf_kind: Some(basalt_types::DocumentKind::Markdown),
            cluster: 0,
        },
    ];
    let snap = GraphSnapshot {
        node_count: nodes.len() as u32,
        nodes,
        edges: vec![0, 1, 1, 0, 0, 2],
        edge_weights: vec![1.0; 3],
        times: vec![10, 20, 0, 30],
    };

    let mut args_fast = default_open("fast");
    args_fast.show_tags = true;
    args_fast.show_orphans = false;
    let fast = filter::build_filtered_graph(&snap, &args_fast);

    // Dummy non-matching color rule forces need_lower=true while passing every node.
    let mut args_lower = args_fast.clone();
    args_lower.color_groups = vec![GraphColorGroupRule {
        query: "path:__never_matches__".into(),
    }];
    let lowered = filter::build_filtered_graph(&snap, &args_lower);

    assert_eq!(fast.paths, lowered.paths);
    assert_eq!(fast.sizes, lowered.sizes);
    assert_eq!(fast.landmark_scores, lowered.landmark_scores);
    assert_eq!(fast.reveal_times, lowered.reveal_times);
    assert_eq!(fast.node_flags, lowered.node_flags);
    assert_eq!(fast.directed_edges, lowered.directed_edges);
    assert_eq!(fast.edge_flags, lowered.edge_flags);
    assert_eq!(fast.sim_edges, lowered.sim_edges);
    assert_eq!(fast.sim_degrees, lowered.sim_degrees);
    assert_eq!(fast.color_group_indices, vec![255u8; fast.paths.len()]);
    assert_eq!(fast.color_group_indices, lowered.color_group_indices);
}

#[test]
fn parallel_edge_importance_sort_is_deterministic_and_exact() {
    let n = 600usize;
    let mut directed_edges = Vec::with_capacity(6_000);
    let mut edge_flags = Vec::with_capacity(6_000);
    for i in 0..6_000usize {
        let u = (i * 37 % n) as u32;
        let v = ((i * 91 + 13) % n) as u32;
        directed_edges.push((u, v));
        edge_flags.push(if i % 3 == 0 { 0x02 } else { 0x00 });
    }
    let landmark_scores: Vec<f32> = (0..n).map(|i| ((i * 17) % 50) as f32).collect();
    let clusters: Vec<u32> = (0..n).map(|i| (i % 5) as u32).collect();

    let mut filtered = filter::FilteredGraph {
        paths: (0..n).map(|i| format!("n{i}.md")).collect(),
        tags: vec![Vec::new(); n],
        sizes: vec![10.0; n],
        landmark_scores: landmark_scores.clone(),
        reveal_times: vec![0; n],
        clusters: clusters.clone(),
        color_group_indices: vec![255; n],
        node_flags: vec![0; n],
        directed_edges: directed_edges.clone(),
        edge_flags: edge_flags.clone(),
        sim_edges: Vec::new(),
        sim_degrees: vec![0; n],
        local_root_idx: None,
    };
    filter::sort_edges_by_importance(&mut filtered);

    // Reference sequential sort matching the original comparator contract.
    let mut expected: Vec<(u32, u32, u8)> = directed_edges
        .into_iter()
        .zip(edge_flags)
        .map(|((u, v), f)| (u, v, f))
        .collect();
    expected.sort_unstable_by(|&(u1, v1, f1), &(u2, v2, f2)| {
        let rev1 = (f1 & 0x02) != 0;
        let rev2 = (f2 & 0x02) != 0;
        rev1.cmp(&rev2)
            .then_with(|| {
                let s = |u: u32, v: u32| {
                    let su = landmark_scores[u as usize];
                    let sv = landmark_scores[v as usize];
                    su.max(sv) + 0.35 * su.min(sv)
                };
                s(u2, v2).total_cmp(&s(u1, v1))
            })
            .then_with(|| (u1, v1).cmp(&(u2, v2)))
    });

    let actual: Vec<(u32, u32, u8)> = filtered
        .directed_edges
        .into_iter()
        .zip(filtered.edge_flags)
        .map(|((u, v), f)| (u, v, f))
        .collect();
    assert_eq!(actual, expected);
}

#[tokio::test]
#[ignore]
async fn bench_synthetic_25k_graph_session_open() {
    use basalt_vault::{GraphNodeMeta, GraphSnapshot};
    use std::time::Instant;

    let n = 25_000usize;
    let e_count = 180_000usize;
    let nodes: Vec<GraphNodeMeta> = (0..n)
        .map(|i| GraphNodeMeta {
            path: format!("notes/folder_{}/note_{i}.md", i % 50),
            tags: if i % 4 == 0 {
                vec![format!("tag{}", i % 20)]
            } else {
                Vec::new()
            },
            is_tag: i % 100 == 0,
            is_folder: false,
            is_attachment: false,
            is_unresolved: i % 50 == 0,
            leaf_kind: Some(basalt_types::DocumentKind::Markdown),
            cluster: 0,
        })
        .collect();
    let mut edges = Vec::with_capacity(e_count * 2);
    let mut x = 0x1234_5678_9abc_def0u64;
    for i in 0..e_count {
        x = x.wrapping_mul(6364136223846793005).wrapping_add(1);
        let u = (i % n) as u32;
        let v = ((x >> 32) as usize % n) as u32;
        if u != v {
            edges.push(u);
            edges.push(v);
        }
    }
    let edge_pairs = edges.len() / 2;
    let snap = Arc::new(GraphSnapshot {
        node_count: nodes.len() as u32,
        nodes,
        edges,
        edge_weights: vec![1.0; edge_pairs],
        times: (0..n).map(|i| i as u32).collect(),
    });

    let (_dir, state, _src) = make_test_state();
    let session = state.session().expect("session");
    let rev = current_revision(&session);
    *session.graph_snapshot_cache.lock() = Some((rev, Arc::clone(&snap)));

    // 1. Cold open (snapshot already in cache, cold filter + Louvain + sort + ForceGraph + encode)
    let mut args = default_open("bench-25k");
    args.layout_mode = GraphLayoutMode::Map;
    let t0 = Instant::now();
    let cold_bytes = graph_session_open(&state, args.clone())
        .await
        .expect("cold open");
    let cold_ms = t0.elapsed().as_secs_f64() * 1000.0;

    // 2. Color-group / force toggle (hits snapshot cache + community cache + incremental seed)
    let mut toggle_args = args.clone();
    toggle_args.color_groups = vec![GraphColorGroupRule {
        query: "path:folder_1".into(),
    }];
    let t1 = Instant::now();
    let toggle_bytes = graph_session_open(&state, toggle_args)
        .await
        .expect("toggle color group");
    let toggle_ms = t1.elapsed().as_secs_f64() * 1000.0;

    // 3. Topology toggle (hide_unresolved: hits snapshot cache, misses community cache)
    let mut topo_args = args;
    topo_args.hide_unresolved = true;
    let t2 = Instant::now();
    let topo_bytes = graph_session_open(&state, topo_args)
        .await
        .expect("toggle hide_unresolved");
    let topo_ms = t2.elapsed().as_secs_f64() * 1000.0;

    // 4. Filter/sort/encode breakdown on cached snapshot
    let t_filter = Instant::now();
    let _filtered = filter::build_filtered_graph(&snap, &default_open("bench-breakdown"));
    let filter_ms = t_filter.elapsed().as_secs_f64() * 1000.0;

    eprintln!(
        "25k/180k bench: cold_open={cold_ms:.1}ms ({}B), color_toggle={toggle_ms:.1}ms ({}B), topo_toggle={topo_ms:.1}ms ({}B), filter_only={filter_ms:.1}ms",
        cold_bytes.len(),
        toggle_bytes.len(),
        topo_bytes.len()
    );
}
