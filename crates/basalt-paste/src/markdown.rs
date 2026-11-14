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
    // Custom handlers are consulted before htmd's built-in ones. Both fall back
    // to the built-in handler for the cases they do not own; see `rules` for the
    // pipeline order.
    HtmlToMarkdownBuilder::new()
        .options(options)
        .add_handler(vec!["code"], crate::rules::code_language::handler)
        .add_handler(vec!["input"], crate::rules::list_repair::checkbox_handler)
        .add_handler(vec!["table"], crate::rules::table::handler)
        .add_handler(
            vec![
                "script", "style", "title", "meta", "link", "template", "noscript", "base",
            ],
            crate::rules::chrome::handler,
        )
        .add_handler(
            vec!["del", "s", "strike", "mark", "kbd", "img"],
            crate::rules::inline_html::handler,
        )
        .build()
}
