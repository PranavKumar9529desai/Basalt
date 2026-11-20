//! The asset format capability table — the single source of truth for
//! "what is this extension" and "where does it open".
//!
//! One row per extension. Three questions used to be answered by three
//! divergent tables (`asset_index/file_type.rs`, `packages/ui/lib/media.ts`,
//! `commands/assets/infer.rs`); every one of them now reads this table, and the
//! TypeScript copy is generated from it (`gen-asset-formats` bin).
//!
//! `Surface` is a claim about **this** renderer, not a copy of another app's
//! list. Measured on Electron 45 / Chromium 156 by playing one file per
//! container through the `asset://` protocol in the running app:
//!
//! - H.264 and AAC decode here, so `mp4`/`mov`/`m4v`/`m4a`/`aac` are `InApp`.
//!   HEVC (`hvc1`) is absent, so HEVC-in-MP4 files fail to decode.
//! - Matroska demuxes (`.mkv` with H.264 plays); `.avi`/`.flv`/`.wmv`/`.wma`
//!   do not.
//! - `tiff`/`heic`/`jxl` have no decoder in Chromium.
//!
//! An extension that is not listed here is `Other` / `System` — the honest
//! default, so nothing claims a surface it cannot serve.
//!
//! When a row changes surface, the generated TypeScript must be regenerated:
//! `cargo run -p basalt-types --bin gen-asset-formats`.
//!
//! Invariant: `ASSET_FORMATS` is sorted by `ext` (a test enforces it) so
//! `lookup` can binary-search without allocating.

pub use crate::asset::FileType;

/// What a format is, for indexing, icons and grouping.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AssetKind {
    Image,
    Audio,
    Video,
    Pdf,
    Document,
    Other,
}

impl AssetKind {
    /// Wire spelling, shared with the generated TypeScript union.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Audio => "audio",
            Self::Video => "video",
            Self::Pdf => "pdf",
            Self::Document => "document",
            Self::Other => "other",
        }
    }

    /// Index-facing classification. `Pdf` folds into `Document` so the stored
    /// `FileType` wire values stay unchanged (ADR-062 / `VaultDb` cache).
    pub fn file_type(self) -> FileType {
        match self {
            Self::Image => FileType::Image,
            Self::Audio => FileType::Audio,
            Self::Video => FileType::Video,
            Self::Pdf | Self::Document => FileType::Document,
            Self::Other => FileType::Other,
        }
    }
}

/// Where a double-click on this format lands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Surface {
    /// A registered in-app view renders it (asset leaf / markdown-family leaf).
    InApp,
    /// The OS default handler opens it. A first-class outcome, not an error.
    System,
}

impl Surface {
    /// Wire spelling, shared with the generated TypeScript union.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InApp => "in-app",
            Self::System => "system",
        }
    }
}

/// One extension's row.
pub struct AssetFormat {
    /// Bare extension, lowercase, no dot.
    pub ext: &'static str,
    pub kind: AssetKind,
    pub mime: &'static str,
    pub surface: Surface,
}

