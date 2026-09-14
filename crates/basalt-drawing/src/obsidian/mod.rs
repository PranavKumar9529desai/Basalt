//! Obsidian Excalidraw plugin compatibility (`.excalidraw.md`).
//!
//! The plugin persists hybrid markdown: `# Excalidraw Data` with a `## Text
//! Elements` section (bare lines, each suffixed ` ^id`), `%%` omittable zone,
//! and a fenced `## Drawing` scene block whose body is either raw `json` or
//! LZString `compressed-json` (base64, chunked into 256-char lines).

mod lzstring;
mod parse;
mod serialize;

pub use lzstring::decompress_from_base64;
pub use parse::is_obsidian_excalidraw_format;
pub(crate) use parse::parse_obsidian_excalidraw;
#[cfg(test)]
pub(crate) use parse::strip_block_ref;
#[cfg(test)]
pub(crate) use parse::ParsedObsidianDrawing;
pub use serialize::{create_drawing_file, serialize_obsidian_markdown};

#[cfg(test)]
mod tests;
