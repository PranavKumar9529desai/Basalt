use super::*;
use crate::{parse_drawing_content, EMPTY_DRAWING_JSON};

/// Small scene compressed with the reference `compressToBase64`.
const COMPRESSED_FIXTURE: &str = "N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcm+gV31TkXoBGdXNnSMAtCgw4CxcVEycA5tmbkYmGAFsYjMDQQBtUJFgJwKMGRB5zYAIzWwl8wAkNmegAIAZvnpaXgDyQniiajY0ACIaMM64CD5YNDAAvgC65OhQUADKYOjOCMCp5D7YmgbwJalAA=";

fn obsidian_doc(drawing: &str) -> String {
    format!(
        "---\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n---\n\n==⚠ Switch to EXCALIDRAW VIEW... ⚠==\n\n# Excalidraw Data\n## Text Elements\n- routes ^Jzdcv7eT\n- First item ^abc\n\n## Drawing\n{drawing}\n%%\n"
    )
}

#[test]
fn test_decompress_from_base64_fixture() {
    let json = decompress_from_base64(COMPRESSED_FIXTURE).expect("decompress failed");
    assert!(json.contains("\"type\":\"excalidraw\""));
    assert!(json.contains("Hello from Obsidian"));
}

#[test]
fn test_compressed_scene_round_trip() {
    let content = obsidian_doc(&format!("```compressed-json\n{}\n```", COMPRESSED_FIXTURE));
    let parsed = parse_obsidian_excalidraw(&content);
    let json = parsed.data_json.expect("scene expected");
    assert!(json.contains("Hello from Obsidian"));
    assert_eq!(parsed.text_elements, vec!["routes", "First item"]);
}

#[test]
fn test_json_fence_scene() {
    let content = obsidian_doc(
        "```json\n{\"type\":\"excalidraw\",\"version\":2,\"elements\":[{\"type\":\"text\",\"text\":\"Hello\",\"isDeleted\":false}],\"appState\":{},\"files\":{}}\n```",
    );
    let parsed = parse_obsidian_excalidraw(&content);
    let json = parsed.data_json.expect("scene expected");
    assert!(json.contains("\"Hello\""));
}

#[test]
fn test_unfenced_json_scene() {
    let content = obsidian_doc(
        "{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}",
    );
    let parsed = parse_obsidian_excalidraw(&content);
    assert!(parsed.data_json.is_some());
}

#[test]
fn test_missing_drawing_section_yields_none() {
    let content = "---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\nNot a drawing\n";
    let parsed = parse_obsidian_excalidraw(content);
    assert!(parsed.data_json.is_none());
}

#[test]
fn test_drawing_heading_as_last_line_without_newline_does_not_panic() {
    // Heading at EOF with no trailing newline — the old slice
    // `&content[heading_end + 1..]` walked past the end of the buffer.
    let content = "# Excalidraw Data\n## Drawing";
    let parsed = parse_obsidian_excalidraw(content);
    assert!(parsed.data_json.is_none());
    assert!(parsed.text_elements.is_empty());
}

#[test]
fn test_obsidian_format_detection_without_trailing_newline() {
    let content = "# Excalidraw Data\n## Drawing";
    assert!(is_obsidian_excalidraw_format(content));
    let parsed = parse_drawing_content(content);
    assert_eq!(parsed.data_json, EMPTY_DRAWING_JSON);
}

#[test]
fn test_strip_block_ref() {
    assert_eq!(strip_block_ref("routes ^Jzdcv7eT"), "routes");
    assert_eq!(strip_block_ref("First item ^abc"), "First item");
    assert_eq!(strip_block_ref("2^10 is eight"), "2^10 is eight");
    assert_eq!(strip_block_ref("Plain text"), "Plain text");
    assert_eq!(strip_block_ref("trailing space ^x1 "), "trailing space");
}

