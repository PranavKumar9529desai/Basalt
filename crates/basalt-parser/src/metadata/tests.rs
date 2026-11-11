use super::{extract_metadata, extract_metadata_with_frontmatter};
use basalt_types::{decode_frontmatter_pairs, encode_typed_pairs, FrontmatterPool};

#[test]
fn test_extract_metadata() {
    let input = "---\ntitle: Test\n---\n# My Heading\nHere is a #tag and a [[Link|Alias]] formatting. ^block-1";
    let mut pool = FrontmatterPool::new();
    let (mut meta, pairs) = extract_metadata_with_frontmatter(input);
    // Interning is the caller's job: the scanner returns pairs, never a blob.
    let pairs = pairs.expect("frontmatter present");
    meta.frontmatter = Some(encode_typed_pairs(&pairs, &mut pool));

    assert!(meta.frontmatter.is_some());
    assert_eq!(
        decode_frontmatter_pairs(meta.frontmatter.as_ref().unwrap().as_slice(), &pool).unwrap()[0]
            .0,
        "title"
    );
    assert_eq!(meta.tags, vec!["tag"]);
    assert_eq!(meta.links, vec!["Link"]);
    assert!(meta.embeds.is_empty());
}

#[test]
fn frontmatter_presence_is_distinct_from_having_pairs() {
    // An empty block keeps a blob (present, zero properties) while a note with
    // no frontmatter gets none — the two differ in persisted cache bytes, so
    // this Option must survive the single-parse refactor.
    let (_, empty_block) = extract_metadata_with_frontmatter("---\n---\nbody");
    assert_eq!(empty_block, Some(Vec::new()));
    let (_, absent) = extract_metadata_with_frontmatter("body only");
    assert_eq!(absent, None);
}

#[test]
fn test_extract_embeds_and_links() {
    let input = "Here is a [[Link|Alias]] and an ![[image.png]] embed.\nAlso ![[docs/diagram.pdf|Diagram]] and ![[audio.mp3]].";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Link"]);
    assert_eq!(
        meta.embeds,
        vec!["audio.mp3", "docs/diagram.pdf", "image.png"]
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

    assert_eq!(meta.embeds, vec!["other.png", "real.png"]);
    assert_eq!(meta.links, vec!["image.png"]);
}

#[test]
fn markdown_note_links_are_metadata_links() {
    let input = "😀 [Target](Target.md#heading) and [web](https://example.com/Target.md)";
    let meta = extract_metadata(input);

    assert_eq!(meta.links, vec!["Target.md"]);
}

#[test]
fn malformed_yaml_block_is_not_read_as_body() {
    let meta =
        extract_metadata("---\nbad: [unclosed\ntitle: \"x #todo [[Ghost]]\"\n---\nbody #real");
    assert_eq!(meta.tags, vec!["real"]);
    assert!(meta.links.is_empty());
}

#[test]
fn bom_frontmatter_is_parsed() {
    let meta = extract_metadata("\u{feff}---\ntags: [a]\n---\nbody #b");
    assert_eq!(meta.tags, vec!["a", "b"]);
}

#[test]
fn bom_with_malformed_yaml_skips_the_block() {
    let meta = extract_metadata("\u{feff}---\nbad: [\n---\nbody #real");
    assert_eq!(meta.tags, vec!["real"]);
}

#[test]
fn fence_inside_frontmatter_does_not_swallow_body() {
    let meta = extract_metadata("---\nexample: |\n  ```\n---\nbody #realtag [[RealLink]]");
    assert_eq!(meta.tags, vec!["realtag"]);
    assert_eq!(meta.links, vec!["RealLink"]);
}

#[test]
fn embeds_are_sorted_and_deduped() {
    let meta = extract_metadata("![[z.png]]\n![[img.png]]\n![[z.png]]\n");
    assert_eq!(meta.embeds, vec!["img.png", "z.png"]);
}

#[test]
fn aliases_are_sorted_and_deduped() {
    let meta = extract_metadata("---\naliases: [z, a, z]\n---\n");
    assert_eq!(meta.aliases, vec!["a", "z"]);
}

#[test]
fn frontmatter_tag_loses_its_hash() {
    let meta = extract_metadata("---\ntags: [\"#work\"]\n---\n#work\n");
    assert_eq!(meta.tags, vec!["work"]);
}
