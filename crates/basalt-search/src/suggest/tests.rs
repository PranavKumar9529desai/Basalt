use super::*;

use basalt_types::{AssetInfo, DocumentKind, FileType};
use basalt_vault::Vault;

fn notes() -> SuggestIndex {
    SuggestIndex::new(vec![
        SuggestEntry::from_path("IBM MainFrame.md", SuggestKind::Note, 1),
        SuggestEntry::from_path("Map.md", SuggestKind::Note, 9),
        SuggestEntry::from_path("DSA/Map.md", SuggestKind::Note, 0),
        SuggestEntry::from_path("Marathi Classics.md", SuggestKind::Note, 0),
        SuggestEntry::from_path("Max Area of Island.md", SuggestKind::Note, 2),
        SuggestEntry::from_path("DSA", SuggestKind::Folder, 0),
    ])
}

fn titles(suggestions: &[Suggestion]) -> Vec<&str> {
    suggestions.iter().map(|s| s.title.as_str()).collect()
}

#[test]
fn indices_basis_follows_query_shape() {
    let by_title = notes().suggest("map", SuggestMode::OpenFile, 10);
    assert!(!by_title.is_empty());
    assert!(by_title
        .iter()
        .all(|s| s.indices_basis == SuggestIndicesBasis::Title));

    let by_path = notes().suggest("dsa/", SuggestMode::OpenFile, 10);
    assert!(!by_path.is_empty());
    assert!(by_path
        .iter()
        .all(|s| s.indices_basis == SuggestIndicesBasis::Path));
}

#[test]
fn prefix_matches() {
    let out = notes().suggest("ibm", SuggestMode::InsertLink, 5);
    assert_eq!(out.first().map(|s| s.title.as_str()), Some("IBM MainFrame"));
}

/// The reported bug: `mainframe` is a substring, not a prefix.
#[test]
fn substring_matches_mid_word() {
    let out = notes().suggest("mainframe", SuggestMode::InsertLink, 5);
    assert_eq!(titles(&out), vec!["IBM MainFrame"]);
}

#[test]
fn subsequence_input_resolves_through_fuzzy_tier() {
    // Not a prefix, not a contiguous substring, not the acronym ("im"):
    // only the Nucleo subsequence tier can match this.
    let out = notes().suggest("ibmanf", SuggestMode::InsertLink, 5);
    assert_eq!(titles(&out), vec!["IBM MainFrame"]);
}

#[test]
fn fuzzy_matches_keep_a_usable_score() {
    // Regression: the penalty needs real match indices. Synthesising a span
    // from the score itself pushed every fuzzy hit to 0 (and allocated a
    // Vec of `score` elements per candidate per keystroke).
    let out = notes().suggest("ibmanf", SuggestMode::InsertLink, 5);
    assert_eq!(titles(&out), vec!["IBM MainFrame"]);
    assert!(out[0].score > 0, "fuzzy score collapsed to 0: {out:?}");
}

#[test]
fn folder_with_a_note_name_is_not_ambiguous() {
    // `DSA` exists as a folder; the note `DSA.md` must not be flagged as an
    // ambiguous link target because of it.
    let index = SuggestIndex::new(vec![
        SuggestEntry::from_path("DSA.md", SuggestKind::Note, 3),
        SuggestEntry::from_path("DSA", SuggestKind::Folder, 0),
    ]);
    let out = index.suggest("DSA", SuggestMode::InsertLink, 5);
    let note = out
        .iter()
        .find(|s| s.kind == SuggestKind::Note)
        .expect("note row");
    assert!(
        !note.ambiguous,
        "folder name must not make the note ambiguous"
    );
}

#[test]
fn transpositions_are_not_repaired() {
    // Pins the documented limit: Nucleo is a subsequence matcher, not an
    // edit-distance one. If this ever starts matching, someone changed the
    // algorithm and the docs above must change with it.
    assert!(notes()
        .suggest("mainfarme", SuggestMode::InsertLink, 5)
        .is_empty());
}