#[test]
fn test_serialize_obsidian_replaces_drawing_block_only() {
    let original = obsidian_doc(&format!("```compressed-json\n{}\n```", COMPRESSED_FIXTURE));
    let new_scene =
        "{\"type\":\"excalidraw\",\"version\":2,\"elements\":[{\"type\":\"text\",\"text\":\"Edited\",\"isDeleted\":false}],\"appState\":{},\"files\":{}}";
    let rewritten = serialize_obsidian_markdown(new_scene, &original);

    // Every non-Drawing section is preserved byte-for-byte.
    for section in [
        "excalidraw-plugin: parsed",
        "==⚠ Switch to EXCALIDRAW VIEW... ⚠==",
        "# Excalidraw Data",
        "## Text Elements",
        "- routes ^Jzdcv7eT",
        "- First item ^abc",
        "%%",
    ] {
        assert!(rewritten.contains(section), "lost section: {section}");
    }
    // The Drawing block now carries the fresh scene as an uncompressed json fence.
    assert!(rewritten.contains("```json\n"));
    assert!(rewritten.contains("\"text\":\"Edited\""));
    assert!(!rewritten.contains(COMPRESSED_FIXTURE));
}

#[test]
fn test_bare_line_text_elements() {
    // The plugin writes bare lines — not bullets.
    let content = "---\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n---\n\n# Excalidraw Data\n## Text Elements\ntarget ^tZMHYgSv\n\n(8,1) ^ipekGSpj\n\ntwo ^ref2 one ^notref\n\n%%\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}\n```\n";
    let parsed = parse_obsidian_excalidraw(content);
    // ^ stripping applies only to the trailing block ref.
    assert_eq!(
        parsed.text_elements,
        vec!["target", "(8,1)", "two ^ref2 one"]
    );
}

#[test]
fn test_create_drawing_file_shape() {
    let json = r##"{"type":"excalidraw","version":2,"elements":[{"type":"text","id":"aBc123","text":"Hello\nWorld","isDeleted":false}],"appState":{},"files":{}}"##;
    let out = create_drawing_file(json);

    assert!(out.starts_with("---\nexcalidraw-plugin: parsed\n"));
    assert!(out.contains("tags: [excalidraw]\n"));
    assert!(out.contains("basalt:\n  format: obsidian-shell\n"));
    assert!(out.contains("==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS"));
    assert!(out.contains("# Excalidraw Data\n## Text Elements\n"));
    assert!(out.contains("Hello\nWorld ^aBc123"));
    assert!(out.contains("%%\n## Drawing\n```json\n"));
    assert!(out.ends_with("\n```\n%%\n"));
    assert!(!out.contains("compressed-json"));
    assert!(!out.contains("# Drawing Text & Elements"));
}

#[test]
fn test_plain_note_with_drawing_heading_is_not_drawing() {
    // A markdown note documenting JSON under a `## Drawing` heading must
    // not be classified as an Obsidian drawing file.
    let content = "## Drawing\n```json\n{\"x\":1}\n```\n";
    assert!(!is_obsidian_excalidraw_format(content));
}

#[test]
fn test_bullet_text_elements_still_parse() {
    // Earlier plugin exports / manual edits wrote `- bullet` lines; those
    // must keep parsing.
    let content = "---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n## Text Elements\n- routes ^Jzdcv7eT\n- First item ^abc\n\n%%\n## Drawing\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}\n```\n";
    let parsed = parse_obsidian_excalidraw(content);
    assert_eq!(parsed.text_elements, vec!["routes", "First item"]);
}

#[test]
fn test_serialize_obsidian_preserves_opening_comment() {
    let original = "---\nexcalidraw-plugin: parsed\n---\n# Excalidraw Data\n## Text Elements\n\n## Drawing\n%%\n```json\n{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}\n```\n%%\n";
    let new_scene =
        "{\"type\":\"excalidraw\",\"version\":2,\"elements\":[],\"appState\":{},\"files\":{}}";
    let out = serialize_obsidian_markdown(new_scene, original);
    assert!(out.contains("## Drawing\n%%\n```json\n"));
    assert!(out.ends_with("%%\n") || out.ends_with("%%\n\n"));
}
