use super::extract_metadata;

#[test]
fn test_extract_metadata() {
    let input = "---\ntitle: Test\n---\n# My Heading\nHere is a #tag and a [[Link|Alias]] formatting. ^block-1";
    let meta = extract_metadata(input);

    assert!(meta.frontmatter.is_some());
    assert_eq!(meta.tags, vec!["tag"]);
    assert_eq!(meta.links, vec!["Link"]);
    assert!(meta.embeds.is_empty());
}

#[test]
fn test_extract_embeds_and_links() {
    let input = "Here is a [[Link|Alias]] and an ![[image.png]] embed.\nAlso ![[docs/diagram.pdf|Diagram]] and ![[audio.mp3]].";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Link"]);
    assert_eq!(
        meta.embeds,
        vec!["image.png", "docs/diagram.pdf", "audio.mp3"]
    );
}

#[test]
fn test_extract_metadata_emoji_zwj_and_surrogates() {
    let input = "Intro 🚀 rocket and family 👨‍👩‍👧‍👦 end.\n# Heading 1\nSee [[Target]] and #tag.";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Target"]);
    assert_eq!(meta.tags, vec!["tag"]);
}

#[test]
fn test_extract_metadata_cjk() {
    let input = "# ノートのタイトル\n本文テキスト。[[リンク先|表示名]]を参照。 #重要タグ";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["リンク先"]);
    assert_eq!(meta.tags, vec!["重要タグ"]);
}

#[test]
fn test_deduplication_in_place() {
    let input = "---\ntags: [apple, banana]\n---\n# Notes\nHere is #banana and #cherry, with [[Note1]] and [[Note2]].\nAgain [[Note1]]!";
    let meta = extract_metadata(input);

    // Sorted and unique:
    assert_eq!(meta.tags, vec!["apple", "banana", "cherry"]);
    assert_eq!(meta.links, vec!["Note1", "Note2"]);
}

#[test]
fn markdown_note_links_are_metadata_links() {
    let input = "😀 [Target](Target.md#heading) and [web](https://example.com/Target.md)";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Target.md"]);
}
