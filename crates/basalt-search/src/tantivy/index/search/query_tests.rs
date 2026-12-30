#[cfg(test)]
mod query {
    use super::super::TantivyIndex;
    use tempfile::tempdir;

    #[test]
    fn test_partial_word_match() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "package.md",
            "package manager",
            "Install packages with cargo",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options("packag", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'packag' should match 'package'"
        );
        let (results, _) = idx
            .search_with_options("pack", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert!(
            !results.is_empty(),
            "partial word 'pack' should match 'package'"
        );
    }
    /// Three docs sharing tag words in different combinations: the `tag:`
    /// operator must scope to the tags field and AND across words.
    fn indexed_tag_fixture() -> (tempfile::TempDir, TantivyIndex) {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "project.md",
            "project plan",
            "Build the plan",
            "project",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "ideas.md",
            "ideas",
            "project ideas here",
            "project ideas",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "other.md",
            "other",
            "unrelated note",
            "misc",
            Some(basalt_types::DocumentKind::Markdown),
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
        let (results, _) = idx
            .search_with_options("tag:project", 10, basalt_types::SearchOptions::default())
            .unwrap();
        let mut paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        // BM25 order is score-based, not insertion — compare as sets.
        paths.sort_unstable();
        assert_eq!(paths, vec!["ideas.md", "project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_requires_tag_not_body() {
        let (dir, idx) = indexed_tag_fixture();
        // ideas.md's body contains "project" but only project.md carries the
        // `ideas` TAG. Looking up tag:ideas must NOT return other.md.
        let (results, _) = idx
            .search_with_options("tag:ideas", 10, basalt_types::SearchOptions::default())
            .unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["ideas.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_ands_with_fulltext() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx
            .search_with_options(
                "tag:project plan",
                10,
                basalt_types::SearchOptions::default(),
            )
            .unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["project.md"]);
        let _ = dir;
    }

    #[test]
    fn test_tag_operator_multiple_tags_are_and() {
        let (dir, idx) = indexed_tag_fixture();
        let (results, _) = idx
            .search_with_options(
                "tag:project tag:ideas",
                10,
                basalt_types::SearchOptions::default(),
            )
            .unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["ideas.md"]);
        let _ = dir;
    }

    /// Five notes across one tag tree plus a sibling whose name shares a
    /// prefix (`mainframe/testing`), which is what the old split-by-punctuation
    /// index confused with `mainframe/test`.
    fn indexed_hierarchy_fixture() -> (tempfile::TempDir, TantivyIndex) {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for (path, tag) in [
            ("root.md", "MainFrame"),
            ("test.md", "mainframe/test"),
            ("deep.md", "mainframe/test/ascii"),
            ("sibling.md", "mainframe/testing"),
            ("other.md", "other"),
        ] {
            idx.update_document(
                path,
                path,
                "body",
                tag,
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();
        (dir, idx)
    }

    fn tag_paths(idx: &TantivyIndex, query: &str) -> Vec<String> {
        let (results, _) = idx
            .search_with_options(query, 10, basalt_types::SearchOptions::default())
            .unwrap();
        let mut paths: Vec<String> = results.into_iter().map(|r| r.path).collect();
        paths.sort_unstable();
        paths
    }

    #[test]
    fn test_tag_operator_matches_subtree_descendants_and_leaf() {
        let (_dir, idx) = indexed_hierarchy_fixture();

        assert_eq!(
            tag_paths(&idx, "tag:mainframe"),
            vec!["deep.md", "root.md", "sibling.md", "test.md"],
            "subtree covers self and children"
        );
        assert_eq!(
            tag_paths(&idx, "tag:mainframe/"),
            vec!["deep.md", "sibling.md", "test.md"],
            "trailing slash drops the named tag"
        );
        assert_eq!(
            tag_paths(&idx, "tag:mainframe/test"),
            vec!["deep.md", "test.md"],
            "path match stays on segment boundaries"
        );
        assert_eq!(
            tag_paths(&idx, "tag:mainframe/test/"),
            vec!["deep.md"],
            "descendants of a path"
        );
        assert_eq!(tag_paths(&idx, "tag:*/test"), vec!["test.md"]);
        assert_eq!(tag_paths(&idx, "tag:*/ascii"), vec!["deep.md"]);
        assert_eq!(
            tag_paths(&idx, "tag:#mainframe/test"),
            vec!["deep.md", "test.md"],
            "Obsidian's # operand spelling"
        );
    }

    #[test]
    fn test_tag_operator_is_case_insensitive_and_rejects_bad_wildcards() {
        let (_dir, idx) = indexed_hierarchy_fixture();

        assert_eq!(
            tag_paths(&idx, "TAG:MainFrame"),
            vec!["deep.md", "root.md", "sibling.md", "test.md"],
            "operator and operand casing both fold"
        );
        assert!(
            tag_paths(&idx, "tag:mainframe/*/ascii").is_empty(),
            "mid-path wildcards are invalid, not a literal search"
        );
        assert!(
            tag_paths(&idx, "tag:1984").is_empty(),
            "a bare number never names a tag"
        );
    }

    #[test]
    fn test_tag_negation_excludes_by_tag() {
        let (_dir, idx) = indexed_tag_fixture();
        assert_eq!(
            tag_paths(&idx, "tag:project -tag:ideas"),
            vec!["project.md"]
        );
    }

    #[test]
    fn test_tag_or_returns_the_union() {
        let (_dir, idx) = indexed_tag_fixture();
        assert_eq!(
            tag_paths(&idx, "tag:project OR tag:misc"),
            vec!["ideas.md", "other.md", "project.md"]
        );
    }

    #[test]
    fn test_negated_group_and_or_with_negative_branch() {
        let (_dir, idx) = indexed_tag_fixture();
        assert_eq!(
            tag_paths(&idx, "-(tag:project tag:ideas)"),
            vec!["other.md", "project.md"],
            "a note is excluded only when both operands hold"
        );
        assert_eq!(
            tag_paths(&idx, "tag:project OR -tag:misc"),
            vec!["ideas.md", "project.md"],
            "a negative OR branch keeps notes that satisfy either side"
        );
    }

    #[test]
    fn test_quoted_phrase_requires_adjacency() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "together.md",
            "together",
            "alpha beta engine",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "apart.md",
            "apart",
            "alpha far away beta engine",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        assert_eq!(tag_paths(&idx, "\"alpha beta\""), vec!["together.md"]);
    }

    #[test]
    fn test_scope_and_negation_compose_but_scope_in_or_is_invalid() {
        let (_dir, idx) = indexed_tag_fixture();
        // Scopes stay on the top-level AND path: valid here, and the tag
        // exclusion still applies.
        assert_eq!(
            tag_paths(&idx, "line:(Build the plan) -tag:ideas"),
            vec!["project.md"]
        );
        assert!(
            tag_paths(&idx, "line:(Build) OR tag:misc").is_empty(),
            "a scope inside OR is rejected, not searched as text"
        );
    }
    #[test]
    fn test_single_char_query_no_prefix_explosion() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "note1.md",
            "note1",
            "A fast runner and an apple.",
            "a",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "note2.md",
            "note2",
            "Another person entirely.",
            "b",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // Single-character word query "a" should match exact "a", not prefix-expand to "another", "apple", "and".
        let (results, _) = idx
            .search_with_options("a", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "note1.md");
    }
    #[test]
    fn test_typo_tolerance_dist_one() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "borrow.md",
            "borrow",
            "The borrow checker enforces ownership rules.",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // "borow" is one edit from "borrow"; 4+ chars → distance 1 applies.
        let (results, total) = idx
            .search_with_options("borow", 10, basalt_types::SearchOptions::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "borrow.md");
    }
    #[test]
    fn test_scoped_and_task_search_queries() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for (path, title, body) in [
            ("same-line.md", "same line", "alpha beta"),
            ("different-lines.md", "different lines", "alpha\nbeta"),
            ("title-only.md", "alpha beta", "no body match"),
            ("roadmap.md", "roadmap", "# Roadmap\n\nLaunch checklist"),
            (
                "separate-section.md",
                "separate section",
                "# Roadmap\n\nnothing\n\n# Archive\nlaunch",
            ),
            ("open-task.md", "open", "- [ ] release build"),
            ("done-task.md", "done", "- [x] release build"),
            ("plain.md", "plain", "release build without checkbox"),
        ] {
            idx.update_document(
                path,
                title,
                body,
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();

        let (results, total) = idx
            .search_with_options("line:(alpha beta)", 1, Default::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].path, "same-line.md");

        let (results, total) = idx
            .search_with_options("block:(alpha beta)", 10, Default::default())
            .unwrap();
        assert_eq!(total, 2);
        assert!(results.iter().any(|file| file.path == "different-lines.md"));
        let (results, total) = idx
            .search_with_options("section:(Roadmap launch)", 10, Default::default())
            .unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "roadmap.md");