#[test]
fn backlink_popularity_breaks_ties_between_equal_matches() {
    // Both start with "ma"; only one is linked from anywhere.
    let out = notes().suggest("ma", SuggestMode::InsertLink, 5);
    let first = out.first().map(|s| s.title.as_str());
    assert_eq!(
        first,
        Some("Map"),
        "popular note should lead: {:?}",
        titles(&out)
    );

    // Same query in OpenFile mode must not reorder by popularity.
    let open = notes().suggest("ma", SuggestMode::OpenFile, 5);
    assert!(!open.is_empty());
}

#[test]
fn duplicate_titles_are_flagged_ambiguous() {
    let out = notes().suggest("map", SuggestMode::InsertLink, 5);
    assert_eq!(out.len(), 2, "both Map notes should be offered");
    assert!(out.iter().all(|s| s.ambiguous));
    assert_eq!(out[0].folder, "", "root Map has no folder");
    assert_eq!(out[0].link_target, "Map");
    assert_eq!(out[1].folder, "DSA");
    assert_eq!(out[1].link_target, "DSA/Map");
}

#[test]
fn folder_suggestions_keep_their_name() {
    let out = notes().suggest("DSA", SuggestMode::InsertLink, 5);
    assert!(titles(&out).contains(&"DSA"));
}

#[test]
fn folders_are_not_offered_when_opening_files() {
    for query in ["", "dsa", "dsa/"] {
        let out = notes().suggest(query, SuggestMode::OpenFile, 10);
        assert!(
            out.iter().all(|s| s.kind == SuggestKind::Note),
            "open mode offered a folder for {query:?}: {out:?}"
        );
    }
    // Link completion still gets the folder.
    let out = notes().suggest("dsa", SuggestMode::InsertLink, 10);
    assert!(out.iter().any(|s| s.kind == SuggestKind::Folder));
}

#[test]
fn empty_query_returns_most_linked_first() {
    let out = notes().suggest("", SuggestMode::InsertLink, 3);
    assert_eq!(out.first().map(|s| s.title.as_str()), Some("Map"));
    assert_eq!(out.len(), 3);
}

#[test]
fn unknown_query_returns_nothing() {
    assert!(notes()
        .suggest("zzzzzz", SuggestMode::InsertLink, 5)
        .is_empty());
}

fn asset(path: &str) -> AssetInfo {
    AssetInfo {
        path: path.to_string(),
        file_name: path.rsplit('/').next().unwrap_or(path).to_string(),
        file_type: FileType::Other,
        mime_type: "application/octet-stream".to_string(),
        size_bytes: 0,
        content_hash: String::new(),
        width: None,
        height: None,
        embeds_by: Vec::new(),
        linked_by: Vec::new(),
    }
}

/// Production buckets as in `basalt-vault` candidates: notes/PDF/Office in
/// the graph metadata, `.base`/media/plugin files in the asset index.
fn sample_vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("note.md", "# Note\n");
    vault.add_note(
        "board.kanban.md",
        "---\nkanban-plugin: board\n---\n\n## To Do\n",
    );
    vault.add_note("Renamed.md", "---\nkanban-plugin: board\n---\n\n## To Do\n");
    vault.add_note(
        "Team.md",
        "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nEND:VCALENDAR\n```\n",
    );
    vault.add_note("paper.pdf", "");
    vault.add_note("letter.docx", "");
    vault.add_note("docs/Guide.md", "# Guide\n");
    for path in [
        "Projects.base",
        "docs/Plan.base",
        "photo.png",
        "sketch.tldraw",
    ] {
        vault.upsert_asset(asset(path));
    }
    vault
}

fn by_path<'a>(suggestions: &'a [Suggestion], path: &str) -> &'a Suggestion {
    suggestions
        .iter()
        .find(|s| s.path == path)
        .unwrap_or_else(|| panic!("{path} missing from {suggestions:?}"))
}

