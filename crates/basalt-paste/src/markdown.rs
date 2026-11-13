use htmd::options::{
    BulletListMarker as HtmdBulletListMarker, CodeBlockStyle as HtmdCodeBlockStyle,
    HeadingStyle as HtmdHeadingStyle, Options,
};
use htmd::{HtmlToMarkdown, HtmlToMarkdownBuilder};

use crate::{BulletListMarker, CodeBlockStyle, HeadingStyle, PasteOptions};

/// Build a converter that reproduces the renderer's Turndown options.
pub(crate) fn converter(options: PasteOptions) -> HtmlToMarkdown {
    // `Emphasis::Asterisk` is htmd's only emphasis delimiter, so it needs no
    // mapping here.
    let options = Options {
        heading_style: match options.heading_style {
            HeadingStyle::Atx => HtmdHeadingStyle::Atx,
        },
        code_block_style: match options.code_block_style {
            CodeBlockStyle::Fenced => HtmdCodeBlockStyle::Fenced,
        },
        bullet_list_marker: match options.bullet_list_marker {
            BulletListMarker::Dash => HtmdBulletListMarker::Dash,
        },
        ..Options::default()
    };
    HtmlToMarkdownBuilder::new().options(options).build()
}
