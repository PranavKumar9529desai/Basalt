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
    /// Vendor widget payload; landed as an attached asset.
    WidgetAsset,
}

/// Largest static markup block that stays inline. Above this a paste becomes a
/// file: a 20 KiB HTML block inside a note is unreadable in source, opaque to
/// search, and painful to sync. One constant, one place to change it.
pub const INLINE_HTML_MAX_BYTES: usize = 16 * 1024;

/// Tags the converter already expresses as Markdown, so a payload using only
/// these takes the Markdown lane. Deliberately narrow: anything missing falls
/// through to the inline check, which is the safe direction.
const MARKDOWN_TAGS: &[&str] = &[
    "a", "b", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr",
    "i", "img", "kbd", "li", "mark", "ol", "p", "pre", "s", "strong", "table", "tbody", "td",
    "tfoot", "th", "thead", "tr", "u", "ul",
];

/// Tags a sanitized inline HTML block may contain, mirroring the DOMPurify
/// allow-list in `packages/editor/src/preview/html-sanitize.ts`.
///
/// This is a **routing heuristic, never a security boundary**: DOMPurify at the
/// render sink is the only sanitizer (ADR-019). A tag missing here takes the
/// widget lane (conservative); a tag present here is still stripped at render
/// time if the renderer disagrees.
const STATIC_TAGS: &[&str] = &[
    "abbr", "audio", "caption", "circle", "clippath", "defs", "del", "desc", "details", "div",
    "ellipse", "figcaption", "figure", "g", "ins", "line", "lineargradient", "mark", "marker",
    "p", "path", "polygon", "polyline", "radialgradient", "rect", "s", "source", "span", "stop",
    "sub", "summary", "sup", "svg", "table", "tbody", "td", "text", "tfoot", "th", "thead",
    "title", "track", "tr", "tspan", "u", "use", "video",
];

/// Tags that make a payload scripted or interactive rather than static markup.
const EXECUTABLE_TAGS: &[&str] = &[
    "base", "button", "canvas", "embed", "form", "iframe", "input", "link", "meta", "object",
    "script", "select", "style", "textarea",
];

