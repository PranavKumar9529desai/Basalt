/// How a paste should be inserted into a note.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Lane {
    /// Markdown produced by the converter.
    #[default]
    Markdown,
    /// Markup the converter cannot express; insert as inline HTML.
    InlineHtml,
    /// SVG payload; landed as an attached asset.
    SvgAsset,
    /// A payload that executes itself; landed as an attached asset.
    WidgetAsset,
}

/// Tags whose loss changes what the note shows, and which a sanitized inline
/// block can carry (the allow-list is `packages/editor/src/preview/html-sanitize.ts`).
///
/// Markdown has no spelling for them and dropping the tag is not harmless: a
/// `<details>` loses its disclosure, `<video>` loses the media, `<sup>` loses
/// the notation, `<svg>` loses a rendered diagram. So a payload carrying one
/// stays raw HTML in the note.
///
/// `div`, `span`, `p`, `table`, `s`, `del`, `mark`, `u` are deliberately
/// absent: they are either Markdown-expressible or pure wrappers whose removal
/// changes nothing. Treating a wrapper as "markup the note cannot express" is
/// what made every pasted response an HTML block.
const INLINE_TAGS: &[&str] = &[
    "abbr",
    "audio",
    "circle",
    "clippath",
    "defs",
    "desc",
    "details",
    "ellipse",
    "figcaption",
    "figure",
    "g",
    "ins",
    "line",
    "lineargradient",
    "marker",
    "path",
    "polygon",
    "polyline",
    "radialgradient",
    "rect",
    "source",
    "stop",
    "sub",
    "summary",
    "sup",
    "svg",
    "text",
    "track",
    "tspan",
    "use",
    "video",
];

/// Tags that only a running document can use: the payload executes itself
/// (`script`) or carries its own layout stylesheet (`style`). This is the whole
/// widget definition.
///
/// `button`/`input`/`form`/`iframe`/`video` are deliberately absent. Inside the
/// widget sandbox (`frame-src 'none'`, `form-action 'none'`, `media-src 'none'`,
/// ADR-106) every one of them is inert, and none of them can be styled by a
/// vendor stylesheet that never arrived — routing them to a file is what
/// produced blank, unthemeable cards.
///
/// `canvas` is absent for the same reason in a sharper form: it is a bitmap
/// target, not a program. A copied canvas whose drawing script did not come
/// with it renders as an empty box, which is the failure this lane exists to
/// avoid; when the script does arrive, the script is what selects the lane.
const EXECUTABLE_TAGS: &[&str] = &["script", "style"];

/// Decide the insertion lane for a paste.
///
/// Precedence, first match wins:
///
/// 1. executable markup (`<script>`, `<style>`) → [`Lane::WidgetAsset`]
/// 2. a single `<svg>` root → [`Lane::SvgAsset`]
/// 3. a static tag Markdown cannot express ([`INLINE_TAGS`]) →
///    [`Lane::InlineHtml`]
/// 4. everything else → [`Lane::Markdown`]
///
/// Unknown elements are transparent: a vendor wrapper (`<response-element>`,
/// `<single-image>`, any custom element) has no Markdown spelling and no
/// behavior either, and the converter drops the tag while keeping its text. A
/// document wrapper (`<html>`, `<head>`, `<body>`) carries no meaning of its
/// own — html5ever injects all three around every fragment — so neither can
/// select a lane.
///
/// One pass, no DOM: the converter already parsed a tree for the Markdown, and
/// classification only needs tag names.
pub fn lane(html: Option<&str>, _plain: &str) -> Lane {
    let Some(html) = html.map(str::trim).filter(|html| !html.is_empty()) else {
        return Lane::Markdown;
    };

    let scan = TagScan::new(html);

    if scan.executable {
        return Lane::WidgetAsset;
    }
    if scan.svg_root {
        return Lane::SvgAsset;
    }
    if scan.inline_only {
        return Lane::InlineHtml;
    }
    Lane::Markdown
}

