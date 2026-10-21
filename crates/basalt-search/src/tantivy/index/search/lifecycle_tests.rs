#[cfg(test)]
mod lifecycle {
    use super::super::TantivyIndex;
    use tempfile::tempdir;

    #[test]
    fn test_open_create_and_index() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "hello.md",
            "hello",
            "Hello World",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options("hello", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert!(!results.is_empty(), "expected at least one result");
        assert_eq!(results[0].path, "hello.md");
    }
    /// The contract the ghost reconciliation depends on: every indexed path is
    /// reported (a false negative would silently keep a ghost), and removal
    /// makes the path unsearchable. Whether a removed path's term lingers in
    /// the dictionary until a segment merge rewrites it is an implementation
    /// detail of tantivy, so it is NOT asserted — `remove_document` is
    /// idempotent, so a lingering term only costs a redundant delete.
    #[test]
    fn test_indexed_paths_reports_every_indexed_path() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for path in ["a.md", "b.md"] {
            idx.update_document(
                path,
                "title",
                "body text",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();

        let mut reported = idx.indexed_paths().unwrap();
        reported.sort();
        assert_eq!(
            reported,
            vec!["a.md".to_string(), "b.md".to_string()],
            "every indexed path must be reported"
        );

        idx.remove_document("a.md").unwrap();
        idx.commit().unwrap();
        assert!(
            idx.indexed_paths().unwrap().contains(&"b.md".to_string()),
            "the live doc must still be reported"
        );
        let (results, _) = idx
            .search_with_options("body", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert!(
            results.iter().all(|r| r.path != "a.md"),
            "the removed doc must not answer a query"
        );
    }
    #[test]
    fn test_remove_document() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "a.md",
            "alpha",
            "Alpha note body",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        idx.remove_document("a.md").unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options("alpha", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert!(
            results.is_empty(),
            "removed doc should not appear in results"
        );
    }
    #[test]
    fn test_segment_corruption_auto_recovery() {
        let dir = tempdir().unwrap();
        {
            let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
            idx.update_document(
                "initial.md",
                "initial",
                "Initial text",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
            idx.commit().unwrap();
        }

        // Simulate file corruption: overwrite files in dir with random/garbage bytes.
        for entry in std::fs::read_dir(dir.path()).unwrap().flatten() {
            if entry.file_type().is_ok_and(|ft| ft.is_file()) {
                let _ = std::fs::write(entry.path(), b"GARBAGE_CORRUPTED_BYTES_HERE");
            }
        }

        // Reopening should catch corruption, wipe directory, and create a fresh healthy index.
        let mut recovered_idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(recovered_idx.doc_count(), 0);

        // Verify index is fully functional after recovery.
        recovered_idx
            .update_document(
                "new.md",
                "new",
                "Fresh content after recovery",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        recovered_idx.commit().unwrap();

        let (results, total) = recovered_idx
            .search_with_options("fresh", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "new.md");
    }
    #[test]
    fn test_stale_lockfile_auto_recovery() {
        let dir = tempdir().unwrap();
        {
            let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
            idx.update_document(
                "test.md",
                "test",
                "hello world",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
            idx.commit().unwrap();
        }

        // Simulate abrupt process exit leaving stale lockfile behind
        std::fs::write(dir.path().join(".tantivy-writer.lock"), b"stale-lock").unwrap();

        // Reopening should auto-clear the lock and retain existing documents
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(idx.doc_count(), 1);
        let (results, _) = idx
            .search_with_options("hello", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
    }
}
