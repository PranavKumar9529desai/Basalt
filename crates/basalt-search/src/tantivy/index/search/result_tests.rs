#[cfg(test)]
mod result {
    use super::super::TantivyIndex;
    use tempfile::tempdir;

    #[test]
    fn test_search_reports_leaf_kind() {
        use basalt_types::DocumentKind;

        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "drawing.excalidraw",
            "drawing",
            "Architecture diagram with camera node",
            "",
            Some(DocumentKind::Drawing),
        )
        .unwrap();
        idx.update_document(
            "board.canvas",
            "board",
            "Canvas board with cards and ideas",
            "",
            Some(DocumentKind::Canvas),
        )
        .unwrap();
        idx.update_document(
            "tasks.md",
            "tasks",
            "---\nkanban-plugin: board\n---\n\n## In Progress\n- [ ] Fix auth bug",
            "",
            Some(DocumentKind::Kanban),
        )
        .unwrap();
        idx.update_document(
            "standard.md",
            "standard",
            "Plain markdown note with camera review",
            "",
            Some(DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("camera", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 2);
        let drawing_res = results
            .iter()
            .find(|r| r.path.ends_with(".excalidraw"))
            .unwrap();
        assert_eq!(drawing_res.leaf_kind, Some(DocumentKind::Drawing));
        let md_res = results
            .iter()
            .find(|r| r.path.ends_with("standard.md"))
            .unwrap();
        assert_eq!(md_res.leaf_kind, Some(DocumentKind::Markdown));

        let (kanban_results, _) = idx
            .search_with_options("auth", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(kanban_results.len(), 1);
        assert_eq!(kanban_results[0].leaf_kind, Some(DocumentKind::Kanban));

        let (canvas_results, _) = idx
            .search_with_options("ideas", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(canvas_results.len(), 1);
        assert_eq!(canvas_results[0].leaf_kind, Some(DocumentKind::Canvas));
    }

    /// The bug this field exists to prevent: a drawing's indexed `body` is its
    /// extracted text elements, with the `excalidraw-plugin` frontmatter
    /// stripped out. Re-deriving the kind from that body yields `markdown`, so
    /// `previewRegistry.get("markdown")` misses and DrawingPreview never
    /// renders. The kind is written at index time and read back verbatim.
    #[test]
    fn stored_leaf_kind_survives_body_that_no_longer_classifies() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        // Body is the text-element extraction: no frontmatter, nothing that
        // `classify_document` would read as a drawing.
        idx.update_document(
            "diagram.excalidraw.md",
            "diagram",
            "Architecture diagram with camera node",
            "",
            Some(basalt_types::DocumentKind::Drawing),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("camera", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(
            results[0].leaf_kind,
            Some(basalt_types::DocumentKind::Drawing)
        );
    }
    #[test]
    fn test_whole_word_excludes_prefix_and_stem_matches() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "pack.md",
            "pack",
            "Pack the bags.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "package.md",
            "package",
            "The package arrived.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let opts = basalt_types::SearchOptions {
            whole_word: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("pack", 10, opts).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "pack.md");

        // Default mode still prefix-matches both.
        let (results, _) = idx
            .search_with_options("pack", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 2);
    }

    #[test]
    fn test_regex_mode_matches_and_rejects_bad_pattern() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "borrow.md",
            "borrow",
            "The borrow checker enforces rules.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "other.md",
            "other",
            "Nothing relevant here.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let opts = basalt_types::SearchOptions {
            regex: true,
            ..Default::default()
        };

        // "bor+ow" matches the token "borrow" and nothing else.
        let (results, total) = idx.search_with_options("bor+ow", 10, opts).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "borrow.md");
        // Snippets are highlighted by the regex on the stored body.
        assert!(results[0].matches.iter().any(|m| !m.highlights.is_empty()));

