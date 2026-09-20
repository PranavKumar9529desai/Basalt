// TEMP read-path probe (delete after the note-open latency hunt).
//
// The note-open bench measures the full `invoke("open_note")` round trip as
// ~72ms at 25k scale. `open_note` (commands/files.rs) is `canonical_md_path`
// + `std::fs::read_to_string` — no cache, no vault lock, no index. This probe
// times just that body on this machine so we can split the 72ms into
// "Rust fs work" vs "Tauri IPC bridge + dispatch" by subtraction:
//
//   rust = p95 of the full-read series here
//   bridge ≈ bench readFile+wasm interval (≈72ms) − rust
//
// If `rust` is ~0.5ms, the 70ms is bridge/dispatch: async + spawn_blocking
// helps only for main-thread contention, and cache-serve is the only muscle
// if the bridge cost is fixed. `#[ignore]` — run on demand, never in CI.
use std::hint::black_box;
use std::path::PathBuf;
use std::time::Instant;

fn percentile(sorted: &[f64], p: f64) -> f64 {
    let idx = ((p * sorted.len() as f64) as usize).min(sorted.len() - 1);
    sorted[idx]
}

fn bench<F>(label: &str, n: usize, f: F)
where
    F: Fn(),
{
    let mut samples: Vec<f64> = Vec::with_capacity(n);
    for _ in 0..n {
        let t0 = Instant::now();
        f();
        samples.push(t0.elapsed().as_micros() as f64);
    }
    samples.sort_by(|a, b| a.total_cmp(b));
    println!(
        "{label:>34}: p50 {:>8.1}us  p95 {:>8.1}us  max {:>8.1}us",
        percentile(&samples, 0.5),
        percentile(&samples, 0.95),
        samples[samples.len() - 1],
    );
}

#[test]
#[ignore = "manual read-path probe: run with --ignored --nocapture"]
fn read_path_probe() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("probe-100kb.md");

    // Same shape as the bench fixture: 100KB of realistic markdown.
    let para = "Some realistic markdown with #tags, [[wikilinks]], **bold**, and `code` on a line.\n";
    let content: String = std::iter::repeat(para)
        .take((100 * 1024 / para.len()) + 1)
        .collect();
    assert!(content.len() >= 100 * 1024);
    std::fs::write(&path, &content).unwrap();

    let n = 500;
    bench("canonicalize only", n, || {
        black_box(PathBuf::from(&path).canonicalize().unwrap());
    });
    bench("canonicalize + read_to_string (open_note body)", n, || {
        let abs = black_box(PathBuf::from(&path)).canonicalize().unwrap();
        let text = black_box(std::fs::read_to_string(abs).unwrap());
        assert!(text.len() >= 100 * 1024);
    });
}