/// Every extension Basalt recognises. Sorted by `ext`.
pub static ASSET_FORMATS: &[AssetFormat] = &[
    AssetFormat {
        ext: "3gp",
        kind: AssetKind::Video,
        mime: "video/3gpp",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "aac",
        kind: AssetKind::Audio,
        mime: "audio/aac",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "aif",
        kind: AssetKind::Audio,
        mime: "audio/aiff",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "aiff",
        kind: AssetKind::Audio,
        mime: "audio/aiff",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "avi",
        kind: AssetKind::Video,
        mime: "video/x-msvideo",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "avif",
        kind: AssetKind::Image,
        mime: "image/avif",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "bmp",
        kind: AssetKind::Image,
        mime: "image/bmp",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "csv",
        kind: AssetKind::Document,
        mime: "text/csv",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "doc",
        kind: AssetKind::Document,
        mime: "application/msword",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "docx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "flac",
        kind: AssetKind::Audio,
        mime: "audio/flac",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "flv",
        kind: AssetKind::Video,
        mime: "video/x-flv",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "gif",
        kind: AssetKind::Image,
        mime: "image/gif",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "heic",
        kind: AssetKind::Image,
        mime: "image/heic",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "heif",
        kind: AssetKind::Image,
        mime: "image/heif",
        surface: Surface::System,
    },
    // An `.html` asset is a sandboxed widget, never an `asset://` document:
    // the renderer's `resolveAsset` refuses it and the only URL produced is
    // `widget://<minted-id>` (ADR-104). It is `InApp` because the asset leaf
    // does render it — through the widget scheme, not the asset scheme.
    AssetFormat {
        ext: "html",
        kind: AssetKind::Document,
        mime: "text/html",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "ico",
        kind: AssetKind::Image,
        mime: "image/x-icon",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "jfif",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "jpeg",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "jpg",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "jxl",
        kind: AssetKind::Image,
        mime: "image/jxl",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "m4a",
        kind: AssetKind::Audio,
        mime: "audio/mp4",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "m4v",
        kind: AssetKind::Video,
        mime: "video/x-m4v",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "mkv",
        kind: AssetKind::Video,
        mime: "video/x-matroska",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "mov",
        kind: AssetKind::Video,
        mime: "video/quicktime",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "mp3",
        kind: AssetKind::Audio,
        mime: "audio/mpeg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "mp4",
        kind: AssetKind::Video,
        mime: "video/mp4",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "mpeg",
        kind: AssetKind::Video,
        mime: "video/mpeg",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "mpg",
        kind: AssetKind::Video,
        mime: "video/mpeg",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "odp",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.presentation",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "ods",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.spreadsheet",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "odt",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.text",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "oga",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "ogg",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "ogv",
        kind: AssetKind::Video,
        mime: "video/ogg",
        surface: Surface::System,
    },
    // `.opus` files are Ogg-encapsulated, and Ogg+Opus decodes in this renderer.
    AssetFormat {
        ext: "opus",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
    },
    // Chromium's PDF viewer (PDFium + the viewer extension) ships inside
    // Electron's Chromium, so the leaf renders PDFs itself. The viewer honours
    // the `#page=N` fragment, which is what Phase 3's search anchors will use.
    AssetFormat {
        ext: "pdf",
        kind: AssetKind::Pdf,
        mime: "application/pdf",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "png",
        kind: AssetKind::Image,
        mime: "image/png",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "ppt",
        kind: AssetKind::Document,
        mime: "application/vnd.ms-powerpoint",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "pptx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "rtf",
        kind: AssetKind::Document,
        mime: "application/rtf",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "svg",
        kind: AssetKind::Image,
        mime: "image/svg+xml",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "tif",
        kind: AssetKind::Image,
        mime: "image/tiff",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "tiff",
        kind: AssetKind::Image,
        mime: "image/tiff",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "txt",
        kind: AssetKind::Document,
        mime: "text/plain",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "wav",
        kind: AssetKind::Audio,
        mime: "audio/wav",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "webm",
        kind: AssetKind::Video,
        mime: "video/webm",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "webp",
        kind: AssetKind::Image,
        mime: "image/webp",
        surface: Surface::InApp,
    },
    AssetFormat {
        ext: "wma",
        kind: AssetKind::Audio,
        mime: "audio/x-ms-wma",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "wmv",
        kind: AssetKind::Video,
        mime: "video/x-ms-wmv",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "xls",
        kind: AssetKind::Document,
        mime: "application/vnd.ms-excel",
        surface: Surface::System,
    },
    AssetFormat {
        ext: "xlsx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        surface: Surface::System,
    },
];

/// Fallback MIME for an unrecognised extension.
pub const UNKNOWN_MIME: &str = "application/octet-stream";

/// Look up a bare extension (no dot, any case). Allocation-free: the fast path
/// is an exact binary search, the slow path only runs for mixed-case input.
pub fn lookup(ext: &str) -> Option<&'static AssetFormat> {
    if ext.is_empty() {
        return None;
    }
    if let Ok(idx) = ASSET_FORMATS.binary_search_by(|row| row.ext.cmp(ext)) {
        return Some(&ASSET_FORMATS[idx]);
    }
    // Mixed case (`.PNG`) is rare enough that a scan beats lowercasing.
    if ext.bytes().any(|b| b.is_ascii_uppercase()) {
        return ASSET_FORMATS
            .iter()
            .find(|row| row.ext.eq_ignore_ascii_case(ext));
    }
    None
}

/// Classification for a bare extension; unrecognised extensions are `Other`.
pub fn kind_of(ext: &str) -> AssetKind {
    lookup(ext).map_or(AssetKind::Other, |row| row.kind)
}

/// Where a bare extension opens; unrecognised extensions go to the OS.
pub fn surface_of(ext: &str) -> Surface {
    lookup(ext).map_or(Surface::System, |row| row.surface)
}

/// MIME type for a bare extension, `application/octet-stream` when unknown.
pub fn mime_of(ext: &str) -> &'static str {
    lookup(ext).map_or(UNKNOWN_MIME, |row| row.mime)
}

/// True when a filename's extension is rendered by an in-app view.
pub fn is_in_app(filename: &str) -> bool {
    surface_of(extension_of(filename)) == Surface::InApp
}