#[test]
fn open_file_from_vault_returns_switcher_files_with_kinds_and_leaf_kinds() {
    let vault = sample_vault();
    let index = SuggestIndex::from_vault(&vault, &[]);
    let out = index.suggest("", SuggestMode::OpenFile, 50);
    let mut paths: Vec<&str> = out.iter().map(|s| s.path.as_str()).collect();
    paths.sort_unstable();
    assert_eq!(
        paths,
        vec![
            "Projects.base",
            "Renamed.md",
            "Team.md",
            "board.kanban.md",
            "docs/Guide.md",
            "docs/Plan.base",
            "letter.docx",
            "note.md",
            "paper.pdf",
        ],
        "open file: notes + .base + pdf/office, no folders, no png, no plugin files"
    );

    assert_eq!(by_path(&out, "board.kanban.md").kind, SuggestKind::Note);
    assert_eq!(
        by_path(&out, "Renamed.md").leaf_kind,
        Some(DocumentKind::Kanban),
        "renamed marker-note keeps its content leaf kind"
    );
    assert_eq!(
        by_path(&out, "Team.md").leaf_kind,
        Some(DocumentKind::Calendar)
    );
    assert_eq!(
        by_path(&out, "board.kanban.md").leaf_kind,
        Some(DocumentKind::Kanban)
    );
    assert_eq!(by_path(&out, "Projects.base").kind, SuggestKind::Asset);
    assert_eq!(by_path(&out, "Projects.base").leaf_kind, None);
    assert_eq!(by_path(&out, "paper.pdf").kind, SuggestKind::Asset);
    assert_eq!(by_path(&out, "letter.docx").kind, SuggestKind::Asset);
}

#[test]
fn open_file_from_vault_includes_plugin_extensions_when_supplied() {
    let vault = sample_vault();
    let index = SuggestIndex::from_vault(&vault, &["tldraw"]);
    let out = index.suggest("", SuggestMode::OpenFile, 50);
    assert_eq!(by_path(&out, "sketch.tldraw").kind, SuggestKind::Asset);
    assert!(
        !out.iter().any(|s| s.path == "photo.png"),
        ".png media stays out even when plugin extensions are supplied: {out:?}"
    );
}

#[test]
fn insert_link_from_vault_includes_notes_folders_and_base_only() {
    let vault = sample_vault();
    let index = SuggestIndex::from_vault(&vault, &["tldraw"]);
    let out = index.suggest("", SuggestMode::InsertLink, 50);
    let paths: Vec<&str> = out.iter().map(|s| s.path.as_str()).collect();
    assert!(
        paths.contains(&"Projects.base"),
        "insert link keeps .base: {paths:?}"
    );
    let plan = by_path(&out, "docs/Plan.base");
    assert_eq!(plan.kind, SuggestKind::Asset);
    assert_eq!(plan.name, "Plan.base", ".base preserved in name");
    assert_eq!(plan.link_target, "Plan.base");
    assert_eq!(by_path(&out, "docs").kind, SuggestKind::Folder);
    assert_eq!(by_path(&out, "docs").link_target, "docs/");
    assert!(paths.contains(&"note.md"));
    assert!(
        !paths.contains(&"paper.pdf") && !paths.contains(&"letter.docx"),
        "pdf/office excluded from link completion: {paths:?}"
    );
    assert!(
        !paths.contains(&"photo.png") && !paths.contains(&"sketch.tldraw"),
        "media/plugin files excluded from link completion: {paths:?}"
    );

    // Link keys preserve the .base spelling so `[[Plan.base]]` resolves.
    let entry = SuggestEntry::from_path("docs/Plan.base", SuggestKind::Asset, 0);
    assert!(entry.link_keys.iter().any(|k| k == "plan.base"));
    assert!(entry.link_keys.iter().any(|k| k == "docs/plan.base"));

    // Querying the full .base name finds it in link mode.
    let hit = index.suggest("Plan.base", SuggestMode::InsertLink, 5);
    assert!(hit.iter().any(|s| s.path == "docs/Plan.base"), "{hit:?}");
}

