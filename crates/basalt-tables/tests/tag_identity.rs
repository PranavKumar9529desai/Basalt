//! Tag comparisons use one identity across surfaces (ADR-108/109).
//! These probes assert the table engine agrees with the index and the tag
//! records on Unicode form, segment boundaries and pseudo-tags.

use basalt_tables::{execute_query, QueryResult};
use basalt_vault::Vault;

fn total(vault: &Vault, predicate: &str) -> usize {
    // Project `file.tags` so the page rows carry the tags `hastag` reads;
    // the projection analyser does not yet infer that from the function.
    let query = format!("TABLE file.name, file.tags WHERE {predicate}");
    let result: QueryResult = execute_query(vault, &query).expect("query must execute");
    result.total
}

fn vault_with_tags() -> Vault {
    let mut vault = Vault::new();
    vault.add_note("notes/cafe.md", "# Café\n\nTags: #Café\n");
    vault.add_note("notes/nested.md", "# Nested\n\nTags: #a/b/c\n");
    vault.add_note("notes/sibling.md", "# Sibling\n\nTags: #a/bc\n");
    // Inline `#fff` is skipped by the note scanner, so put the pseudo-tag in
    // frontmatter: the raw token is stored, and only identity can refuse it.
    vault.add_note(
        "notes/color.md",
        "---\ntags: [\"fff\", \"1984\"]\n---\n# Color\n",
    );
    vault
}

#[test]
fn hastag_matches_the_canonical_unicode_form() {
    let vault = vault_with_tags();
    // An NFD operand must reach the NFC spelling stored for the note, the
    // same way a `tag:` search operand does.
    assert_eq!(total(&vault, "hastag(\"cafe\u{301}\")"), 1);
    assert_eq!(total(&vault, "hastag(\"CAFÉ\")"), 1);
}

#[test]
fn hastag_matches_whole_segments_only() {
    let vault = vault_with_tags();
    assert_eq!(total(&vault, "hastag(\"a/b\")"), 1);
    assert_eq!(total(&vault, "hastag(\"*/bc\")"), 1);
    assert_eq!(total(&vault, "hastag(\"a/bc\")"), 1);
}

#[test]
fn hastag_rejects_tokens_that_cannot_name_a_tag() {
    let vault = vault_with_tags();
    let tags = &vault
        .metadata("notes/color.md")
        .expect("fixture metadata")
        .tags;
    assert!(
        tags.iter().any(|t| t.as_str() == "fff") && tags.iter().any(|t| t.as_str() == "1984"),
        "the fixture must actually store the raw pseudo-tags"
    );
    assert_eq!(total(&vault, "hastag(\"fff\")"), 0);
    assert_eq!(total(&vault, "hastag(\"#1984\")"), 0);
}

#[test]
fn basecontains_on_tag_lists_uses_the_same_identity() {
    let vault = vault_with_tags();
    assert_eq!(total(&vault, "basecontains(list(\"a/b/c\"), \"a/b\")"), 4);
    assert_eq!(total(&vault, "basecontains(list(\"a/bc\"), \"a/b\")"), 0);
    assert_eq!(
        total(&vault, "basecontains(list(\"Café\"), \"cafe\u{301}\")"),
        4
    );
}
