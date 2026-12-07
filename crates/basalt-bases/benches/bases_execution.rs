use std::collections::HashMap;
use std::hint::black_box;

use basalt_bases::{
    run_base, run_base_with_search, run_folder_base, run_folder_base_with_state, BaseQuerySession,
    FolderBaseSort, FolderBaseState, FolderSortDirection,
};
use basalt_vault::Vault;
use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion};

fn populate_base_vault(size: usize) -> Vault {
    let mut vault = Vault::new();
    vault.begin_note_batch();
    for i in 0..size {
        let bucket = i % 20;
        let path = format!("projects/sub-{bucket}/note-{i}.md");
        let status = match i % 3 {
            0 => "open",
            1 => "active",
            _ => "done",
        };
        let priority = (i % 5) + 1;
        let score = (i % 100) + 1;
        let title_tag = if i % 4 == 0 { "roadmap" } else { "backlog" };
        let content = format!(
            "---\nstatus: {status}\npriority: {priority}\nscore: {score}\n---\n# Note {i} ({title_tag})\n\nBody paragraph for note {i}.\n"
        );
        vault.add_note(&path, &content);
    }
    vault.end_note_batch();
    vault
}

fn populate_folder_vault(
    total_notes: usize,
    immediate_files: usize,
    immediate_subfolders: usize,
) -> (Vault, FolderBaseState, HashMap<String, FolderBaseState>) {
    let mut vault = Vault::new();
    vault.begin_note_batch();

    let mut manual_order = Vec::with_capacity(immediate_files + immediate_subfolders);
    for i in 0..immediate_files {
        let name = if i % 5 == 0 {
            format!("alpha-note-{i}.md")
        } else {
            format!("item-{i:04}.md")
        };
        let path = format!("target/{name}");
        let content = format!(
            "---\nstatus: open\npriority: {}\n---\n# Item {i}\n\nSummary text.\n",
            (i % 5) + 1
        );
        vault.add_note(&path, &content);
        manual_order.push(name);
    }

    let mut subfolder_states = HashMap::new();
    for sub in 0..immediate_subfolders {
        let sub_name = format!("folder-{sub:02}");
        manual_order.push(sub_name.clone());
        let mut child_order = Vec::new();
        for c in 0..8 {
            let child_name = format!("child-{c}.md");
            let path = format!("target/{sub_name}/{child_name}");
            let content = format!("# Child {c}\n\nInside {sub_name}.\n");
            vault.add_note(&path, &content);
            child_order.push(child_name);
        }
        subfolder_states.insert(
            format!("target/{sub_name}"),
            FolderBaseState {
                manual_order: Some(child_order),
                ..Default::default()
            },
        );
    }

    let accounted = immediate_files + immediate_subfolders * 8;
    for i in accounted..total_notes {
        let path = format!("archive/bucket-{}/bg-{i}.md", i % 25);
        vault.add_note(&path, "# Background note\n\nContent.\n");
    }

    vault.end_note_batch();

    // Reverse manual_order so manual sort performs non-trivial permutation work.
    manual_order.reverse();
    let folder_state = FolderBaseState {
        view_type: Some("cards".to_string()),
        sort: Some(vec![FolderBaseSort {
            property: "manual".to_string(),
            direction: FolderSortDirection::Asc,
        }]),
        folders_first: Some(false),
        manual_order: Some(manual_order),
    };

    (vault, folder_state, subfolder_states)
}

const BASE_FILTER_SORT_YAML: &str = r#"
filters:
  and:
    - status == "open"
    - priority >= 2
formulas:
  weighted: score * 2
properties:
  status:
    displayName: Status
  priority:
    displayName: Priority
views:
  - type: table
    name: Open Queue
    order:
      - file.name
      - status
      - priority
      - formula.weighted
    sort:
      - property: priority
        direction: DESC
      - property: file.name
        direction: ASC
"#;

const BASE_GROUPED_YAML: &str = r#"
views:
  - type: table
    name: By Status
    order:
      - file.name
      - status
      - priority
    groupBy:
      property: status
      direction: ASC
    summaries:
      priority: Sum
