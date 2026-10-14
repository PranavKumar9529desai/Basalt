#[cfg(test)]
mod query {
    use super::super::TantivyIndex;
    use tempfile::tempdir;

    #[test]
    fn test_partial_word_match() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/package.md",
            "package manager",
            "Install packages with cargo",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx.search_with_options("packag", 10, basalt_types::SearchOptions::default()).unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'packag' should match 'package'"
        );
        let (results, _) = idx.search_with_options("pack", 10, basalt_types::SearchOptions::default()).unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'pack' should match 'package'"
        );
    }
    /// Three docs sharing tag words in different combinations: the `tag:`
    /// operator must scope to the tags field and AND across words.
    fn indexed_tag_fixture() -> (tempfile::TempDir, TantivyIndex) {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/project.md",
            "project plan",
            "Build the plan",
            "project",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/ideas.md",
            "ideas",
            "project ideas here",
            "project ideas",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/other.md",
            "other",
            "unrelated note",
            "misc",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();
        (dir, idx)
    }

    #[test]
    fn test_tag_operator_scopes_to_tag_field() {
        let (dir, idx) = indexed_tag_fixture();
        // `tag:project` matches tagged docs even though "project" also appears
        // in ideas.md's BODY — scoping must exclude the plain-text hit.
        let (results, _) = idx.search_with_options("tag:project", 10, basalt_types::SearchOptions::default()).unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        // BM25 order is score-based, not insertion — compare as sets.
        paths.sort_unstable();
        assert_eq!(paths, vec!["/vault/ideas.md", "/vault/project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_requires_tag_not_body() {
        let (dir, idx) = indexed_tag_fixture();
        // ideas.md's body contains "project" but only project.md carries the
        // `ideas` TAG. Looking up tag:ideas must NOT return other.md.
        let (results, _) = idx.search_with_options("tag:ideas", 10, basalt_types::SearchOptions::default()).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/ideas.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_ands_with_fulltext() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search_with_options("tag:project plan", 10, basalt_types::SearchOptions::default()).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_multiple_tags_are_and() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search_with_options("tag:project tag:ideas", 10, basalt_types::SearchOptions::default()).unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["/vault/ideas.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_prefix_and_case() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx.search_with_options("TAG:Proj", 10, basalt_types::SearchOptions::default()).unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, vec!["/vault/ideas.md", "/vault/project.md"]);
        let _ = dir;
    }
    #[test]
    fn test_single_char_query_no_prefix_explosion() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/note1.md",
            "note1",
            "A fast runner and an apple.",
            "a",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.update_document(
            "/vault/note2.md",
            "note2",
            "Another person entirely.",
            "b",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        // Single-character word query "a" should match exact "a", not prefix-expand to "another", "apple", "and".
        let (results, _) = idx.search_with_options("a", 10, basalt_types::SearchOptions::default()).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/note1.md");
    }
    #[test]
    fn test_typo_tolerance_dist_one() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "/vault/borrow.md",
            "borrow",
            "The borrow checker enforces ownership rules.",
            "",
            &basalt_types::LeafKind::Markdown,
        )
        .unwrap();
        idx.commit().unwrap();

        // "borow" is one edit from "borrow"; 4+ chars → distance 1 applies.
        let (results, total) = idx.search_with_options("borow", 10, basalt_types::SearchOptions::default()).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/borrow.md");
    }
    #[test]
    fn test_scoped_and_task_search_queries() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for (path, title, body) in [
            ("/vault/same-line.md", "same line", "alpha beta"),
            ("/vault/different-lines.md", "different lines", "alpha\nbeta"),
            ("/vault/title-only.md", "alpha beta", "no body match"),
            (
                "/vault/roadmap.md",
                "roadmap",
                "# Roadmap\n\nLaunch checklist",
            ),
            (
                "/vault/separate-section.md",
                "separate section",
                "# Roadmap\n\nnothing\n\n# Archive\nlaunch",
            ),
            ("/vault/open-task.md", "open", "- [ ] release build"),
            ("/vault/done-task.md", "done", "- [x] release build"),
            ("/vault/plain.md", "plain", "release build without checkbox"),
        ] {
            idx.update_document(
                path,
                title,
                body,
                "",
                &basalt_types::LeafKind::Markdown,
            )
            .unwrap();
        }
        idx.commit().unwrap();

        let (results, total) = idx
            .search_with_options("line:(alpha beta)", 1, Default::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "/vault/same-line.md");

        let (results, total) = idx
            .search_with_options("block:(alpha beta)", 10, Default::default())
            .unwrap();
        assert_eq!(total, 2);
        assert!(results.iter().any(|file| file.path == "/vault/different-lines.md"));
        let (results, total) = idx
            .search_with_options("section:(Roadmap launch)", 10, Default::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "/vault/roadmap.md");

        for (query, expected) in [
            ("task-todo:release", "/vault/open-task.md"),
            ("task-done:release", "/vault/done-task.md"),
        ] {
            let (results, total) = idx
                .search_with_options(query, 10, Default::default())
                .unwrap();
            assert_eq!(total, 1, "{query}");
            assert_eq!(results[0].path, expected, "{query}");
        }

        let (results, total) = idx
            .search_with_options("task-todo:", 10, Default::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "/vault/open-task.md");
        let opts = basalt_types::SearchOptions {
            whole_word: true,
            case_sensitive: true,
            ..Default::default()
        };
        let (results, total) = idx.search_with_options("task-todo:", 10, opts).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "/vault/open-task.md");
    }
}
