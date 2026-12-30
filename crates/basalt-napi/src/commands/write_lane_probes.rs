//! Ignored 25k-note falsification probes for ADR-0143.
//!
//! These are timing probes, not correctness tests: each one compares a
//! baseline cost against the cost the unified lane removes, prints its
//! p50/p95 rows, and keeps the vault size real (25,000 notes). They are
//! `#[ignore]`d because they must run in `--release`, one at a time, and take
//! minutes. The committed archive under `docs/benchmarks/` holds the output.
//!
//! Reproduce (from the repo root; `--test-threads=1` is required so probes
//! never time each other):
//!
//! ```text
//! cargo test --release -p basalt-napi --lib write_lane_probes \
//!   -- --ignored --test-threads=1 --nocapture
//! ```

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use basalt_bases::BaseQuerySession;
use basalt_mutate::{
    mutate_row_property_request, NoteMutationBatch, PropertyMutationOp, RowPropertyRequest,
};
use basalt_types::{GenerationSource, TypedValue};
use tempfile::TempDir;

use crate::core::session::VaultSession;
use crate::core::write_choke::WriteState;
use crate::core::write_lane::{
    BatchCommitOptions, BatchCommitRequest, CommitRequest, IndexPolicy, PrepareOutcome,
};

/// Vault size every probe builds. Small-vault numbers are not evidence.
const VAULT_NOTES: usize = 25_000;
/// Repetitions per side; odd so the p50 is a real sample, never an average.
const REPS: usize = 21;
/// Notes committed per bulk write in probe 2.
const BATCH_NOTES: usize = 200;
/// Edits applied to one note in probe 1.
const EDITS_PER_NOTE: usize = 100;

const TASKS_SOURCE: &str = "source: tasks\nviews:\n  - name: Tasks\n    type: table\n";

struct Stats {
    p50: Duration,
    p95: Duration,
    min: Duration,
    max: Duration,
}

fn stats(samples: &[Duration]) -> Stats {
    assert!(!samples.is_empty());
    let mut sorted = samples.to_vec();
    sorted.sort();
    let at = |p: f64| {
        let rank = (p * sorted.len() as f64).ceil() as usize;
        sorted[rank.saturating_sub(1).min(sorted.len() - 1)]
    };
    Stats {
        p50: at(0.50),
        p95: at(0.95),
        min: sorted[0],
        max: sorted[sorted.len() - 1],
    }
}

fn ms(value: Duration) -> f64 {
    value.as_secs_f64() * 1e3
}

fn report(probe: &str, metric: &str, side: &str, stats: &Stats) {
    println!(
        "{probe} | {metric:<16} | {side:<8} | p50 {:>9.3} ms | p95 {:>9.3} ms | min {:>9.3} ms | max {:>9.3} ms",
        ms(stats.p50),
        ms(stats.p95),
        ms(stats.min),
        ms(stats.max),
    );
}

fn report_pair(probe: &str, metric: &str, baseline: &Stats, probe_side: &Stats) {
    report(probe, metric, "baseline", baseline);
    report(probe, metric, "probe", probe_side);
    println!(
        "{probe} | {metric:<16} | ratio    | p50 {:.2}x (baseline/probe)",
        ms(baseline.p50) / ms(probe_side.p50)
    );
}

fn set_text(value: impl Into<String>) -> PropertyMutationOp {
    PropertyMutationOp::Set {
        value: TypedValue::Text {
            value: value.into().into(),
        },
    }
}

// ---------------------------------------------------------------------------
// Probe 1: M = 100 edits to one note, NoteMutationBatch vs sequential reparse.
// ---------------------------------------------------------------------------

fn probe_note() -> String {
    let mut note = String::from(
        "---\nstatus: todo\nrating: 1\naliases: [probe]\ntags: [seed]\n---\n# Probe note\n\n",
    );
    for line in 0..400 {
        note.push_str(&format!(
            "Body line {line} with [[link-{line}]] and #tag{} text.\n",
            line % 7
        ));
    }
    note
}

fn edit_request<'a>(op: &'a PropertyMutationOp) -> RowPropertyRequest<'a> {
    RowPropertyRequest {
        row_id: "",
        property: "status",
        op,
        expected_line: None,
        target: None,
    }
}