        for (query, expected) in [
            ("task-todo:release", "open-task.md"),
            ("task-done:release", "done-task.md"),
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
        assert_eq!(results[0].path, "open-task.md");
        let opts = basalt_types::SearchOptions {
            whole_word: true,
            case_sensitive: true,
            ..Default::default()
        };
        let (results, total) = idx.search_with_options("task-todo:", 10, opts).unwrap();
        assert_eq!(total, 1);
        assert_eq!(results[0].path, "open-task.md");
    }

    #[test]
    fn test_exact_title_outranks_prefix_and_body() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        // Doc 1: Exact title match
        idx.update_document(
            "arc-rwlock.md",
            "ARC and RwLock",
            "Rust concurrency primitive guide",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        // Doc 2: Prefix title match
        idx.update_document(
            "vscode-arch.md",
            "Vs Code Architecture",
            "System architecture overview",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        // Doc 3: Exact body match, irrelevant title
        idx.update_document(
            "random.md",
            "Geometric Math",
            "An arc of a circle is curved",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("ARC", 10, basalt_types::SearchOptions::default())
            .unwrap();

        assert!(results.len() >= 3);
        // Exact title MUST be ranked #1
        assert_eq!(results[0].path, "arc-rwlock.md");
        // Title prefix MUST be ranked above body exact match
        assert_eq!(results[1].path, "vscode-arch.md");
        assert_eq!(results[2].path, "random.md");

        // Score gap must be massive
        assert!(results[0].score > results[1].score);
        assert!(results[1].score > results[2].score);
    }

    #[test]
    fn test_multi_word_phrase_boost() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        // Doc 1: Contiguous exact phrase
        idx.update_document(
            "contiguous.md",
            "Architecture Guide",
            "Here we discuss server dispatch requests in detail",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        // Doc 2: Scattered words across multiple sentences
        idx.update_document(
            "scattered.md",
            "Other Doc",
            "The server is running. Can we dispatch now? Any requests pending?",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options(
                "server dispatch requests",
                10,
                basalt_types::SearchOptions::default(),
            )
            .unwrap();

        assert_eq!(results.len(), 2);
        assert_eq!(results[0].path, "contiguous.md");
        assert_eq!(results[1].path, "scattered.md");
        assert!(results[0].score > results[1].score);
    }

    #[test]
    fn test_heading_attribution_on_line_match() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        let doc_content = "\
# Section One
Some text in section one.
## Section Two
Target token target_marker is right here.
### Nested Sub
Another line.
";
        idx.update_document(
            "sections.md",
            "Section Test",
            doc_content,
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, _) = idx
            .search_with_options("target_marker", 10, basalt_types::SearchOptions::default())
            .unwrap();

        assert_eq!(results.len(), 1);
        assert!(!results[0].matches.is_empty());
        assert_eq!(
            results[0].matches[0].heading.as_deref(),
            Some("Section Two")
        );
    }

    #[test]
    fn test_multiline_nested_headings_attribution() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        let content = "\
# System Architecture
Preamble in architecture.
## FastApi Engine
Token alpha_hit is here in the engine.
### ASGI Translator
Token beta_hit is in the translator.
## Storage Engine
Token gamma_hit is in storage.
";
        idx.update_document(
            "fastapi.md",
            "FastAPI Deep Dive",
            content,
            "python backend",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // Alpha hit -> "FastApi Engine"
        let (res_alpha, _) = idx
            .search_with_options("alpha_hit", 5, Default::default())
            .unwrap();
        assert_eq!(
            res_alpha[0].matches[0].heading.as_deref(),
            Some("FastApi Engine")
        );

        // Beta hit -> "ASGI Translator"
        let (res_beta, _) = idx
            .search_with_options("beta_hit", 5, Default::default())
            .unwrap();
        assert_eq!(
            res_beta[0].matches[0].heading.as_deref(),
            Some("ASGI Translator")
        );

        // Gamma hit -> "Storage Engine" (popped ASGI Translator)
        let (res_gamma, _) = idx
            .search_with_options("gamma_hit", 5, Default::default())
            .unwrap();
        assert_eq!(
            res_gamma[0].matches[0].heading.as_deref(),
            Some("Storage Engine")
        );
    }

    #[test]
    fn test_tag_scoped_with_exact_fulltext() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        idx.update_document(
            "rust-guide.md",
            "Rust Memory Management",
            "Comprehensive guide to Rust memory safety",
            "rust systems",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        idx.update_document(
            "c-guide.md",
            "C Memory Management",
            "Comprehensive guide to C manual memory",
            "c systems",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        idx.commit().unwrap();

        // Query with tag:rust and memory
        let (res, total) = idx
            .search_with_options("tag:rust memory", 10, Default::default())
            .unwrap();

        assert_eq!(total, 1);
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].path, "rust-guide.md");
    }

    #[test]
    fn test_leaf_kind_scoped_queries() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        idx.update_document(
            "arch.drawing",
            "Architecture Diagram",
            "Vector diagram of system architecture",
            "",
            Some(basalt_types::DocumentKind::Drawing),
        )
        .unwrap();

        idx.update_document(
            "arch.canvas",
            "System Map Canvas",
            "Canvas node describing system architecture",
            "",
            Some(basalt_types::DocumentKind::Canvas),
        )
        .unwrap();

        idx.update_document(
            "arch.md",
            "Architecture Note",
            "Markdown note describing system architecture",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();

        idx.commit().unwrap();

        // 1. Unscoped query matches all 3
        let (all, total) = idx
            .search_with_options("architecture", 10, Default::default())
            .unwrap();
        assert_eq!(total, 3);
        assert_eq!(all.len(), 3);

        // 2. Scoped query :d architecture matches ONLY drawing
        let (drawings, d_total) = idx
            .search_with_options(":d architecture", 10, Default::default())
            .unwrap();
        assert_eq!(d_total, 1);
        assert_eq!(drawings.len(), 1);
        assert_eq!(drawings[0].path, "arch.drawing");
        assert_eq!(
            drawings[0].leaf_kind,
            Some(basalt_types::DocumentKind::Drawing)
        );

        // 3. Scoped query :c architecture matches ONLY canvas
        let (canvases, c_total) = idx
            .search_with_options(":c architecture", 10, Default::default())
            .unwrap();
        assert_eq!(c_total, 1);
        assert_eq!(canvases.len(), 1);
        assert_eq!(canvases[0].path, "arch.canvas");
        assert_eq!(
            canvases[0].leaf_kind,
            Some(basalt_types::DocumentKind::Canvas)
        );

        // 4. Scoped query :m matches ONLY markdown note
        let (notes, m_total) = idx
            .search_with_options(":m architecture", 10, Default::default())
            .unwrap();
        assert_eq!(m_total, 1);
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].path, "arch.md");
        assert_eq!(
            notes[0].leaf_kind,
            Some(basalt_types::DocumentKind::Markdown)
        );
    }

    #[test]
    fn test_title_match_prepended_when_query_matches_title() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();

        idx.update_document(
            "cropia.drawing",
            "CroPia new Agent Architecture",
            "visualSeverity == \"critical\"",
            "",
            Some(basalt_types::DocumentKind::Drawing),
        )
        .unwrap();
        idx.commit().unwrap();

        let (results, total) = idx
            .search_with_options(":d cr", 10, Default::default())
            .unwrap();

        assert_eq!(total, 1);
        assert_eq!(results.len(), 1);
        let doc = &results[0];
        assert_eq!(doc.title, "CroPia new Agent Architecture");
        assert!(
            doc.matches.len() >= 2,
            "expected title match and body match"
        );

        // Match 0 MUST be the Title match
        assert_eq!(doc.matches[0].heading.as_deref(), Some("Title"));
        assert_eq!(doc.matches[0].text, "CroPia new Agent Architecture");
        assert_eq!(doc.matches[0].line_number, 0);
        assert_eq!(
            doc.matches[0].anchor,
            Some(basalt_types::SearchAnchor::Title)
        );
        assert!(!doc.matches[0].highlights.is_empty());

        // Match 1 is the secondary body match
        assert_eq!(doc.matches[1].text, "visualSeverity == \"critical\"");
    }

    #[test]
    fn tag_compiler_agrees_with_pattern_ground_truth() {
        use basalt_types::{TagKey, TagPattern};

        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        let fixture = [
            ("a.md", "a"),
            ("ab.md", "a/b"),
            ("abc.md", "a/b/c"),
            ("abd.md", "a/bd"),
            ("xb.md", "x/b"),
            ("y.md", "y"),
        ];
        for (path, tag) in fixture {
            idx.update_document(
                path,
                path,
                "body",
                tag,
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();

        for operand in ["a", "a/b", "a/b/", "*/b", "a/b/c"] {
            let pattern = TagPattern::parse(operand).expect("valid operand");
            let mut expected: Vec<String> = fixture
                .iter()
                .filter(|(_, tag)| pattern.matches(&TagKey::parse(tag).expect("valid fixture tag")))
                .map(|(path, _)| path.to_string())
                .collect();
            expected.sort_unstable();
            assert_eq!(
                tag_paths(&idx, &format!("tag:{operand}")),
                expected,
                "compiler diverged from TagPattern for {operand}"
            );
        }
    }

    #[test]
    fn conjunction_of_negations_still_matches() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for (path, tag) in [("a.md", "a"), ("b.md", "b"), ("c.md", "c")] {
            idx.update_document(
                path,
                path,
                "body",
                tag,
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();
        assert_eq!(tag_paths(&idx, "-tag:a -tag:b"), vec!["c.md"]);
    }

    #[test]
    fn bare_scope_query_lists_the_kind() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "board.md",
            "board",
            "cards",
            "",
            Some(basalt_types::DocumentKind::Canvas),
        )
        .unwrap();
        idx.update_document(
            "note.md",
            "note",
            "text",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        assert_eq!(tag_paths(&idx, ":c"), vec!["board.md"]);
        assert_eq!(tag_paths(&idx, ":m"), vec!["note.md"]);
    }

    #[test]
    fn task_scope_filters_checkbox_notes() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "tasks.md",
            "tasks",
            "- [ ] ship it\n- [x] done it",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "plain.md",
            "plain",
            "no checkboxes",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        assert_eq!(tag_paths(&idx, ":t"), vec!["tasks.md"]);
    }

    #[test]
    fn tag_only_query_survives_text_toggles() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "tagged.md",
            "tagged",
            "property-only hit",
            "ideas",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options(
                "tag:ideas",
                10,
                basalt_types::SearchOptions {
                    whole_word: true,
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(results.len(), 1, "toggles must not filter a tag-only hit");
    }
    #[test]
    fn stemmed_fuzzy_distance_uses_stem_length_not_surface_length() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "run.md",
            "run",
            "running releases the build",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "fun.md",
            "fun",
            "fun things happen",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, _) = idx
            .search_with_options("running", 10, Default::default())
            .unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(
            paths,
            vec!["run.md"],
            "stem `run` is <4 chars: no dist-1 expansion"
        );
    }

    #[test]
    fn primary_results_skip_fuzzy_fallback_when_limit_is_met() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "pack.md",
            "pack",
            "pack exact",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "park.md",
            "park",
            "park typo neighbour",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (results, total) = idx
            .search_with_options("pack", 1, Default::default())
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(
            total, 1,
            "fuzzy expansion is skipped once primary hits fill the limit"
        );
        assert_eq!(results[0].path, "pack.md");
    }

    #[test]
    fn context_lines_are_configurable_and_default_to_zero() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "note.md",
            "note",
            "one
