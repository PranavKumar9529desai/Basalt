use basalt_types::{CompactString, StringList};
use serde_yaml_ng::Value;

use crate::scan_wikilinks;

/// Collect wikilinks, `tags:`, and `aliases:` from a parsed frontmatter
/// value into the given vectors. Makes frontmatter properties first-class
/// for graph/backlinks/search (ADR-015 rule 1).
pub(crate) fn collect_frontmatter_refs(
    v: &Value,
    links: &mut StringList,
    tags: &mut StringList,
    aliases: &mut StringList,
) {
    match v {
        Value::String(s) => collect_wikilinks(s, links),
        Value::Sequence(seq) => {
            for item in seq {
                collect_frontmatter_refs(item, links, tags, aliases);
            }
        }
        Value::Mapping(map) => {
            for (k, val) in map {
                if let Value::String(ks) = k {
                    match ks.as_str() {
                        "tags" => extract_tag_like(val, tags),
                        "aliases" => extract_tag_like(val, aliases),
                        _ => {}
                    }
                }
                collect_frontmatter_refs(val, links, tags, aliases);
            }
        }
        _ => {}
    }
}

/// Append every `[[...]]` target found in `s` to `out`, reusing the canonical
/// `scan_wikilinks` scanner (one wikilink grammar for the whole crate).
fn collect_wikilinks(s: &str, out: &mut StringList) {
    for spec in scan_wikilinks(s) {
        out.push(CompactString::from(&s[spec.target_from..spec.target_to]));
    }
}

fn extract_tag_like(v: &Value, out: &mut StringList) {
    match v {
        Value::String(s) => out.push(CompactString::from(s.as_str())),
        Value::Sequence(seq) => {
            for item in seq {
                if let Value::String(s) = item {
                    out.push(CompactString::from(s.as_str()));
                }
            }
        }
        _ => {}
    }
}
