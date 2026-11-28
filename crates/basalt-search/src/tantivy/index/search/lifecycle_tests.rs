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

        // An unheld lockfile is acquirable as-is; it must not be deleted.
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert!(dir.path().join(".tantivy-writer.lock").exists());
        assert_eq!(idx.doc_count(), 1);
        let (results, _) = idx
            .search_with_options("hello", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn busy_writer_lock_is_reported_and_the_live_index_survives() {
        let dir = tempdir().unwrap();
        let mut first = TantivyIndex::open_or_create(dir.path()).unwrap();
        first
            .update_document(
                "first.md",
                "first",
                "hello world",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        first.commit().unwrap();
        let meta_before = std::fs::read(dir.path().join("meta.json")).unwrap();

        let Err(error) = TantivyIndex::open_or_create(dir.path()) else {
            panic!("a busy writer lock must fail the second open");
        };
        assert!(
            error.to_string().to_lowercase().contains("lock"),
            "a busy writer lock must be reported as a lock error: {error}"
        );
        assert_eq!(
            std::fs::read(dir.path().join("meta.json")).unwrap(),
            meta_before,
            "a second instance must not rewrite the first instance's index"
        );
        assert!(
            dir.path().join(".tantivy-writer.lock").exists(),
            "the lockfile held by the first writer must survive"
        );

        let (results, _) = first
            .search_with_options("hello", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "first.md");
    }

    #[test]
    fn schema_mismatch_is_rebuilt_explicitly() {
        let dir = tempdir().unwrap();
        {
            let mut schema = tantivy::schema::Schema::builder();
            schema.add_text_field("foreign", tantivy::schema::TEXT);
            let _ = tantivy::Index::create_in_dir(dir.path(), schema.build()).unwrap();
        }

        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(idx.doc_count(), 0);
        idx.update_document(
            "fresh.md",
            "fresh",
            "fresh schema content",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options("fresh", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "fresh.md");
    }

    #[cfg(unix)]
    #[test]
    fn transient_open_error_is_reported_without_deleting_the_index() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempdir().unwrap();
        {
            let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
            idx.update_document(
                "kept.md",
                "kept",
                "keep this text",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
            idx.commit().unwrap();
        }
        let meta_path = dir.path().join("meta.json");
        let meta_before = std::fs::read(&meta_path).unwrap();
        std::fs::set_permissions(&meta_path, std::fs::Permissions::from_mode(0o000)).unwrap();

        let Err(error) = TantivyIndex::open_or_create(dir.path()) else {
            panic!("an unreadable meta.json must fail the open");
        };

        std::fs::set_permissions(&meta_path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(
            std::fs::read(&meta_path).unwrap(),
            meta_before,
            "a transient open error must not rewrite or delete the index: {error}"
        );
        let reopened = TantivyIndex::open_or_create(dir.path()).unwrap();
        assert_eq!(
            reopened.doc_count(),
            1,
            "the existing index must still be loaded"
        );
    }
}