/// Baseline: one full parse + materialize per edit, the pre-#542 shape.
fn sequential_edits(input: &str) -> String {
    let mut content = input.to_string();
    for edit in 0..EDITS_PER_NOTE {
        let op = set_text(format!("value-{edit}"));
        content = mutate_row_property_request(&content, &edit_request(&op))
            .expect("sequential edit applies")
            .content;
    }
    content
}

/// Probe: one scan, M cumulative overlay edits, one materialize pass.
fn batched_edits(input: &str) -> String {
    let mut batch = NoteMutationBatch::new(input);
    for edit in 0..EDITS_PER_NOTE {
        let op = set_text(format!("value-{edit}"));
        batch
            .apply(&edit_request(&op))
            .expect("batched edit applies");
    }
    batch.finish().content
}

#[test]
#[ignore = "25k release probe: run with --ignored --test-threads=1"]
fn probe_1_note_mutation_batch_vs_sequential_reparse() {
    let note = probe_note();
    assert_eq!(
        sequential_edits(&note),
        batched_edits(&note),
        "the batched path must produce the same bytes as the sequential path"
    );
    // Warm both sides before timing.
    let _ = std::hint::black_box(sequential_edits(&note));
    let _ = std::hint::black_box(batched_edits(&note));

    let mut baseline = Vec::with_capacity(REPS);
    let mut probe = Vec::with_capacity(REPS);
    for _ in 0..REPS {
        let start = Instant::now();
        let out = sequential_edits(&note);
        baseline.push(start.elapsed());
        std::hint::black_box(out);

        let start = Instant::now();
        let out = batched_edits(&note);
        probe.push(start.elapsed());
        std::hint::black_box(out);
    }
    report_pair(
        "probe-1",
        "100 edits / note",
        &stats(&baseline),
        &stats(&probe),
    );
}

// ---------------------------------------------------------------------------
// Probe 2: N = 200 notes, WriteState::commit_batch vs N per-note commit tails.
// ---------------------------------------------------------------------------

fn note_body(index: usize) -> String {
    let mut note = format!("---\nstatus: open\nindex: {index}\n---\n# Note {index}\n\n");
    for line in 0..20 {
        note.push_str(&format!("Body {line} for note {index}.\n"));
    }
    note
}

/// A 25k-note vault session with the search index, `VaultDb` and recovery
/// store installed, so both sides run the real commit tail.
fn write_probe_session() -> (TempDir, Arc<VaultSession>, Vec<PathBuf>) {
    let dir = tempfile::tempdir().expect("temp vault");
    let root = dir.path().to_path_buf();
    let session = Arc::new(VaultSession::new(
        root.clone(),
        GenerationSource::new(0).token(),
    ));
    let mut paths = Vec::with_capacity(VAULT_NOTES);
    {
        let mut vault = session.vault.write();
        for index in 0..VAULT_NOTES {
            let relative = format!("notes/{index:05}.md");
            let content = note_body(index);
            let abs = root.join(&relative);
            std::fs::create_dir_all(abs.parent().unwrap()).unwrap();
            std::fs::write(&abs, &content).unwrap();
            vault.add_note(&relative, &content);
            paths.push(abs);
        }
    }
    let relative_paths: Vec<String> = (0..VAULT_NOTES)
        .map(|index| format!("notes/{index:05}.md"))
        .collect();
    let search =
        basalt_search::SearchState::open_fast(&root.join(".search-index"), &root, relative_paths)
            .expect("search index");
    *session.search.write() = Some(search);
    *session.vault_db.write() = Some(
        basalt_vault::VaultDb::open_or_create(&root.join("vault.redb")).expect("vault db"),
    );
    session.install_workspace_db().expect("workspace db");
    (dir, session, paths)
}

fn bulk_content(abs: &Path, round: usize) -> String {
    let name = abs.file_name().unwrap().to_string_lossy();
    format!("---\nstatus: bulk\nround: {round}\n---\n# {name}\n\nrewritten {round}\n")
}

