//! Frontmatter mutation: formatting and the logical overlay.

mod format;
mod overlay;

pub(crate) use format::detect_newline;
pub(crate) use overlay::FrontmatterOverlay;