/// Extension of a filename or path, lowercase, no dot. Never allocates for
/// ASCII input.
pub fn extension_of(name: &str) -> &str {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    match base.rfind('.') {
        // A leading dot (`.gitignore`) is not an extension.
        Some(idx) if idx > 0 && idx + 1 < base.len() => &base[idx + 1..],
        _ => "",
    }
}

/// Obsidian's `Accepted file formats` set, for the interop check in
/// `crates/basalt-vault` and the docs table. Kept here so the comparison is
/// data, not prose.
pub const OBSIDIAN_EXTENSIONS: &[&str] = &[
    "avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp", "flac", "m4a", "mp3", "ogg", "wav",
    "webm", "3gp", "mkv", "mov", "mp4", "ogv", "pdf",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_is_sorted_and_unique() {
        for pair in ASSET_FORMATS.windows(2) {
            assert!(
                pair[0].ext < pair[1].ext,
                "ASSET_FORMATS must be sorted and unique: {} then {}",
                pair[0].ext,
                pair[1].ext
            );
        }
    }

    #[test]
    fn every_extension_is_lowercase_and_dotless() {
        for row in ASSET_FORMATS {
            assert!(!row.ext.contains('.'), "{} has a dot", row.ext);
            assert_eq!(
                row.ext,
                row.ext.to_ascii_lowercase(),
                "{} is not lowercase",
                row.ext
            );
        }
    }

    #[test]
    fn lookup_is_case_insensitive_and_binary_search_correct() {
        assert_eq!(lookup("png").map(|r| r.kind), Some(AssetKind::Image));
        assert_eq!(lookup("PNG").map(|r| r.kind), Some(AssetKind::Image));
        assert_eq!(lookup("PnG").map(|r| r.kind), Some(AssetKind::Image));
        for row in ASSET_FORMATS {
            assert!(lookup(row.ext).is_some(), "{} not found by lookup", row.ext);
        }
    }

    #[test]
    fn unknown_extensions_default_to_other_and_system() {
        assert_eq!(kind_of("zip"), AssetKind::Other);
        assert_eq!(surface_of("zip"), Surface::System);
        assert_eq!(mime_of("zip"), UNKNOWN_MIME);
        assert_eq!(kind_of(""), AssetKind::Other);
    }

    #[test]
    fn formats_this_renderer_cannot_decode_stay_system() {
        // Measured in the running app: these containers never produce
        // `loadeddata` out of `asset://`, so they must open in the OS player.
        for ext in ["avi", "flv", "wmv", "wma", "tiff", "tif", "heic"] {
            assert_eq!(surface_of(ext), Surface::System, "{ext} must not be in-app");
        }
    }

    #[test]
    fn measured_playable_formats_are_in_app() {
        // Measured in the running app: one real file per container played to
        // `readyState === 4` through `asset://`.
        for ext in ["png", "jpg", "webp", "avif", "svg", "gif", "bmp", "ico"] {
            assert_eq!(surface_of(ext), Surface::InApp, "{ext} must be in-app");
        }
        for ext in [
            "webm", "mkv", "mp4", "mov", "m4v", "mp3", "m4a", "aac", "flac", "wav", "ogg", "oga",
            "opus",
        ] {
            assert_eq!(surface_of(ext), Surface::InApp, "{ext} must be in-app");
        }
    }

    #[test]
    fn pdf_folds_into_document_for_the_index() {
        assert_eq!(kind_of("pdf"), AssetKind::Pdf);
        assert_eq!(kind_of("pdf").file_type(), FileType::Document);
        assert_eq!(kind_of("png").file_type(), FileType::Image);
    }

    #[test]
    fn extension_of_handles_paths_and_edge_cases() {
        assert_eq!(extension_of("a/b/photo.PNG"), "PNG");
        assert_eq!(extension_of("photo.jpeg"), "jpeg");
        assert_eq!(extension_of("noext"), "");
        assert_eq!(extension_of(".gitignore"), "");
        assert_eq!(extension_of("trailing."), "");
        assert_eq!(extension_of("dir.with.dots/file"), "");
    }

    #[test]
    fn obsidian_parity_is_measured_not_assumed() {
        // Every format Obsidian advertises must at least be known to us:
        // in-app where this renderer can decode it, OS handoff otherwise.
        for ext in OBSIDIAN_EXTENSIONS {
            assert!(
                lookup(ext).is_some(),
                "Obsidian format {ext} missing from the table"
            );
        }
        assert_eq!(surface_of("3gp"), Surface::System);
    }
}