"#;

fn bench_run_base(c: &mut Criterion) {
    let mut group = c.benchmark_group("bases_run_base");
    for &size in &[1_000usize, 5_000, 25_000] {
        let vault = populate_base_vault(size);
        group.bench_with_input(BenchmarkId::new("filter_and_sort", size), &size, |b, _| {
            b.iter(|| {
                let res = run_base(
                    black_box(&vault),
                    black_box(BASE_FILTER_SORT_YAML),
                    Some("Open Queue"),
                    Some("projects/open.base"),
                    0,
                    200,
                )
                .expect("run_base");
                black_box(res.total);
            });
        });
        group.bench_with_input(
            BenchmarkId::new("filter_with_search", size),
            &size,
            |b, _| {
                b.iter(|| {
                    let res = run_base_with_search(
                        black_box(&vault),
                        black_box(BASE_FILTER_SORT_YAML),
                        Some("Open Queue"),
                        Some("projects/open.base"),
                        0,
                        200,
                        Some("roadmap"),
                    )
                    .expect("run_base_with_search");
                    black_box(res.total);
                });
            },
        );
        group.bench_with_input(BenchmarkId::new("grouped_summary", size), &size, |b, _| {
            b.iter(|| {
                let res = run_base(
                    black_box(&vault),
                    black_box(BASE_GROUPED_YAML),
                    Some("By Status"),
                    Some("projects/grouped.base"),
                    0,
                    200,
                )
                .expect("run_base grouped");
                black_box(res.groups.len());
            });
        });

        let mut session = BaseQuerySession::new(
            &vault,
            BASE_FILTER_SORT_YAML,
            Some("Open Queue"),
            Some("projects/open.base"),
            None,
        )
        .expect("session");
        group.bench_with_input(
            BenchmarkId::new("session_scroll_window", size),
            &size,
            |b, _| {
                b.iter(|| {
                    let res = session
                        .window(black_box(250), black_box(60))
                        .expect("window");
                    black_box(res.shown);
                });
            },
        );
        let delta_path = "projects/sub-0/note-0.md";
        group.bench_with_input(
            BenchmarkId::new("session_single_file_delta", size),
            &size,
            |b, _| {
                b.iter(|| {
                    session
                        .apply_file_delta(black_box(&vault), black_box(delta_path))
                        .expect("delta");
                    let res = session.window(0, 60).expect("window");
                    black_box(res.total);
                });
            },
        );
    }
    group.finish();
}

fn bench_folder_base(c: &mut Criterion) {
    let mut group = c.benchmark_group("bases_folder_base");
    for &(vault_size, immediate_files, immediate_subs) in &[
        (5_000usize, 100usize, 16usize),
        (25_000usize, 500usize, 24usize),
        (25_000usize, 1_500usize, 32usize),
    ] {
        let label = format!("{vault_size}notes_{immediate_files}files_{immediate_subs}subs");
        let (vault, folder_state, sub_states) =
            populate_folder_vault(vault_size, immediate_files, immediate_subs);

        group.bench_with_input(
            BenchmarkId::new("virtual_default", &label),
            &label,
            |b, _| {
                b.iter(|| {
                    let res = run_folder_base(
                        black_box(&vault),
                        None,
                        "target",
                        None,
                        None,
                        None,
                        None,
                        0,
                        200,
                    )
                    .expect("run_folder_base");
                    black_box(res.total);
                });
            },
        );

        group.bench_with_input(
            BenchmarkId::new("manual_order_with_state", &label),
            &label,
            |b, _| {
                b.iter(|| {
                    let eval = run_folder_base_with_state(
                        black_box(&vault),
                        None,
                        "target",
                        None,
                        None,
                        None,
                        None,
                        0,
                        200,
                        None,
                        Some(black_box(&folder_state)),
                        black_box(&sub_states),
                    )
                    .expect("run_folder_base_with_state");
                    black_box(eval.result.shown);
                });
            },
        );
    }
    group.finish();
}

criterion_group!(benches, bench_run_base, bench_folder_base);
criterion_main!(benches);