#[test]
#[ignore = "25k release probe: run with --ignored --test-threads=1"]
fn probe_2_commit_batch_vs_per_note_tail() {
    use crate::commands::recovery::REASON_EDITED;

    let (_dir, session, paths) = write_probe_session();
    let targets: Vec<PathBuf> = paths[..BATCH_NOTES].to_vec();
    let state = WriteState::from_session(&session);

    let run_sequential = |round: usize| {
        for abs in &targets {
            let lock = session.note_write_lock(abs);
            let mut request = CommitRequest::new(
                abs.clone(),
                crate::core::write_choke::ExpectedRev::Blind,
                false,
                IndexPolicy::Note,
            )
            .recovery(REASON_EDITED);
            request.cache_body = true;
            request.touch_timestamps = true;
            state
                .commit(&lock, request, |_existing| Ok(bulk_content(abs, round)))
                .expect("per-note commit");
        }
    };
    let run_batch = |round: usize| {
        let requests: Vec<BatchCommitRequest> = targets
            .iter()
            .map(|abs| BatchCommitRequest::new(abs.clone()))
            .collect();
        state
            .commit_batch(
                requests,
                BatchCommitOptions::recovery(REASON_EDITED),
                |request, _existing| Ok(PrepareOutcome::Apply(bulk_content(&request.abs, round))),
            )
            .expect("batch commit");
    };

    // Warm both sides on the same files.
    run_sequential(0);
    run_batch(0);

    let mut baseline = Vec::with_capacity(REPS);
    let mut probe = Vec::with_capacity(REPS);
    for round in 0..REPS {
        let start = Instant::now();
        run_sequential(round + 1);
        baseline.push(start.elapsed());

        let start = Instant::now();
        run_batch(round + 1);
        probe.push(start.elapsed());
    }

    // Both sides leave the same derived state: one recovery version per file,
    // searchable fresh content, and one db row per file.
    let workspace = session.current_workspace_db().expect("workspace db");
    let sample = targets[0]
        .strip_prefix(&session.path)
        .unwrap()
        .to_string_lossy()
        .to_string();
    assert!(
        !workspace.list_recovery_versions(&sample).unwrap().is_empty(),
        "batch recovery captured {sample}"
    );
    assert!(
        session.vault.read().metadata(&sample).is_some(),
        "vault index still knows {sample}"
    );

    report_pair(
        "probe-2",
        "200-note bulk",
        &stats(&baseline),
        &stats(&probe),
    );
}

// ---------------------------------------------------------------------------
// Probe 3: 1-note Tasks deltas vs a full-vault task scan on 25k notes.
// ---------------------------------------------------------------------------

fn task_note(index: usize, marker: char) -> String {
    format!(
        "---\nstatus: open\n---\n# Tasks {index}\n\n- [{marker}] task {index} alpha\n- [ ] task {index} beta\n- [x] task {index} gamma\n"
    )
}

fn task_vault() -> basalt_vault::Vault {
    let mut vault = basalt_vault::Vault::new();
    for index in 0..VAULT_NOTES {
        vault.add_note(&format!("notes/{index:05}.md"), &task_note(index, ' '));
    }
    vault
}

#[test]
#[ignore = "25k release probe: run with --ignored --test-threads=1"]
fn probe_3_task_file_delta_vs_full_vault_scan() {
    let mut vault = task_vault();

    // Full-vault side: `BaseQuerySession::new` runs the Tasks-source
    // `collect_vault_rows` over every note. Recreate it each repetition.
    let mut full = Vec::with_capacity(REPS.min(7));
    let mut full_rows = 0;
    for _ in 0..REPS.min(7) {
        let start = Instant::now();
        let session = BaseQuerySession::new(&vault, TASKS_SOURCE, None, None, None)
            .expect("full tasks session");
        full.push(start.elapsed());
        full_rows = session.last_rebuilt_count();
    }

    // Delta side: one session, then one edited note per repetition. The
    // per-path collector decodes only that note.
    let mut session =
        BaseQuerySession::new(&vault, TASKS_SOURCE, None, None, None).expect("delta tasks session");
    let target = "notes/01234.md";
    let mut delta = Vec::with_capacity(REPS);
    let mut delta_rows = 0;
    for round in 0..REPS {
        let marker = if round % 2 == 0 { ' ' } else { 'x' };
        vault.add_note(target, &task_note(1234, marker));
        let start = Instant::now();
        session
            .apply_file_delta(&vault, target)
            .expect("one-file task delta");
        delta.push(start.elapsed());
        delta_rows = session.last_rebuilt_count();
    }

    assert!(full_rows >= VAULT_NOTES * 3, "full scan rebuilt {full_rows} rows");
    assert!(
        delta_rows <= 3,
        "1-note delta rebuilt {delta_rows} rows; it must stay O(1 note)"
    );
    report_pair(
        "probe-3",
        "tasks rows",
        &stats(&full),
        &stats(&delta),
    );
}

// ---------------------------------------------------------------------------
// Probe 4: structural guardrails.
// ---------------------------------------------------------------------------