two
needle
three
four",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();
        let (compact, _) = idx
            .search_with_options("needle", 5, Default::default())
            .unwrap();
        assert!(compact[0].matches[0].context_before.is_empty());
        assert!(compact[0].matches[0].context_after.is_empty());
        let (expanded, _) = idx
            .search_with_options_and_context("needle", 5, Default::default(), 4)
            .unwrap();
        assert_eq!(expanded[0].matches[0].context_before.len(), 2);
        assert_eq!(expanded[0].matches[0].context_after.len(), 2);
    }

    #[test]
    fn scoped_query_aborts_mid_extraction_when_superseded() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        for i in 0..80 {
            idx.update_document(
                &format!("n{i}.md"),
                "n",
                "line alpha beta",
                "",
                Some(basalt_types::DocumentKind::Markdown),
            )
            .unwrap();
        }
        idx.commit().unwrap();
        let calls = AtomicUsize::new(0);
        let superseded = || {
            calls.fetch_add(1, Ordering::Relaxed);
            calls.load(Ordering::Relaxed) >= 3
        };
        let (results, total) = idx
            .search_with_options_loader_and_context(
                "line:(alpha beta)",
                10,
                Default::default(),
                None,
                0,
                &superseded,
            )
            .unwrap();
        assert!(results.is_empty());
        assert_eq!(total, 0);
    }

    #[test]
    fn empty_index_exhaustive_and_regex_queries_do_not_panic() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        let opts_case = basalt_types::SearchOptions {
            case_sensitive: true,
            ..Default::default()
        };
        let (r1, t1) = idx.search_with_options("hello", 10, opts_case).unwrap();
        assert!(r1.is_empty() && t1 == 0);
        let (r2, t2) = idx
            .search_with_options("task-todo:hello", 10, Default::default())
            .unwrap();
        assert!(r2.is_empty() && t2 == 0);
        let opts_regex = basalt_types::SearchOptions {
            regex: true,
            case_sensitive: true,
            ..Default::default()
        };
        let (r3, t3) = idx.search_with_options("hel.*", 10, opts_regex).unwrap();
        assert!(r3.is_empty() && t3 == 0);
    }

    #[test]
    fn scoped_search_handles_unicode_case_underscores_and_custom_tasks() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "custom.md",
            "custom",
            "- [/] fix_bug Übung Москва\n> - [ ] quoted_item\n",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        let (underscore, _) = idx
            .search_with_options("task:fix_bug", 10, Default::default())
            .unwrap();
        assert_eq!(underscore.len(), 1, "underscore task term must match");

        let (unicode, _) = idx
            .search_with_options("task:übung", 10, Default::default())
            .unwrap();
        assert_eq!(unicode.len(), 1, "non-ASCII case-insensitive task must match");

        let (cyrillic, _) = idx
            .search_with_options("line:(москва)", 10, Default::default())
            .unwrap();
        assert_eq!(cyrillic.len(), 1, "Cyrillic case-insensitive line must match");

        let (quoted, _) = idx
            .search_with_options("task:quoted_item", 10, Default::default())
            .unwrap();
        assert_eq!(quoted.len(), 1, "blockquoted task must set has_task");
    }

    #[test]
    fn live_remove_and_update_during_fresh_bulk_ingest_are_never_dropped() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.begin_bulk_ingest();
        idx.bulk_insert_document_prepared(
            "a.md",
            "a",
            "alpha original",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        idx.bulk_insert_document_prepared(
            "b.md",
            "b",
            "beta to delete",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        // Live edit + delete arrive mid-bulk-ingest.
        idx.update_document_prepared(
            "a.md",
            "a",
            "alpha replaced",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        idx.remove_document("b.md").unwrap();
        idx.finish_bulk_ingest().unwrap();

        let (orig, _) = idx
            .search_with_options("original", 10, Default::default())
            .unwrap();
        assert!(orig.is_empty(), "live update during bulk ingest must replace old doc");
        let (rep, _) = idx
            .search_with_options("replaced", 10, Default::default())
            .unwrap();
        assert_eq!(rep.len(), 1);
        let (deleted, _) = idx
            .search_with_options("delete", 10, Default::default())
            .unwrap();
        assert!(deleted.is_empty(), "live remove during bulk ingest must delete doc");
    }

    #[test]
    fn abort_bulk_ingest_restores_steady_writer_and_preserves_live_edit() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.begin_bulk_ingest();
        idx.bulk_insert_document_prepared(
            "bulk.md",
            "bulk",
            "abortbulk partial prose",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        idx.update_document_prepared(
            "live.md",
            "live",
            "livesurvive concurrent edit",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        idx.abort_bulk_ingest();

        idx.update_document_prepared(
            "after.md",
            "after",
            "afterabort steady write",
            "",
            Some(basalt_types::DocumentKind::Markdown),
            Some(false),
            true,
        )
        .unwrap();
        idx.commit().unwrap();
        let (live, _) = idx
            .search_with_options("livesurvive", 10, Default::default())
            .unwrap();
        assert_eq!(live.len(), 1);
        let (after, _) = idx
            .search_with_options("afterabort", 10, Default::default())
            .unwrap();
        assert_eq!(after.len(), 1);
    }

    #[test]
    fn negated_term_does_not_fuzzily_exclude_edit_distance_one_neighbors() {
        let dir = tempdir().unwrap();
        let idx = TantivyIndex::open_or_create(dir.path()).unwrap();
        idx.update_document(
            "keep.md",
            "keep",
            "borow words here",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.update_document(
            "drop.md",
            "drop",
            "borow world here",
            "",
            Some(basalt_types::DocumentKind::Markdown),
        )
        .unwrap();
        idx.commit().unwrap();

        // Query has a 1-edit typo on positive term (`borrow` -> matches `borow` via
        // fuzzy fallback) plus negated `-world`. `keep.md` contains `words` (1 edit
        // from `world`) and must NOT be excluded by `-world`.
        let (results, _) = idx
            .search_with_options("borrow -world", 10, Default::default())
            .unwrap();
        let paths: Vec<&str> = results.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, vec!["keep.md"]);
    }
}
