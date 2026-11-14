//! Pure paste ingest: HTML → Markdown plus the lane, asset, and warning plan.
//!
//! Nothing in this crate touches the filesystem, the clock, the environment, or
//! async runtimes. Callers hand in a [`PasteInput`] and get a [`Pasting`] back.
//!
//! The HTML → Markdown step mirrors the renderer's Turndown configuration
//! (atx headings, fenced code blocks, `-` bullets, `*` emphasis). Rule
//! extensions land in [`rules`]. Provenance (which product a paste came from) is
//! resolved in the renderer, next to the label it produces; see `pasteAsPicker.ts`.

mod asset_plan;
mod carve;
mod classify;
mod markdown;
mod rules;

pub use asset_plan::AssetRequest;
pub use classify::Lane;

/// One paste, as the host observed it.
#[derive(Clone, Debug, Default)]
pub struct PasteInput {
    /// Rich clipboard HTML, when the source offered any.
    pub html: Option<String>,
    /// Clipboard plain text; always present.
    pub plain: String,
    /// URL the paste came from, when known (e.g. a browser copy).
    pub source_url: Option<String>,
    /// Converter configuration.
    pub options: PasteOptions,
}

/// Converter configuration. Defaults are the renderer's Turndown options.
#[derive(Clone, Copy, Debug)]
pub struct PasteOptions {
    pub heading_style: HeadingStyle,
    pub code_block_style: CodeBlockStyle,
    pub bullet_list_marker: BulletListMarker,
    pub emphasis: Emphasis,
}

impl Default for PasteOptions {
    fn default() -> Self {
        Self {
            heading_style: HeadingStyle::Atx,
            code_block_style: CodeBlockStyle::Fenced,
            bullet_list_marker: BulletListMarker::Dash,
            emphasis: Emphasis::Asterisk,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum HeadingStyle {
    /// `## Heading`
    #[default]
    Atx,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CodeBlockStyle {
    /// ``` fences
    #[default]
    Fenced,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BulletListMarker {
    /// `- item`
    #[default]
    Dash,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Emphasis {
    /// `*emph*`
    #[default]
    Asterisk,
}

/// The ingest result: Markdown to insert, how it was classified, the remote
/// assets it references, and anything the caller should surface.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pasting {
    pub markdown: String,
    pub lane: Lane,
    pub assets: Vec<AssetRequest>,
    /// Raw payload for the asset lanes: the SVG document or the widget document
    /// the caller must write to the vault before the embed can point at it.
    pub artifact: Option<Artifact>,
    /// Carved widget islands, in document order. The Markdown carries one
    /// `U+E000<index>U+E000` sentinel per island at the island's position; the
    /// caller writes each document and swaps the sentinel for its embed.
    pub islands: Vec<Artifact>,
    pub warnings: Vec<Warning>,
}

/// The file a lane-3/lane-4 paste becomes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Artifact {
    /// `svg` or `html` — also the file extension.
    pub extension: &'static str,
    /// Verbatim document bytes (text).
    pub content: String,
}

/// A paste the caller should tell the user about (degraded conversion, dropped
/// content). Empty today: the parity path only fails when the HTML parser
/// rejects the input.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Warning {
    pub message: String,
}

/// Convert one paste into Markdown plus its plan.
pub fn normalize(input: &PasteInput) -> Pasting {
    let converter = markdown::converter(input.options);
    let mut assets = Vec::new();
    let mut warnings = Vec::new();
    // The parsed tree decides the lane; the string scan is only the fallback for
    // input that never parsed.
    let mut lane = Lane::Markdown;

    let mut artifact: Option<Artifact> = None;
    let mut islands: Vec<Artifact> = Vec::new();
    let mut html_derived = false;

    let markdown = match input
        .html
        .as_deref()
        .map(str::trim)
        .filter(|html| !html.is_empty())
    {
        Some(html) => match converter.html_to_tree(html) {
            Ok(tree) => {
                html_derived = true;
                rules::citations::rewrite_tree(&tree);
                rules::math::rewrite_tree(&tree);
                // Classify the tree the converter will actually serialize, not
                // the raw HTML: a rule may have made the payload Markdown.
                lane = classify::lane_for_tree(&tree, input.html.as_deref().unwrap_or_default());
                // A payload that would become one widget is first carved into
                // Markdown plus smaller islands. Carving only succeeds when
                // real text survives outside the islands (see `carve`).
                if matches!(lane, Lane::WidgetAsset | Lane::InlineHtml) {
                    let carved = carve::carve(&tree);
                    if !carved.islands.is_empty() || carved.dropped > 0 {
                        islands = carved
                            .islands
                            .into_iter()
                            .map(|island| Artifact {
                                extension: island.extension,
                                content: island.content,
                            })
                            .collect();
                        // Insertion is Markdown; the islands ride as attachments.
                        lane = Lane::Markdown;
                    }
                }
                // Plan images after carving: an image inside a widget island
                // cannot be fetched by the widget (self-contained, no network),
                // so downloading it would only leave an orphan file.
                assets = asset_plan::collect(&tree);
                // The asset lanes land as files, not as inline markup: hand the
                // caller the document to write.
                if islands.is_empty() {
                    artifact = match lane {
                        Lane::SvgAsset => Some(Artifact {
                            extension: "svg",
                            content: html.to_string(),
                        }),
                        Lane::WidgetAsset => Some(Artifact {
                            extension: "html",
                            content: html.to_string(),
                        }),
                        _ => None,
                    };
                }
                converter.tree_to_markdown(&tree)
            }
            Err(error) => {
                lane = classify::lane(input.html.as_deref(), &input.plain);
                warnings.push(Warning {
                    message: format!("html parse failed: {error}"),
                });
                input.plain.clone()
            }
        },
        None => input.plain.clone(),
    };

    let final_markdown = rules::apply(markdown.trim().to_string(), html_derived);
    // The tree is not the only source: an image may arrive as a link (plain
    // flavour) or as `<a href=image-cdn>` around a lazy `<img>` (HTML). Add
    // every image the converted Markdown names, deduped by URL.
    for asset in asset_plan::collect_from_markdown(&final_markdown) {
        if !assets.iter().any(|existing| existing.url == asset.url) {
            assets.push(asset);
        }
    }
    Pasting {
        markdown: final_markdown,
        lane,
        assets,
        artifact,
        islands,
        warnings,
    }
}
