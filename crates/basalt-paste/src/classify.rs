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

/// Decide the insertion lane for a paste.
///
/// Stub: parity with the current renderer always inserts Markdown. SVG and
/// vendor-widget detection arrive with their own tickets.
pub fn lane(_html: Option<&str>, _plain: &str) -> Lane {
    Lane::Markdown
}