fn compound_vault() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("note.md", "# Note\n");
    vault.add_note(
        "Excalidraw/ASGI Server.excalidraw.md",
        "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\nHello Excalidraw\n",
    );
    vault.add_note(
        "drawings/22 oct.excalidraw.md",
        "---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\nSecond drawing\n",
    );
    vault.add_note(
        "drawings/sketch.excalidraw",
        r#"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"t1","text":"Sketch","isDeleted":false}],"appState":{},"files":{}}"#,
    );
    vault.add_note("boards/roadmap.canvas", r#"{"nodes":[],"edges":[]}"#);
    vault.add_note(
        "boards/sprint.kanban.md",
        "---\nkanban-plugin: board\n---\n\n## To Do\n",
    );
    vault.add_note(
        "cal/events.calendar.md",
        "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nEND:VCALENDAR\n```\n",
    );
    vault.upsert_asset(asset("Projects.base"));
    vault
}

#[test]
fn insert_link_finds_drawings_by_their_excalidraw_suffix() {
    let vault = compound_vault();
    let index = SuggestIndex::from_vault(&vault, &[]);
    let out = index.suggest("excalidraw", SuggestMode::InsertLink, 20);
    let mut paths: Vec<&str> = out
        .iter()
        .filter(|s| s.kind == SuggestKind::Note)
        .map(|s| s.path.as_str())
        .collect();
    paths.sort_unstable();
    assert_eq!(
        paths,
        vec![
            "Excalidraw/ASGI Server.excalidraw.md",
            "drawings/22 oct.excalidraw.md",
            "drawings/sketch.excalidraw",
        ],
        "typing the drawing suffix must find every drawing form: {out:?}"
    );
    assert_eq!(
        by_path(&out, "Excalidraw/ASGI Server.excalidraw.md").title,
        "ASGI Server.excalidraw",
        "compound suffix stays in the display title"
    );
    assert_eq!(
        by_path(&out, "drawings/22 oct.excalidraw.md").title,
        "22 oct.excalidraw"
    );
    assert_eq!(
        by_path(&out, "drawings/22 oct.excalidraw.md").leaf_kind,
        Some(DocumentKind::Drawing)
    );
    assert_eq!(
        by_path(&out, "Excalidraw/ASGI Server.excalidraw.md").link_target,
        "ASGI Server.excalidraw"
    );
    assert_eq!(
        by_path(&out, "drawings/sketch.excalidraw").link_target,
        "sketch.excalidraw"
    );
    assert!(
        !out.iter().any(|s| s.path == "note.md"),
        "plain notes do not match the drawing suffix: {out:?}"
    );

    let exact = index.suggest("ASGI Server.excalidraw", SuggestMode::InsertLink, 5);
    assert_eq!(
        exact.first().map(|s| s.path.as_str()),
        Some("Excalidraw/ASGI Server.excalidraw.md"),
        "Obsidian shorthand resolves as an exact link key"
    );
}

#[test]
fn insert_link_titles_keep_canvas_kanban_calendar_suffixes() {
    let vault = compound_vault();
    let index = SuggestIndex::from_vault(&vault, &[]);
    let out = index.suggest("", SuggestMode::InsertLink, 50);

    assert_eq!(
        by_path(&out, "boards/roadmap.canvas").title,
        "roadmap.canvas"
    );
    assert_eq!(
        by_path(&out, "boards/sprint.kanban.md").title,
        "sprint.kanban"
    );
    assert_eq!(
        by_path(&out, "cal/events.calendar.md").title,
        "events.calendar"
    );
    assert_eq!(by_path(&out, "Projects.base").title, "Projects.base");
    assert_eq!(by_path(&out, "note.md").title, "note");
    assert_eq!(
        by_path(&out, "boards/roadmap.canvas").link_target,
        "roadmap.canvas"
    );
    assert_eq!(
        by_path(&out, "boards/sprint.kanban.md").link_target,
        "sprint.kanban"
    );
    assert_eq!(
        by_path(&out, "cal/events.calendar.md").link_target,
        "events.calendar"
    );
    assert_eq!(by_path(&out, "Projects.base").link_target, "Projects.base");
    assert_eq!(by_path(&out, "note.md").link_target, "note");
    assert_eq!(
        by_path(&out, "boards/roadmap.canvas").leaf_kind,
        Some(DocumentKind::Canvas)
    );

    for (query, path) in [
        ("canvas", "boards/roadmap.canvas"),
        ("kanban", "boards/sprint.kanban.md"),
        ("calendar", "cal/events.calendar.md"),
        ("base", "Projects.base"),
    ] {
        let hits = index.suggest(query, SuggestMode::InsertLink, 10);
        assert!(
            hits.iter().any(|s| s.path == path),
            "query {query:?} must find {path}: {hits:?}"
        );
    }
}

