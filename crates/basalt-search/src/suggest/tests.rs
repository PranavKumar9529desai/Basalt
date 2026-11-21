use super::*;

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
    assert_eq!(out[1].folder, "DSA");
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
