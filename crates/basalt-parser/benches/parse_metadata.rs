use std::hint::black_box;

use basalt_parser::{extract_metadata, parse_frontmatter};
use criterion::{criterion_group, criterion_main, Criterion, Throughput};

const TAGS: &[&str] = &[
    "project",
    "meeting",
    "idea",
    "todo",
    "reference",
    "archive",
    "draft",
];

fn generate_docs(count: usize) -> Vec<String> {
    (0..count)
        .map(|i| {
            let t1 = TAGS[i % TAGS.len()];
            let t2 = TAGS[(i * 3) % TAGS.len()];
            let link1 = format!("note-{:04}", (i + 1) % count);
            let link2 = format!("note-{:04}", (i + 7) % count);
            format!(
                "---\ntitle: Note {i}\ncreated: 2024-01-01\ntags: [{t1}, {t2}]\n---\n\
                 # Note {i}\n\n\
                 This is the content of note {i}. It contains #{t1} and #{t2} tags.\n\
                 See also [[{link1}]] and [[{link2}]] for more information.\n\n\
                 ## References\n\n\
                 - Related to {link1}\n\
                 - See {link2} for context\n\n\
                 ## Tags\n\
                 #{t1} #{t2}\n"
            )
        })
        .collect()
}

/// Task-heavy corpus: the plain corpus above contains no checkbox lines, so
/// it exercises none of the task-scan cost (signifiers, task-scoped inline
/// fields, section finalization). Each note carries 25 signed tasks plus a
/// fenced fake task, mirroring the vault shape the scanner actually sees.
fn generate_task_docs(count: usize) -> Vec<String> {
    const STATUSES: &[&str] = &[" ", "x", "/", "?"];
    const PRIORITIES: &[&str] = &["🔺", "⏫", "🔼", "🔽", "⏬", ""];
    (0..count)
        .map(|i| {
            let mut doc = format!(
                "---\ntitle: Note {i}\ncreated: 2024-01-01\ntags: [dsa, graphs]\n---\n\
                 # Note {i}\n\n\
                 Intro prose for note {i} with #dsa and [[note-{:04}]].\n\n\
                 ## Problems\n",
                (i + 1) % count
            );
            for t in 0..25 {
                let status = STATUSES[t % STATUSES.len()];
                let priority = PRIORITIES[(i + t) % PRIORITIES.len()];
                let prio = if priority.is_empty() {
                    String::new()
                } else {
                    format!(" {priority}")
                };
                let recurrence = if t % 3 == 0 { " 🔁every week" } else { "" };
                let day = (t % 28) + 1;
                doc.push_str(&format!(
                    "- [{status}] Solve problem {t} for note {i}{prio} 📅2026-12-{day:02}{recurrence} \
                     #dsa Difficulty:: {} [score:: {}]\n",
                    if t % 2 == 0 { "hard" } else { "easy" },
                    t * 2,
                ));
            }
            doc.push_str("```\n- [ ] not a task in fence #fake\n```\n");
            doc
        })
        .collect()
}

fn bench_parse_metadata(c: &mut Criterion) {
    let docs = generate_docs(1000);
    let mut group = c.benchmark_group("parse_metadata");
    group.throughput(Throughput::Elements(docs.len() as u64));
    group.bench_function("seq_1k", |b| {
        b.iter(|| {
            for doc in &docs {
                black_box(extract_metadata(doc));
            }
        })
    });
    group.bench_function("parse_frontmatter_1k", |b| {
        b.iter(|| {
            for doc in &docs {
                black_box(parse_frontmatter(doc));
            }
        })
    });
    group.finish();
}

fn bench_parse_metadata_25k(c: &mut Criterion) {
    let docs = generate_docs(25000);
    let mut group = c.benchmark_group("parse_metadata_25k");
    group.throughput(Throughput::Elements(docs.len() as u64));
    group.bench_function("seq_25k", |b| {
        b.iter(|| {
            for doc in &docs {
                black_box(extract_metadata(doc));
            }
        })
    });
    group.bench_function("parse_frontmatter_25k", |b| {
        b.iter(|| {
            for doc in &docs {
                black_box(parse_frontmatter(doc));
            }
        })
    });
    group.finish();
}

fn bench_parse_metadata_tasks(c: &mut Criterion) {
    let docs = generate_task_docs(1000);
    let mut group = c.benchmark_group("parse_metadata_tasks");
    group.throughput(Throughput::Elements(docs.len() as u64));
    group.bench_function("seq_1k_tasks", |b| {
        b.iter(|| {
            for doc in &docs {
                black_box(extract_metadata(doc));
            }
        })
    });
    group.finish();

    let docs_25k = generate_task_docs(25000);
    let mut group = c.benchmark_group("parse_metadata_tasks_25k");
    group.throughput(Throughput::Elements(docs_25k.len() as u64));
    group.bench_function("seq_25k_tasks", |b| {
        b.iter(|| {
            for doc in &docs_25k {
                black_box(extract_metadata(doc));
            }
        })
    });
    group.finish();
}

criterion_group!(
    benches,
    bench_parse_metadata,
    bench_parse_metadata_25k,
    bench_parse_metadata_tasks
);
criterion_main!(benches);