/// Package identities from a Cargo.lock, so a new external crate is visible.
fn lock_packages(lock: &str) -> std::collections::BTreeSet<(String, String, String)> {
    let mut packages = std::collections::BTreeSet::new();
    let mut name = None;
    let mut version = None;
    let mut source = String::new();
    for line in lock.lines().chain(std::iter::once("")) {
        let line = line.trim();
        if line == "[[package]]" || line.is_empty() {
            if let (Some(name), Some(version)) = (name.take(), version.take()) {
                packages.insert((name, version, std::mem::take(&mut source)));
            }
            continue;
        }
        if let Some(rest) = line.strip_prefix("name = ") {
            name = Some(rest.trim_matches('"').to_string());
        } else if let Some(rest) = line.strip_prefix("version = ") {
            version = Some(rest.trim_matches('"').to_string());
        } else if let Some(rest) = line.strip_prefix("source = ") {
            source = rest.trim_matches('"').to_string();
        }
    }
    packages
}

fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("workspace root")
        .to_path_buf()
}

fn git_show(revision_path: &str) -> String {
    let output = std::process::Command::new("git")
        .arg("-C")
        .arg(workspace_root())
        .arg("show")
        .arg(revision_path)
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git show {revision_path} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).expect("utf8")
}

/// Every Rust source file under `crates/basalt-napi/src`, recursively.
fn napi_sources() -> Vec<PathBuf> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).expect("read source dir") {
            let path = entry.expect("dir entry").path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().and_then(|ext| ext.to_str()) == Some("rs") {
                out.push(path);
            }
        }
    }
    let mut sources = Vec::new();
    walk(&workspace_root().join("crates/basalt-napi/src"), &mut sources);
    sources
}

#[test]
#[ignore = "structural guardrail: cheap, but kept beside the probes"]
fn probe_4_structural_invariants() {
    // (a) FileMetadata stays within its 80-byte layout cap (currently 64 bytes):
    // the persisted layout carries no spans.
    let fm_size = std::mem::size_of::<basalt_types::FileMetadata>();
    assert!(
        fm_size <= 80,
        "FileMetadata grew past its 80-byte layout invariant: {fm_size} bytes"
    );

    // (b) Zero new external crates vs the pre-#542 tip `bd33e20a1`. The only
    // lockfile addition on this branch is the workspace crate basalt-mutate
    // (which has an empty `source` field).
    let old = lock_packages(&git_show("bd33e20a1:Cargo.lock"));
    let current = lock_packages(&git_show("HEAD:Cargo.lock"));
    let added_external: Vec<_> = current
        .difference(&old)
        .filter(|(_, _, source)| !source.is_empty())
        .collect();
    assert!(
        added_external.is_empty(),
        "#542 added external crates: {added_external:?}"
    );

    // (c) No bypassed content-write tail survives in basalt-napi.
    let forbidden = [
        "invalidate_base_sessions",
        "pub(crate) use crate::core::write_lane::atomic_write_file",
        "pub(crate) use crate::core::write_lane::atomic_write_bytes",
        "common::atomic_write_file",
        "common::atomic_write_bytes",
    ];
    for source in napi_sources() {
        // This probe names the forbidden patterns; it is not a write path.
        if source.file_name().and_then(|n| n.to_str()) == Some("write_lane_probes.rs") {
            continue;
        }
        let text = std::fs::read_to_string(&source).expect("read source");
        // The lane itself is the one implementation of the tail.
        let relative = source.to_string_lossy().replace('\\', "/");
        let is_lane = relative.ends_with("/core/write_lane.rs")
            || relative.contains("/core/write_lane/");
        for pattern in forbidden {
            assert!(
                !text.contains(pattern),
                "{} still contains {pattern:?}",
                source.display()
            );
        }
        if !is_lane {
            for api in ["atomic_write_file(", "atomic_write_bytes("] {
                assert!(
                    !text.contains(api),
                    "{} bypasses the lane with a raw {api} call",
                    source.display()
                );
            }
        }
        // No module outside the lane calls its private tail helpers.
        for helper in ["fn commit_tail(", "fn sync_stamp_only("] {
            assert!(
                is_lane || !text.contains(helper),
                "{} re-implements the lane tail ({helper})",
                source.display()
            );
        }
    }
    println!("probe-4 | structural invariants | ok: {fm_size}-byte FileMetadata (<= 80-byte cap), 0 new external crates, 0 bypassed write tails");
}