/// Index just past the `>` that closes the tag starting at `start`, ignoring
/// `>` inside quoted attribute values. Returns `bytes.len()` when unterminated.
fn tag_end(bytes: &[u8], start: usize) -> usize {
    let mut i = start + 1;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let byte = bytes[i];
        match quote {
            Some(open) if byte == open => quote = None,
            Some(_) => {}
            None => match byte {
                b'"' | b'\'' => quote = Some(byte),
                b'>' => return i + 1,
                _ => {}
            },
        }
        i += 1;
    }
    bytes.len()
}

/// The three tags the parser injects around any fragment. They are the same
/// for `<p>hi</p>` and for a saved page, so they say nothing about the payload.
fn is_structural(name: &[u8]) -> bool {
    ["html", "head", "body"]
        .iter()
        .any(|tag| name.eq_ignore_ascii_case(tag.as_bytes()))
}

/// Tag inventory of an already-parsed tree.
///
/// Classification runs *after* the tree-level rules (citations, math), because
/// those rules can make a payload Markdown-expressible: `<sup>[1]</sup>` is
/// inline HTML, but the `[1]` it becomes is not.
pub fn lane_for_tree(root: &markup5ever_rcdom::Node) -> Lane {
    use markup5ever_rcdom::NodeData;

    fn visit(node: &markup5ever_rcdom::Node, scan: &mut TagScan, first: &mut Option<String>) {
        if let NodeData::Element { name, .. } = &node.data {
            let local = name.local.as_ref();
            if !is_structural(local.as_bytes()) {
                if first.is_none() {
                    *first = Some(local.to_string());
                }
                scan.note_tag(local.as_bytes());
            }
        }
        for child in node.children.borrow().iter() {
            visit(child, scan, first);
        }
    }

    let mut scan = TagScan {
        executable: false,
        inline_only: false,
        svg_root: false,
    };
    let mut first = None;
    visit(root, &mut scan, &mut first);

    if scan.executable {
        return Lane::WidgetAsset;
    }
    if matches!(first.as_deref(), Some(name) if name.eq_ignore_ascii_case("svg")) {
        return Lane::SvgAsset;
    }
    if scan.inline_only {
        return Lane::InlineHtml;
    }
    Lane::Markdown
}

/// Single-pass tag inventory. Compares tag names against the source bytes, so it
/// allocates nothing per tag. The tree scan uses the same [`TagScan::note_tag`],
/// so the parse-failure fallback and the real path cannot disagree about a tag.
struct TagScan {
    /// A scripted/painted/styled tag appeared.
    executable: bool,
    /// A [`INLINE_TAGS`] tag appeared.
    inline_only: bool,
    /// The first non-structural tag is `<svg>`.
    svg_root: bool,
}

impl TagScan {
    /// Record one element name (structural wrappers excluded by the caller).
    fn note_tag(&mut self, name: &[u8]) {
        let is = |tag: &str| name.eq_ignore_ascii_case(tag.as_bytes());
        if EXECUTABLE_TAGS.iter().any(|tag| is(tag)) {
            self.executable = true;
        }
        if INLINE_TAGS.iter().any(|tag| is(tag)) {
            self.inline_only = true;
        }
    }

