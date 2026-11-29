use super::*;

#[test]
fn lane_title_wip_parsing() {
    assert_eq!(parse_lane_title("To Do (5)"), ("To Do".into(), Some(5)));
    assert_eq!(parse_lane_title("To Do"), ("To Do".into(), None));
    assert_eq!(parse_lane_title("Done (0)"), ("Done".into(), Some(0)));
    // Parens mid-title are not a WIP suffix.
    assert_eq!(parse_lane_title("(inbox)"), ("(inbox)".into(), None));
    assert_eq!(
        parse_lane_title("Backlog (12/30)"),
        ("Backlog (12/30)".into(), None)
    );
}

#[test]
fn card_prefix_variants() {
    assert_eq!(parse_card_prefix("- [ ] Buy milk\n"), Some(("- [ ] ", ' ')));
    assert_eq!(parse_card_prefix("- [x] done\n"), Some(("- [x] ", 'x')));
    assert_eq!(parse_card_prefix("* [/] wip\n"), Some(("* [/] ", '/')));
    assert_eq!(parse_card_prefix("- [ ]"), Some(("- [ ]", ' ')));
    assert_eq!(
        parse_card_prefix("- [ ]  two spaces\n"),
        Some(("- [ ] ", ' '))
    );
    assert_eq!(parse_card_prefix("plain text\n"), None);
    assert_eq!(parse_card_prefix("- []\n"), None);
}

#[test]
fn thematic_break_variants() {
    assert!(is_thematic_break("***"));
    assert!(is_thematic_break("---"));
    assert!(is_thematic_break("___"));
    assert!(is_thematic_break("* * *"));
    assert!(!is_thematic_break("**"));
    assert!(!is_thematic_break("* text"));
}

#[test]
fn block_id_and_metadata() {
    assert_eq!(
        extract_block_id("Buy milk  @2026-01-07  ^abc123"),
        Some("abc123".into())
    );
    assert_eq!(extract_block_id("no id here"), None);
    assert_eq!(extract_block_id("ends with caret ^"), None);

    let meta = extract_metadata("Buy milk  @2026-01-07  @@14:30  #errand  #work/ops");
    assert_eq!(meta.date.as_deref(), Some("2026-01-07"));
    assert_eq!(meta.time.as_deref(), Some("14:30"));
    assert_eq!(meta.tags, vec!["#errand", "#work/ops"]);
}

#[test]
fn blank_lines_between_marker_and_archive_heading() {
    // `***` + blank + `## Archive` must still be archive-eligible
    // (mdast drops blank siblings).
    let content = "\
---
kanban-plugin: board
---

## In Progress

- [ ] write

***

## Archive

- [ ] old
";
    let board = parse_kanban(content).unwrap();
    assert!(board.archive.is_some());
    assert_eq!(board.archive.as_ref().unwrap().entries.len(), 2); // blank + card
}

#[test]
fn complete_marker_keeps_position() {
    let content = "\
---
kanban-plugin: board
---

## To Do

**Complete**

- [ ] a

- [ ] b

## Next

- [ ] c
";
    let board = parse_kanban(content).unwrap();
    let lane = &board.lanes[0];
    assert!(lane.should_mark_complete);
    // Marker + cards stay in the lane's entries in order.
    let texts: Vec<&str> = lane
        .entries
        .iter()
        .map(|e| match e {
            LaneEntry::Raw(s) => s.trim(),
            LaneEntry::Card(c) => c.title_raw.as_str(),
        })
        .collect();
    assert_eq!(texts, vec!["", "**Complete**", "", "a", "", "b"]);
    assert_eq!(board.lanes[1].entries.len(), 2); // blank + card
}

#[test]
fn multiline_card_continuations() {
    let content = "\
---
kanban-plugin: board
---

## To Do

- [ ] first line
      second line
\tthird line

- [ ] single
";
    let board = parse_kanban(content).unwrap();
    let lane = &board.lanes[0];
    let cards: Vec<&Card> = lane
        .entries
        .iter()
        .filter_map(|e| match e {
            LaneEntry::Card(c) => Some(c),
            LaneEntry::Raw(_) => None,
        })
        .collect();
    assert_eq!(cards.len(), 2);
    assert_eq!(cards[0].lines.len(), 2);
    assert_eq!(cards[0].lines[0], "      second line\n");
    assert_eq!(cards[0].lines[1], "\tthird line\n");
    assert_eq!(cards[1].lines.len(), 0);
}

#[test]
fn unterminated_frontmatter_fails_soft() {
    let content = "---\nkanban-plugin: board\n";
    assert_eq!(
        parse_kanban(content),
        Err(KanbanError::UnterminatedFrontmatter)
    );
}

