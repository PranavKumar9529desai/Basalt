//! Plain-lane image links.
//!
//! Chat apps serialise inline images as a Markdown *link* in `text/plain`
//! (`[alt](https://images.openai.com/…)`), while the HTML flavour has an
//! `<img>`. Without this rule the plain fallback keeps a link, so the media
//! downloader never sees an image. Only the image-CDNs on the media allowlist
//! qualify; a link to anything else stays a link.

/// URL prefixes whose links are images by construction. Mirrors the image
/// hosts in `basalt-media`'s allowlist (`url.rs`); adding a host there still
/// requires adding it here to convert plain links.
const IMAGE_LINK_PREFIXES: &[&str] = &["https://images.openai.com/"];

pub(crate) fn apply(markdown: &str) -> String {
    if !markdown.contains("](") {
        return markdown.to_string();
    }

    let mut out = String::with_capacity(markdown.len() + 8);
    let mut cursor = 0;
    while let Some(rel) = markdown[cursor..].find("](") {
        let close = cursor + rel;
        let Some(open) = markdown[cursor..close].rfind('[') else {
            out.push_str(&markdown[cursor..close + 2]);
            cursor = close + 2;
            continue;
        };
        let open = cursor + open;
        let url_start = close + 2;
        let url_end = markdown[url_start..]
            .find([')', ' ', '\n'])
            .map_or(markdown.len(), |end| url_start + end);
        let url = &markdown[url_start..url_end];
        let already_image = open > 0 && markdown.as_bytes()[open - 1] == b'!';
        let eligible = IMAGE_LINK_PREFIXES
            .iter()
            .any(|prefix| url.starts_with(prefix));

        if !already_image && eligible {
            out.push_str(&markdown[cursor..open]);
            out.push('!');
            out.push_str(&markdown[open..url_end]);
        } else {
            out.push_str(&markdown[cursor..url_end]);
        }
        cursor = url_end;
    }
    out.push_str(&markdown[cursor..]);
    out
}

#[cfg(test)]
mod tests {
    use super::apply;

    #[test]
    fn an_allowlisted_image_link_becomes_an_image() {
        let line = "Before [Abstract](https://images.openai.com/x.png?purpose=inline) after";
        assert_eq!(
            apply(line),
            "Before ![Abstract](https://images.openai.com/x.png?purpose=inline) after"
        );
    }

    #[test]
    fn other_links_stay_links() {
        let line = "[Example](https://example.com/page) and ![img](https://example.com/x.png)";
        assert_eq!(apply(line), line);
    }

    #[test]
    fn a_wikilink_is_untouched() {
        let line = "[[Note]] and ![[embed]]";
        assert_eq!(apply(line), line);
    }
}