        // Invalid pattern → empty results, not an error.
        let (bad_results, bad_total) = idx.search_with_options("[", 10, opts).unwrap();
        assert_eq!(bad_total, 0);
        assert!(bad_results.is_empty());
    }

    #[test]
    fn test_case_sensitive_toggle_filters_results() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "upper.md",
            "upper",
            "Rust is great.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "lower.md",
            "lower",
            "rust is great.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // Default mode stays case-insensitive: both documents match.
        let (results, _) = idx
            .search_with_options("Rust", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 2);

        // `Aa` on: only the document with the exact-case occurrence survives.
        let opts = basalt_types::SearchOptions {
            case_sensitive: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("Rust", 10, opts).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "upper.md");

        let (results, _) = idx.search_with_options("rust", 10, opts).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "lower.md");
    }

    #[test]
    fn test_whole_word_drops_stemmed_substring_hits() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        // "packs" stems to "pack", so the whole-word index term matches it —
        // the snippet bound must keep the file out of the results.
        idx.update_document(
            "packs.md",
            "packs",
            "Packs of bags.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "pack.md",
            "pack",
            "Pack the bags.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let opts = basalt_types::SearchOptions {
            whole_word: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("pack", 10, opts).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "pack.md");

        // The surviving highlight is the whole word, not a substring.
        let line = results[0]
            .matches
            .iter()
            .find(|m| m.text == "Pack the bags.")
            .expect("body match exists");
        let h = &line.highlights[0];
        let highlighted: String = line
            .text
            .chars()
            .skip(h.start)
            .take(h.end - h.start)
            .collect();
        assert_eq!(highlighted, "Pack");
    }

    #[test]
    fn test_regex_mode_honors_case_and_whole_word_toggles() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "lower.md",
            "lower",
            "the rust belt",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "upper.md",
            "upper",
            "the Rust belt",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        // "Rusty belt" on its own line, plus a bounded "rust" — the whole-word
        // filter must drop the substring highlight but keep the line.
        idx.update_document(
            "rusty.md",
            "rusty",
            "a Rusty belt\nplain rust here",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // Default regex mode: all three documents match.
        let opts = basalt_types::SearchOptions {
            regex: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("rust", 10, opts).unwrap();
        assert_eq!(results.len(), 3);

        // `Aa` on: only exact-case occurrences survive — "Rusty" contains
        // an exact-case "Rust" substring so it stays, "the rust belt" goes.
        let opts = basalt_types::SearchOptions {
            regex: true,
            case_sensitive: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("Rust", 10, opts).unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, vec!["rusty.md", "upper.md"]);

        // Whole-word on: only the substring highlight inside "Rusty" is
        // dropped — the bounded line survives, so all three files remain
        // but the unbounded LineMatch is gone.
        let opts = basalt_types::SearchOptions {
            regex: true,
            whole_word: true,
            ..Default::default()
        };
        let (results, _) = idx.search_with_options("rust", 10, opts).unwrap();
        let rusty = results
            .iter()
            .find(|r| r.path == "rusty.md")
            .expect("rusty.md survives via its bounded line");
        assert_eq!(rusty.matches.len(), 1);
        assert_eq!(rusty.matches[0].line_number, 2);
    }

    #[test]
    fn test_regex_glob_normalization_and_guards() {
        let dir = tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "note1.md",
            "Implement Trie (Prefix Tree)",
            "A **prefix tree** (also known as a trie) is a tree data structure.",
            "dsa/trie",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let opts_regex = basalt_types::SearchOptions {
            regex: true,
            ..Default::default()
        };

        // 1. Glob-style wildcards (*tree, *pr*) normalize to .*tree / .*pr.* and match
        let (results_tree, count_tree) = idx.search_with_options("*tree", 10, opts_regex).unwrap();
        assert_eq!(count_tree, 1);
        assert_eq!(results_tree.len(), 1);
        assert_eq!(results_tree[0].path, "note1.md");

        let (results_pr, count_pr) = idx.search_with_options("*pr*", 10, opts_regex).unwrap();
        assert_eq!(count_pr, 1);
        assert_eq!(results_pr.len(), 1);
        assert_eq!(results_pr[0].path, "note1.md");
        // 2. Pure wildcards (*, .*, .+) are guarded and return 0 hits without freezing
        let (results_star, count_star) = idx.search_with_options("*", 10, opts_regex).unwrap();
        assert_eq!(count_star, 0);
        assert!(results_star.is_empty());

        let (results_dotstar, count_dotstar) =
            idx.search_with_options(".*", 10, opts_regex).unwrap();
        assert_eq!(count_dotstar, 0);
        assert!(results_dotstar.is_empty());

        // 3. Invalid syntax ([ or () returns 0 hits safely without error
        let (results_bad, count_bad) = idx.search_with_options("[", 10, opts_regex).unwrap();
        assert_eq!(count_bad, 0);
        assert!(results_bad.is_empty());
    }

    /// Phase 1 behavioral probes (Issue #318 / ADR-0127):
    /// These tests pin the exact bugs we are fixing in Phases 2-4.
    /// Currently they assert the *broken* behavior; as each phase lands,
    /// they flip to assert the fixed contract.
    #[test]
    fn probe_d1_d2_title_hit_collides_with_line_1_body_hit() {
        let dir = tempfile::tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "tables test suite.md",
            "tables test suite",
            "# Interactive Tables Test Suite\nThis note contains various Markdown tables.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("test", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        let matches = &results[0].matches;
        // Fixed D1/D2: title hit has Anchor::Title (line_number 0), body line 1 has Anchor::Line { line: 1 }.
        assert_eq!(
            matches.iter().filter(|m| m.line_number == 1).count(),
            1,
            "only body line 1 has line_number == 1"
        );
        assert_eq!(
            matches[0].anchor,
            Some(basalt_types::SearchAnchor::Title),
            "first match is Anchor::Title"
        );
    }

    #[test]
    fn probe_d7_emoji_prefix_emits_utf16_offset() {
        let dir = tempfile::tempdir().unwrap();
        let mut idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "emoji.md",
            "emoji",
            "🎉 test",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("test", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        let h = &results[0].matches[0].highlights[0];
        // Fixed D7: "🎉" is 2 UTF-16 code units, so "test" starts at UTF-16 offset 3.
        assert_eq!(h.start, 3, "emits UTF-16 offset 3");
    }
}
