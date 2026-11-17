use basalt_tables::execute_query;
use basalt_vault::Vault;
use criterion::{criterion_group, criterion_main, BenchmarkId, Criterion};

fn populate_vault(size: usize) -> Vault {
    let mut vault = Vault::new();
    for i in 0..size {
        let path = format!("notes/note-{}.md", i);
        let tags = if i % 3 == 0 { "#work" } else { "#personal" };
        let priority = i % 5;
        let label_count = (i % 3) + 1;
        let labels_yaml: String = (0..label_count)
            .map(|l| format!("l{}", l))
            .collect::<Vec<_>>()
            .join(", ");
        let content = format!(
            "---\npriority: {}\nlabels: [{}]\n---\n# Note {}\n\nTags: {}\n\nSome content.\n",
            priority, labels_yaml, i, tags
        );
        vault.add_note(&path, &content);
    }
    vault
}

const TABLE_QUERIES: &[(&str, &str)] = &[
    ("table_from_tag", "TABLE file.name FROM #work"),
    ("list_sort_limit", "LIST SORT file.name ASC LIMIT 50"),
    // ADR-037 Benchmark 1: Scan & Filter over notes
    (
        "scan_and_filter",
        "TABLE file.name, priority WHERE priority = 2",
    ),
    // ADR-037 Benchmark 2: Sort & Top-K Limit
    (
        "sort_limit",
        "TABLE file.name, priority SORT priority DESC LIMIT 20",
    ),
];

const AGGREGATION_QUERIES: &[(&str, &str)] = &[
    (
        "group_by_count",
        "TABLE priority, count(rows) FROM #work GROUP BY priority",
    ),
    (
        "group_by_sum",
        "TABLE priority, sum(rows.priority) FROM #work GROUP BY priority",
    ),
    (
        "flatten_then_group_by",
        "TABLE p, count(rows) FROM #work FLATTEN priority AS \"p\" GROUP BY p",
    ),
    (
        "where_numeric",
        "TABLE file.name FROM #work WHERE priority > 2",
    ),
    (
        "flatten_list_group_by",
        "TABLE label, count(rows) FROM #work FLATTEN labels AS \"label\" GROUP BY label",
    ),
    (
        "where_contains_list",
        "TABLE file.name FROM #work WHERE contains(labels, \"l0\")",
    ),
];

fn populate_vault_with_dates(size: usize) -> Vault {
    let mut vault = Vault::new();
    for i in 0..size {
        let path = format!("notes/note-{i}.md");
        let due = format!(
            "20{:02}-{:02}-{:02}",
            23 + (i % 3),
            (i % 12) + 1,
            (i % 28) + 1
        );
        let content = format!("---\ndue: {due}\n---\n# Note {i}\n\nSome content.\n");
        vault.add_note(&path, &content);
    }
    vault
}

const DATE_SORT_QUERIES: &[(&str, &str)] = &[
    (
        "sort_date_asc",
        "TABLE file.name, due SORT due ASC LIMIT 20",
    ),
    (
        "sort_date_desc",
        "TABLE file.name, due SORT due DESC LIMIT 20",
    ),
];

fn bench_date_sort(c: &mut Criterion) {
    let mut group = c.benchmark_group("date_sort");
    for size in [5_000, 25_000] {
        let vault = populate_vault_with_dates(size);
        for &(name, query) in DATE_SORT_QUERIES {
            group.bench_with_input(BenchmarkId::new(name, size), &vault, |b, v| {
                b.iter(|| execute_query(v, query).unwrap());
            });
        }
    }
    group.finish();
}
fn bench_table_query(c: &mut Criterion) {
    let mut group = c.benchmark_group("query_execution");
    for size in [1_000, 5_000, 25_000] {
        let vault = populate_vault(size);
        for &(name, query) in TABLE_QUERIES {
            group.bench_with_input(BenchmarkId::new(name, size), &vault, |b, v| {
                b.iter(|| execute_query(v, query).unwrap());
            });
        }
    }
    group.finish();
}

fn bench_aggregation(c: &mut Criterion) {
    let mut group = c.benchmark_group("aggregation");
    for size in [5_000, 25_000] {
        let vault = populate_vault(size);
        for &(name, query) in AGGREGATION_QUERIES {
            group.bench_with_input(BenchmarkId::new(name, size), &vault, |b, v| {
                b.iter(|| execute_query(v, query).unwrap());
            });
        }
    }
    group.finish();
}

criterion_group!(
    benches,
    bench_table_query,
    bench_aggregation,
    bench_date_sort
);
criterion_main!(benches);