#[test]
fn ambiguous_note_targets_keep_compound_suffixes() {
    let index = SuggestIndex::new(vec![
        SuggestEntry::from_path("A/board.canvas", SuggestKind::Note, 0),
        SuggestEntry::from_path("B/board.canvas", SuggestKind::Note, 0),
        SuggestEntry::from_path("A/sketch.excalidraw.md", SuggestKind::Note, 0),
        SuggestEntry::from_path("B/sketch.excalidraw.md", SuggestKind::Note, 0),
    ]);
    let canvas = index.suggest("board", SuggestMode::InsertLink, 5);
    assert!(canvas.iter().all(|s| s.ambiguous));
    assert_eq!(
        canvas
            .iter()
            .map(|s| s.link_target.as_str())
            .collect::<Vec<_>>(),
        vec!["A/board.canvas", "B/board.canvas"]
    );
    let drawing = index.suggest("sketch", SuggestMode::InsertLink, 5);
    assert_eq!(
        drawing
            .iter()
            .map(|s| s.link_target.as_str())
            .collect::<Vec<_>>(),
        vec!["A/sketch.excalidraw", "B/sketch.excalidraw"]
    );
}

#[test]
fn link_keys_come_from_the_resolver() {
    let entry = SuggestEntry::from_path(
        "Fleeing/Projects/Chatbot/Machine Learning.md",
        SuggestKind::Note,
        0,
    );
    assert!(entry.link_keys.iter().any(|k| k == "machine learning"));
    assert!(entry
        .link_keys
        .iter()
        .any(|k| k == "fleeing/projects/chatbot/machine learning"));
}

#[test]
fn cancellable_build_and_scored_query_abort_when_superseded() {
    let vault = sample_vault();
    assert!(SuggestIndex::from_vault_cancellable(&vault, &[], &|| true).is_none());

    let index = SuggestIndex::from_vault(&vault, &[]);
    assert!(index
        .suggest_with_predicate("note", SuggestMode::OpenFile, 10, &|| true)
        .is_none());
}

#[test]
fn non_ascii_titles_and_paths_never_panic() {
    let index = SuggestIndex::new(vec![
        SuggestEntry::from_path("Café 日本語 🎉 Notes.md", SuggestKind::Note, 0),
        SuggestEntry::from_path("docs/Éclair.md", SuggestKind::Note, 0),
    ]);
    for query in ["café", "CAFÉ", "日本語", "notes", "🎉", "docs/éclair"] {
        let out = index.suggest(query, SuggestMode::OpenFile, 10);
        for suggestion in out {
            let basis = match suggestion.indices_basis {
                SuggestIndicesBasis::Title => &suggestion.title,
                SuggestIndicesBasis::Path => &suggestion.path,
            };
            for index in &suggestion.indices {
                assert!(
                    basis.is_char_boundary(*index as usize),
                    "{query:?} produced non-boundary offset in {basis:?}"
                );
            }
        }
    }
    assert_eq!(
        index.suggest("café", SuggestMode::OpenFile, 5)[0].title,
        "Café 日本語 🎉 Notes"
    );
}

#[test]
fn empty_query_top_k_selection_is_mode_filtered() {
    let index = notes();
    let link = index.suggest("", SuggestMode::InsertLink, 2);
    let open = index.suggest("", SuggestMode::OpenFile, 2);
    assert_eq!(link.len(), 2);
    assert_eq!(open.len(), 2);
    assert!(open.iter().all(|s| s.kind != SuggestKind::Folder));
    assert_eq!(link.first().map(|s| s.title.as_str()), Some("Map"));
}
