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

/// Collect every `img` with a usable `src` from the parsed paste, in document
/// order. No fetching, no URL resolution.
pub(crate) fn collect(tree: &Rc<Node>) -> Vec<AssetRequest> {
    let mut assets = Vec::new();
    visit(tree, &mut assets);
    assets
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
            if let Some(url) = attr("src") {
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
