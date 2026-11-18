use std::rc::Rc;

use markup5ever_rcdom::{Node, NodeData};

/// A remote asset the pasted Markdown references. Planning only: the caller
/// decides whether and how to fetch it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AssetRequest {
    /// Absolute or source-relative `src` URL.
    pub url: String,
    /// `alt` text, when the source provided any.
    pub alt: Option<String>,
}

/// Collect image targets from converted Markdown. The plain lane has no tree,
/// so a converted `![alt](url)` is the only evidence an image exists. Deduped
/// by URL; `![[wikilinks]]` are not images.
pub(crate) fn collect_from_markdown(markdown: &str) -> Vec<AssetRequest> {
    let mut out: Vec<AssetRequest> = Vec::new();
    let mut cursor = 0;
    while let Some(start) = markdown[cursor..].find("![").map(|at| cursor + at) {
        let alt_start = start + 2;
        let Some(alt_end) = markdown[alt_start..].find(']').map(|at| alt_start + at) else {
            break;
        };
        if markdown[alt_end + 1..].starts_with('(') {
            let url_start = alt_end + 2;
            let url_end = markdown[url_start..]
                .find([')', ' ', '\n'])
                .map_or(markdown.len(), |at| url_start + at);
            let url = markdown[url_start..url_end].trim();
            if !url.is_empty() && !out.iter().any(|asset| asset.url == url) {
                out.push(AssetRequest {
                    url: url.to_string(),
                    alt: Some(markdown[alt_start..alt_end].to_string())
                        .filter(|alt| !alt.is_empty()),
                });
            }
            cursor = url_end;
        } else {
            cursor = alt_end + 1;
        }
    }
    out
}

/// Collect every `img` with a usable `src` from the parsed paste, in document
/// order. No fetching, no URL resolution.
pub(crate) fn collect(tree: &Rc<Node>) -> Vec<AssetRequest> {
    let mut assets = Vec::new();
    visit(tree, &mut assets);
    assets
}

/// First candidate of a `srcset` value (`url 1x, url2 2x`).
fn first_srcset(srcset: &str) -> Option<String> {
    srcset
        .split(',')
        .next()
        .map(|candidate| candidate.trim())
        .and_then(|candidate| candidate.split_whitespace().next())
        .filter(|url| !url.is_empty())
        .map(str::to_string)
}

fn visit(node: &Rc<Node>, assets: &mut Vec<AssetRequest>) {
    if let NodeData::Element { name, attrs, .. } = &node.data {
        if name.local.as_ref() == "img" {
            let attrs = attrs.borrow();
            let attr = |name: &str| {
                attrs
                    .iter()
                    .find(|attr| attr.name.local.as_ref() == name)
                    .map(|attr| attr.value.to_string())
                    .filter(|value| !value.is_empty())
            };
            // Vendor cards lazy-load: the real URL may be in `data-src` or the
            // first `srcset` candidate, not `src`.
            let url = attr("src")
                .or_else(|| attr("data-src"))
                .or_else(|| attr("srcset").and_then(|set| first_srcset(&set)));
            if let Some(url) = url {
                assets.push(AssetRequest {
                    url,
                    alt: attr("alt"),
                });
            }
        }
    }

    for child in node.children.borrow().iter() {
        visit(child, assets);
    }
}
