use std::path::Path;
use std::time::Instant;

fn parse_kb(line: &str) -> u64 {
    line.split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0)
}

fn read_proc_memory() -> (u64, u64, u64) {
    let mut rss = 0;
    let mut pss = 0;
    let mut uss = 0;
    if let Ok(content) = std::fs::read_to_string("/proc/self/smaps_rollup") {
        for line in content.lines() {
            if line.starts_with("Rss:") {
                rss = parse_kb(line);
            } else if line.starts_with("Pss:") {
                pss = parse_kb(line);
            } else if line.starts_with("Private_Clean:") || line.starts_with("Private_Dirty:") {
                uss += parse_kb(line);
            }
        }
    }
    (rss, pss, uss)
}

fn calculate_markdown_size(path: &Path) -> (u64, usize) {
    let mut total_bytes = 0u64;
    let mut count = 0;
    for entry in ignore::WalkBuilder::new(path).build().flatten() {
        if !(entry.file_type().is_some_and(|ft| ft.is_file())
            && entry.path().extension().and_then(|ext| ext.to_str()) == Some("md"))
        {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            total_bytes += meta.len();
            count += 1;
        }
    }
    (total_bytes, count)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: vault_profile <vault_path>");
        std::process::exit(1);
    }
    let vault_path = std::path::PathBuf::from(&args[1]);
    if !vault_path.is_dir() {
        eprintln!("Error: '{}' is not a valid directory", vault_path.display());
        std::process::exit(1);
    }

    let (initial_rss, initial_pss, initial_uss) = read_proc_memory();
    let (raw_markdown_bytes, md_file_count) = calculate_markdown_size(&vault_path);

    // 1. Cold Indexing
    let t0 = Instant::now();
    let vault = basalt_vault::indexer::index_directory(&vault_path);
    let cold_index_ms = t0.elapsed().as_secs_f64() * 1000.0;

    let (indexed_rss, indexed_pss, indexed_uss) = read_proc_memory();

    // 2. Flat Tree Construction
    let t1 = Instant::now();
    let flat_tree = basalt_vault::build_flat_tree(&vault, &vault_path);
    let build_flat_tree_ms = t1.elapsed().as_secs_f64() * 1000.0;

    let t1b = Instant::now();
    let fast_tree = basalt_vault::fast_scan_flat_tree(&vault_path);
    let fast_scan_tree_ms = t1b.elapsed().as_secs_f64() * 1000.0;

    // 3. Graph Snapshot
    let t2 = Instant::now();
    let graph = basalt_vault::build_graph_snapshot(&vault, &vault_path, &flat_tree)
        .expect("graph snapshot failed");
    let graph_snapshot_ms = t2.elapsed().as_secs_f64() * 1000.0;

    // 4. Persistence to Redb & Reload
    let temp_dir = tempfile::tempdir().expect("failed to create tempdir");
    let db_path = temp_dir.path().join("vault.redb");
    let db = basalt_vault::VaultDb::open_or_create(&db_path).expect("failed to create redb");

    let t3 = Instant::now();
    db.persist_vault(&vault, &vault_path)
        .expect("persist_vault failed");
    let persist_vault_ms = t3.elapsed().as_secs_f64() * 1000.0;
    let db_size_bytes = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);

    let mut restored_vault = basalt_vault::Vault::new();
    let t4 = Instant::now();
    db.populate_vault(&mut restored_vault)
        .expect("populate_vault failed");
    let populate_vault_ms = t4.elapsed().as_secs_f64() * 1000.0;

    let t5 = Instant::now();
    let warm_tree = basalt_vault::build_flat_tree_warm(&restored_vault, &vault_path);
    let build_warm_tree_ms = t5.elapsed().as_secs_f64() * 1000.0;

    let json_output = serde_json::json!({
        "vault_path": vault_path.to_string_lossy(),
        "notes_count": vault.note_count(),
        "markdown_files_on_disk": md_file_count,
        "assets_count": vault.asset_index.len(),
        "raw_markdown_bytes": raw_markdown_bytes,
        "raw_markdown_mb": (raw_markdown_bytes as f64) / (1024.0 * 1024.0),
        "db_size_bytes": db_size_bytes,
        "db_size_mb": (db_size_bytes as f64) / (1024.0 * 1024.0),
        "db_expansion_ratio_pct": if raw_markdown_bytes > 0 {
            ((db_size_bytes as f64) / (raw_markdown_bytes as f64)) * 100.0
        } else {
            0.0
        },
        "timings_ms": {
            "cold_index": cold_index_ms,
            "build_flat_tree": build_flat_tree_ms,
            "fast_scan_flat_tree": fast_scan_tree_ms,
            "graph_snapshot": graph_snapshot_ms,
            "persist_vault_redb": persist_vault_ms,
            "populate_vault_redb": populate_vault_ms,
            "build_warm_flat_tree": build_warm_tree_ms,
        },
        "graph_stats": {
            "nodes": graph.nodes.len(),
            "edges": graph.edges.len(),
        },
        "flat_tree_stats": {
            "nodes": flat_tree.len(),
            "fast_nodes": fast_tree.len(),
            "warm_nodes": warm_tree.len(),
        },
        "memory_mb": {
            "initial_rss": (initial_rss as f64) / 1024.0,
            "initial_pss": (initial_pss as f64) / 1024.0,
            "initial_uss": (initial_uss as f64) / 1024.0,
            "post_index_rss": (indexed_rss as f64) / 1024.0,
            "post_index_pss": (indexed_pss as f64) / 1024.0,
            "post_index_uss": (indexed_uss as f64) / 1024.0,
            "net_index_rss": ((indexed_rss.saturating_sub(initial_rss)) as f64) / 1024.0,
            "net_index_uss": ((indexed_uss.saturating_sub(initial_uss)) as f64) / 1024.0,
        }
    });

    println!("{}", serde_json::to_string_pretty(&json_output).unwrap());
}
