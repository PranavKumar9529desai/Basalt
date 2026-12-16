use std::hint::black_box;

use basalt_bases::{run_base, run_base_with_search, BaseQuerySession};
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

criterion_group!(benches, bench_run_base);
criterion_main!(benches);