    fn new(html: &str) -> Self {
        let bytes = html.as_bytes();
        let mut scan = Self {
            executable: false,
            inline_only: false,
            svg_root: false,
        };
        let mut first_tag: Option<&[u8]> = None;
        let mut i = 0;

        while i < bytes.len() {
            if bytes[i] != b'<' {
                i += 1;
                continue;
            }
            // Comments and doctypes carry no tag name.
            if html[i..].starts_with("<!--") {
                i = html[i..].find("-->").map_or(bytes.len(), |end| i + end + 3);
                continue;
            }
            if matches!(bytes.get(i + 1), Some(b'!') | Some(b'?')) {
                i = html[i..].find('>').map_or(bytes.len(), |end| i + end + 1);
                continue;
            }

            let closing = bytes.get(i + 1) == Some(&b'/');
            let name_start = i + if closing { 2 } else { 1 };
            let mut name_end = name_start;
            while name_end < bytes.len()
                && (bytes[name_end].is_ascii_alphanumeric() || bytes[name_end] == b'-')
            {
                name_end += 1;
            }
            if name_end == name_start {
                i += 1;
                continue;
            }

            let name = &bytes[name_start..name_end];
            if !is_structural(name) {
                if first_tag.is_none() {
                    first_tag = Some(name);
                }
                scan.note_tag(name);
            }

            // Skip past this tag, quote-aware, so an attribute value cannot be
            // mistaken for a nested element (`title="<script>"` is not a script).
            i = tag_end(bytes, i);
        }

        scan.svg_root = matches!(first_tag, Some(name) if name.eq_ignore_ascii_case(b"svg"));
        scan
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn classify(html: &str) -> Lane {
        lane(Some(html), "")
    }

    #[test]
    fn plain_text_is_markdown() {
        assert_eq!(classify("just words"), Lane::Markdown);
        assert_eq!(lane(None, "just words"), Lane::Markdown);
    }

    #[test]
    fn markdown_expressible_markup_stays_markdown() {
        assert_eq!(classify("<p>hi <strong>there</strong></p>"), Lane::Markdown);
        assert_eq!(classify("<img src=\"x.png\" alt=\"x\">"), Lane::Markdown);
        assert_eq!(
            classify("<table><tr><td colspan=\"2\">wide</td></tr></table>"),
            Lane::Markdown
        );
    }

    #[test]
    fn vendor_wrappers_are_transparent() {
        // Measured Gemini shape: the cards are custom-element shells around
        // ordinary text and images, with no script or stylesheet to sandbox.
        assert_eq!(
            classify(
                "<response-element><div class=\"attachment-container\">\
                 <single-image></single-image></div></response-element><p>text</p>"
            ),
            Lane::Markdown
        );
    }

    #[test]
    fn a_static_document_is_text_not_a_widget() {
        assert_eq!(
            classify("<html><head><title>t</title></head><body><p>hi</p></body></html>"),
            Lane::Markdown
        );
    }

    #[test]
    fn a_form_is_not_a_widget() {
        assert_eq!(
            classify("<form><label>Name</label><input type=\"text\"></form>"),
            Lane::Markdown
        );
    }

    #[test]
    fn static_markup_markdown_cannot_express_is_inline() {
        assert_eq!(
            classify("<details><summary>S</summary>hidden</details>"),
            Lane::InlineHtml
        );
        assert_eq!(
            classify("<figure><video src=\"a.mp4\"></video></figure>"),
            Lane::InlineHtml
        );
    }

    #[test]
    fn executable_payloads_are_widgets() {
        assert_eq!(
            classify("<div><script>alert(1)</script></div>"),
            Lane::WidgetAsset
        );
        assert_eq!(
            classify("<style>body{margin:0}</style><div>x</div>"),
            Lane::WidgetAsset
        );
    }

    #[test]
    fn a_bare_canvas_is_not_a_widget() {
        // A canvas is a bitmap target, not a program: with no script to draw
        // it, a widget file would be an empty box.
        assert_eq!(classify("<canvas id=\"c\"></canvas>"), Lane::Markdown);
    }

    #[test]
    fn a_fragment_with_one_script_tag_is_a_widget() {
        assert_eq!(
            classify("<p>a</p><script>void 0</script><p>b</p>"),
            Lane::WidgetAsset
        );
    }

    #[test]
    fn svg_root_is_an_svg_asset() {
        assert_eq!(
            classify("<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"1\"/></svg>"),
            Lane::SvgAsset
        );
    }

    #[test]
    fn svg_with_a_script_child_is_a_widget_not_an_asset() {
        assert_eq!(
            classify("<svg><script>alert(1)</script></svg>"),
            Lane::WidgetAsset
        );
    }

    #[test]
    fn an_attribute_value_containing_a_tag_is_not_a_tag() {
        assert_eq!(
            classify("<details title=\"<script>alert(1)</script>\">x</details>"),
            Lane::InlineHtml
        );
    }
}