/// Decide the insertion lane for a paste.
///
/// Precedence, first match wins:
///
/// 1. executable markup (`<script>`, `<style>`, `<canvas>`, forms, frames) →
///    [`Lane::WidgetAsset`]
/// 2. a document wrapper (`<html>`, `<head>`, `<body>`) → [`Lane::WidgetAsset`]
/// 3. a single `<svg>` root → [`Lane::SvgAsset`]
/// 4. no tags at all, or only Markdown-expressible tags → [`Lane::Markdown`]
/// 5. static markup Markdown cannot express, within [`INLINE_HTML_MAX_BYTES`] →
///    [`Lane::InlineHtml`]
/// 6. anything else (static but too large) → [`Lane::WidgetAsset`]
///
/// One pass, no DOM: the converter already parsed a tree for the Markdown, and
/// classification only needs tag names.
pub fn lane(html: Option<&str>, _plain: &str) -> Lane {
    let Some(html) = html.map(str::trim).filter(|html| !html.is_empty()) else {
        return Lane::Markdown;
    };

    let scan = TagScan::new(html);

    if scan.executable || scan.is_document {
        return Lane::WidgetAsset;
    }
    if scan.svg_root {
        return Lane::SvgAsset;
    }
    if !scan.any_tag || scan.markdown_only {
        return Lane::Markdown;
    }
    if html.len() <= INLINE_HTML_MAX_BYTES && scan.static_only {
        return Lane::InlineHtml;
    }
    Lane::WidgetAsset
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

/// Tag inventory of an already-parsed tree.
///
/// Classification runs *after* the tree-level rules (citations, math), because
/// those rules can make a payload Markdown-expressible: `<sup>[1]</sup>` is
/// inline HTML, but the `[1]` it becomes is not.
fn is_task_checkbox(node: &markup5ever_rcdom::Node) -> bool {
    use markup5ever_rcdom::NodeData;

    let NodeData::Element { name, attrs, .. } = &node.data else {
        return false;
    };
    if !name.local.as_ref().eq_ignore_ascii_case("input") {
        return false;
    }
    let kind = attrs
        .borrow()
        .iter()
        .find(|attr| attr.name.local.as_ref() == "type")
        .map(|attr| attr.value.to_ascii_lowercase());
    if kind.as_deref() != Some("checkbox") {
        return false;
    }
    // Nearest element ancestor must be the list item's content chain; a
    // checkbox elsewhere is an interactive control.
    let mut current = node.parent.take();
    loop {
        let Some(weak) = current else {
            node.parent.set(None);
            return false;
        };
        let Some(parent) = weak.upgrade() else {
            node.parent.set(Some(weak));
            return false;
        };
        if let NodeData::Element { name, .. } = &parent.data {
            let tag = name.local.as_ref();
            if tag.eq_ignore_ascii_case("li") {
                node.parent.set(Some(std::rc::Rc::downgrade(&parent)));
                return true;
            }
            if matches!(tag, "body" | "html") {
                node.parent.set(Some(std::rc::Rc::downgrade(&parent)));
                return false;
            }
        }
        current = parent.parent.take();
        parent.parent.set(current.clone());
    }
}

pub fn lane_for_tree(root: &markup5ever_rcdom::Node, source: &str) -> Lane {
    use markup5ever_rcdom::NodeData;

    // html5ever wraps every fragment in `<html><head><body>`, so those three
    // tags prove nothing about the paste. They only count when the author wrote
    // them.
    let authored_wrapper = ["<html", "<head", "<body"]
        .iter()
        .any(|needle| source.to_ascii_lowercase().contains(needle));

    fn visit(
        node: &markup5ever_rcdom::Node,
        scan: &mut TagScan,
        first: &mut Option<String>,
        authored_wrapper: bool,
    ) {
        if let NodeData::Element { name, .. } = &node.data {
            let local = name.local.as_ref();
            let synthetic = matches!(local, "html" | "head" | "body");
            // A task checkbox is Markdown (`- [x]`, handled by `list_repair`),
            // not an interactive widget. Counting it as executable made every
            // pasted checklist a whole-document widget.
            if !is_task_checkbox(node) && (authored_wrapper || !synthetic) {
                if first.is_none() {
                    *first = Some(local.to_string());
                }
                scan.note_tag(local.as_bytes());
            }
        }
        for child in node.children.borrow().iter() {
            visit(child, scan, first, authored_wrapper);
        }
    }

    let mut scan = TagScan {
        any_tag: false,
        markdown_only: true,
        static_only: true,
        executable: false,
        is_document: false,
        svg_root: false,
    };
    let mut first = None;
    visit(root, &mut scan, &mut first, authored_wrapper);

    if scan.executable || scan.is_document {
        return Lane::WidgetAsset;
    }
    if matches!(first.as_deref(), Some(name) if name.eq_ignore_ascii_case("svg")) {
        return Lane::SvgAsset;
    }
    if !scan.any_tag || scan.markdown_only {
        return Lane::Markdown;
    }
    // Same cap as the string scanner: past this size a static payload becomes a
    // file instead of a giant HTML block in the note source.
    if scan.static_only && scan.any_tag && source.len() <= INLINE_HTML_MAX_BYTES {
        return Lane::InlineHtml;
    }
    Lane::WidgetAsset
}

/// Single-pass tag inventory. Compares tag names against the source bytes, so it
/// allocates nothing per tag.
struct TagScan {
    any_tag: bool,
    /// Every tag seen is Markdown-expressible.
    markdown_only: bool,
    /// Every tag seen is on the sanitized-static list.
    static_only: bool,
    /// A scripted/interactive tag appeared.
    executable: bool,
    /// `<html>`, `<head>` or `<body>` wrapper.
    is_document: bool,
    /// The first tag is `<svg>`.
    svg_root: bool,
}

impl TagScan {
    /// Record one element name. Shared by the string scan and the tree scan so
    /// the two can never disagree.
    fn note_tag(&mut self, name: &[u8]) {
        self.any_tag = true;

        let is = |tag: &str| name.eq_ignore_ascii_case(tag.as_bytes());
        if is("html") || is("head") || is("body") {
            self.is_document = true;
        }
        if EXECUTABLE_TAGS.iter().any(|tag| is(tag)) {
            self.executable = true;
        }
        let in_markdown = MARKDOWN_TAGS.iter().any(|tag| is(tag));
        let in_static = STATIC_TAGS.iter().any(|tag| is(tag));
        if !in_markdown {
            self.markdown_only = false;
        }
        // Inline-safe means "expressible by Markdown OR by a sanitized static
        // tag": a payload mixing `<a>` with `<sup>` is inline markup, not a
        // widget. Testing the lists separately made that mixture a widget.
        if !in_markdown && !in_static {
            self.static_only = false;
        }
    }

    fn new(html: &str) -> Self {
        let bytes = html.as_bytes();
        let mut scan = Self {
            any_tag: false,
            markdown_only: true,
            static_only: true,
            executable: false,
            is_document: false,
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
            if first_tag.is_none() {
                first_tag = Some(name);
            }
            scan.note_tag(name);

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
    fn static_markup_markdown_cannot_express_is_inline() {
        assert_eq!(
            classify("<details><summary>S</summary>hidden</details>"),
            Lane::InlineHtml
        );
    }

    #[test]
    fn the_size_boundary_is_the_constant() {
        let under = format!(
            "<details>{}</details>",
            "x".repeat(INLINE_HTML_MAX_BYTES - 32)
        );
        assert!(under.len() <= INLINE_HTML_MAX_BYTES);
        assert_eq!(classify(&under), Lane::InlineHtml);

        let over = format!(
            "<details>{}</details>",
            "x".repeat(INLINE_HTML_MAX_BYTES + 32)
        );
        assert!(over.len() > INLINE_HTML_MAX_BYTES);
        assert_eq!(classify(&over), Lane::WidgetAsset);
    }

    #[test]
    fn executable_payloads_are_widgets() {
        assert_eq!(
            classify("<div><script>alert(1)</script></div>"),
            Lane::WidgetAsset
        );
        assert_eq!(classify("<canvas id=\"c\"></canvas>"), Lane::WidgetAsset);
        assert_eq!(
            classify("<style>body{margin:0}</style><div>x</div>"),
            Lane::WidgetAsset
        );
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
    fn a_document_wrapper_is_a_widget_even_when_static() {
        assert_eq!(
            classify("<html><body><p>hi</p></body></html>"),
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