#[test]
fn lane_after_archive_fails_soft() {
    let content = "\
---
kanban-plugin: board
---

## One

- [ ] a

***

## Archive

- [ ] old

## Two

- [ ] b
";
    assert_eq!(parse_kanban(content), Err(KanbanError::ContentAfterArchive));
}

#[test]
fn raw_prose_does_not_attach_indented_lines_to_card() {
    let content = "\
---
kanban-plugin: board
---

## Lane

- [ ] Card 1
raw prose line
  indented block under raw
";
    let board = parse_kanban(content).unwrap();
    let serialized = crate::serialize::serialize_kanban(&board);
    assert_eq!(serialized, content);
    let lane = &board.lanes[0];
    assert_eq!(lane.entries.len(), 4);
    assert_eq!(lane.entries[0], LaneEntry::Raw("\n".to_string()));
    match &lane.entries[1] {
        LaneEntry::Card(c) => assert!(c.lines.is_empty()),
        _ => panic!("expected card"),
    }
    assert_eq!(
        lane.entries[2],
        LaneEntry::Raw("raw prose line\n".to_string())
    );
    assert_eq!(
        lane.entries[3],
        LaneEntry::Raw("  indented block under raw\n".to_string())
    );
}

#[test]
fn loose_card_item_with_blank_lines() {
    let content = "\
---
kanban-plugin: board
---

## Lane

- [ ] Card 1

  loose continuation paragraph
";
    let board = parse_kanban(content).unwrap();
    let serialized = crate::serialize::serialize_kanban(&board);
    assert_eq!(serialized, content);
    let lane = &board.lanes[0];
    assert_eq!(lane.entries[0], LaneEntry::Raw("\n".to_string()));
    match &lane.entries[1] {
        LaneEntry::Card(c) => {
            assert_eq!(c.lines.len(), 2);
            assert_eq!(c.lines[0], "\n");
            assert_eq!(c.lines[1], "  loose continuation paragraph\n");
        }
        _ => panic!("expected card"),
    }
}

#[test]
fn kanban_error_display_and_error() {
    let err: Box<dyn std::error::Error> = Box::new(KanbanError::UnterminatedFrontmatter);
    assert_eq!(format!("{err}"), "unterminated frontmatter");
    let err2: Box<dyn std::error::Error> = Box::new(KanbanError::ContentAfterArchive);
    assert_eq!(format!("{err2}"), "content after archive section");
}

#[test]
fn dot_closer_frontmatter_classifies_as_board() {
    let content = "\
---
kanban-plugin: board
...

## To Do

- [ ] a
";
    assert!(crate::is_kanban_content(content));
    let board = parse_kanban(content).unwrap();
    assert_eq!(
        board.frontmatter.as_deref(),
        Some("---\nkanban-plugin: board\n...\n")
    );
    assert_eq!(crate::serialize::serialize_kanban(&board), content);
}

#[test]
fn bom_frontmatter_classifies_as_board() {
    let content = "\u{feff}---\nkanban-plugin: board\n---\n\n## To Do\n\n- [ ] a\n";
    assert!(crate::is_kanban_content(content));
    let board = parse_kanban(content).unwrap();
    assert!(board.frontmatter.as_ref().unwrap().starts_with('\u{feff}'));
    assert_eq!(crate::serialize::serialize_kanban(&board), content);
}

#[test]
fn crlf_frontmatter_classifies_as_board() {
    let content = "---\r\nkanban-plugin: board\r\n---\r\n\r\n## To Do\r\n\r\n- [ ] a\r\n";
    assert!(crate::is_kanban_content(content));
    let board = parse_kanban(content).unwrap();
    assert_eq!(
        board.frontmatter.as_deref(),
        Some("---\r\nkanban-plugin: board\r\n---\r\n")
    );
    assert_eq!(crate::serialize::serialize_kanban(&board), content);
}

#[test]
fn non_strict_frontmatter_fails_soft_to_markdown() {
    let cases: &[&str] = &[
        "--- \nkanban-plugin: board\n---\n## To Do\n", // padded opener
        "---\nkanban-plugin: board\n--- \n## To Do\n", // padded closer
        " ---\nkanban-plugin: board\n---\n## To Do\n", // leading whitespace
        "----\nkanban-plugin: board\n---\n## To Do\n", // four dashes
        "\n---\nkanban-plugin: board\n---\n## To Do\n", // leading blank line
        "---\nkanban-plugin: board\n---",              // closer at EOF
    ];
    for content in cases {
        assert!(!crate::is_kanban_content(content), "input: {content:?}");
    }
    assert_eq!(
        parse_kanban("---\nkanban-plugin: board\n--- \n## To Do\n"),
        Err(KanbanError::UnterminatedFrontmatter)
    );
}
