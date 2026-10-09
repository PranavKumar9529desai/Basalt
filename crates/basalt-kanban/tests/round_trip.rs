//! Round-trip harness (ADR-042 §2 verification): every fixture board must
//! parse → serialize to a byte-identical file and re-parse to an identical
//! model. Fixtures live in `tests/fixtures/` (checked in, crafted by hand to
//! cover the grammar matrix). Losing a fixture is a test failure — these are
//! the contract for the lossless-verbatim model.

use basalt_kanban::{is_kanban_content, parse_kanban, serialize_kanban};
use std::path::PathBuf;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures")
}

#[test]
fn round_trip_preserves_board_across_all_fixtures() {
    let dir = fixtures_dir();
    let entries: Vec<_> = std::fs::read_dir(&dir)
        .unwrap_or_else(|e| panic!("read {}: {e}", dir.display()))
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .collect();

    assert!(
        !entries.is_empty(),
        "no kanban fixtures found in {}",
        dir.display()
    );

    for entry in &entries {
        let path = entry.path();
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let content = std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("read {}: {e}", path.display()));

        // Every fixture is marker-bearing board content.
        assert!(
            is_kanban_content(&content),
            "{name}: fixture did not classify as kanban"
        );

        // ── parse ───────────────────────────────────────────────────────────
        let parsed =
            parse_kanban(&content).unwrap_or_else(|e| panic!("{name}: parse failed: {e:?}"));

        // ── serialize → byte-identical ──────────────────────────────────────
        let serialized = serialize_kanban(&parsed);
        assert_eq!(
            serialized, content,
            "{name}: serialize diverged from the original file"
        );

        // ── re-parse → identical model ──────────────────────────────────────
        let reparsed =
            parse_kanban(&serialized).unwrap_or_else(|e| panic!("{name}: re-parse failed: {e:?}"));
        assert_eq!(parsed, reparsed, "{name}: model changed after round-trip");
    }
}
