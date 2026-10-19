use super::{extract_metadata, extract_metadata_with_pool, parse_frontmatter_yaml};
use basalt_types::{decode_frontmatter_pairs, FrontmatterPool};

#[test]
fn test_extract_metadata() {
    let input = "---\ntitle: Test\n---\n# My Heading\nHere is a #tag and a [[Link|Alias]] formatting. ^block-1";
    let mut pool = FrontmatterPool::new();
    let meta = extract_metadata_with_pool(input, &mut pool);

    assert!(meta.frontmatter.is_some());
    assert_eq!(
        decode_frontmatter_pairs(meta.frontmatter.as_ref().unwrap().as_slice(), &pool).unwrap()[0]
            .0,
        "title"
    );
    assert_eq!(meta.tags, vec!["tag"]);
    assert_eq!(meta.links, vec!["Link"]);
    assert!(meta.embeds.is_empty());
    assert!(parse_frontmatter_yaml(input).is_some());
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
fn fenced_code_blocks_are_not_metadata() {
    let input = "Real #tag and [[Real]].\n```md\n- [ ] from docs #fake\n[[Fake]] ![[fake.png]]\n```\n~~~\n#alsonotatag [[AlsoFake]]\n~~~\nDone.";
    let meta = extract_metadata(input);

    assert_eq!(meta.tags, vec!["tag"]);
    assert_eq!(meta.links, vec!["Real"]);
    assert!(meta.embeds.is_empty());
    assert!(meta.tasks.is_empty());
}

#[test]
fn links_and_tags_inside_headings_are_metadata() {
    let input = "# See [[Note]] and #topic\n## Sub [[Other]] #topic";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Note", "Other"]);
    assert_eq!(meta.tags, vec!["topic"]);
    // The heading marker itself is still not a tag.
    assert!(!meta
        .tags
        .contains(&basalt_types::CompactString::from("See")));
}

#[test]
fn nested_tag_keeps_its_slash_in_prose_and_tasks() {
    let input = "prose #project/alpha end\n- [ ] Work #project/alpha";
    let meta = extract_metadata(input);

    assert_eq!(meta.tags, vec!["project/alpha"]);
}

#[test]
fn escaped_embed_is_a_plain_link() {
    let input = r"\![[image.png]] but ![[real.png]] and \\![[other.png]]";
    let meta = extract_metadata(input);

    assert_eq!(meta.embeds, vec!["real.png", "other.png"]);
    assert_eq!(meta.links, vec!["image.png"]);
}

#[test]
fn markdown_note_links_are_metadata_links() {
    let input = "😀 [Target](Target.md#heading) and [web](https://example.com/Target.md)";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Target.md"]);
}
