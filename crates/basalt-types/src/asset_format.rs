//! The vault format table — the single source of truth for "what is this
//! extension", "where does it open", and "which vault surfaces include it".
//!
//! One row per single extension ([`ASSET_FORMATS`], sorted) plus one row per
//! compound leaf suffix ([`COMPOUND_FORMATS`], longest-first). Three questions
//! used to be answered by three divergent tables
//! (`asset_index/file_type.rs`, `packages/ui/lib/media.ts`,
//! `commands/assets/infer.rs`); every one of them now reads this table, the
//! path predicates in [`crate::path_utils`] derive from it, and the TypeScript
//! copy is generated from it (`gen-asset-formats` bin).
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

/// Which vault surfaces a format participates in (ADR-0129).
///
/// Packed into one byte of bitflags; the four booleans are exposed as
/// accessors so `AssetFormat` rows stay compact.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct VaultCapabilities(u8);

impl VaultCapabilities {
    const IN_GRAPH: u8 = 1 << 0;
    const IN_SWITCHER: u8 = 1 << 1;
    const IN_LINK_SUGGEST: u8 = 1 << 2;
    const IN_FULLTEXT: u8 = 1 << 3;

    pub const NONE: Self = Self(0);
    /// Graph notes: markdown-family and leaf documents.
    pub const NOTE: Self =
        Self(Self::IN_GRAPH | Self::IN_SWITCHER | Self::IN_LINK_SUGGEST | Self::IN_FULLTEXT);
    /// `.base`: openable and linkable, never graphed or full-text indexed.
    pub const BASE: Self = Self(Self::IN_SWITCHER | Self::IN_LINK_SUGGEST);
    /// PDFs and Office documents: switcher + full-text, not graph or links.
    pub const SWITCHER_FULLTEXT: Self = Self(Self::IN_SWITCHER | Self::IN_FULLTEXT);

    #[must_use]
    pub const fn new(
        in_graph: bool,
        in_switcher: bool,
        in_link_suggest: bool,
        in_fulltext: bool,
    ) -> Self {
        let mut bits = 0;
        if in_graph {
            bits |= Self::IN_GRAPH;
        }
        if in_switcher {
            bits |= Self::IN_SWITCHER;
        }
        if in_link_suggest {
            bits |= Self::IN_LINK_SUGGEST;
        }
        if in_fulltext {
            bits |= Self::IN_FULLTEXT;
        }
        Self(bits)
    }

    /// Raw bitflags (lower four bits).
    #[must_use]
    pub const fn bits(self) -> u8 {
        self.0
    }

    /// Enters the note graph.
    #[must_use]
    pub const fn in_graph(self) -> bool {
        self.0 & Self::IN_GRAPH != 0
    }
    /// Appears in the quick switcher / open-file suggestions.
    #[must_use]
    pub const fn in_switcher(self) -> bool {
        self.0 & Self::IN_SWITCHER != 0
    }
    /// Appears in `[[` link completion.
    #[must_use]
    pub const fn in_link_suggest(self) -> bool {
        self.0 & Self::IN_LINK_SUGGEST != 0
    }
    /// Receives full-text indexing.
    #[must_use]
    pub const fn in_fulltext(self) -> bool {
        self.0 & Self::IN_FULLTEXT != 0
    }

    #[must_use]
    pub const fn with_in_switcher(self, enabled: bool) -> Self {
        if enabled {
            Self(self.0 | Self::IN_SWITCHER)
        } else {
            Self(self.0 & !Self::IN_SWITCHER)
        }
    }

    #[must_use]
    pub const fn with_in_link_suggest(self, enabled: bool) -> Self {
        if enabled {
            Self(self.0 | Self::IN_LINK_SUGGEST)
        } else {
            Self(self.0 & !Self::IN_LINK_SUGGEST)
        }
    }
}

/// The leaf group that owns an extension — the frontend `LEAF_EXTENSIONS` keys.
///
/// Distinct from [`crate::DocumentKind`]: `Bases` owns `.base` but has no
/// `DocumentKind`, keeping that set closed over content-classified notes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum LeafExtensionKind {
    Markdown,
    Canvas,
    Drawing,
    Kanban,
    Calendar,
    Bases,
}

impl LeafExtensionKind {
    pub const ALL: [Self; 6] = [
        Self::Markdown,
        Self::Canvas,
        Self::Drawing,
        Self::Kanban,
        Self::Calendar,
        Self::Bases,
    ];

    /// Wire spelling, shared with the generated TypeScript keys.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Markdown => "markdown",
            Self::Canvas => "canvas",
            Self::Drawing => "drawing",
            Self::Kanban => "kanban",
            Self::Calendar => "calendar",
            Self::Bases => "bases",
        }
    }

    /// The content-classified document kind, when this leaf group has one.
    pub fn document_kind(self) -> Option<crate::DocumentKind> {
        match self {
            Self::Markdown => Some(crate::DocumentKind::Markdown),
            Self::Canvas => Some(crate::DocumentKind::Canvas),
            Self::Drawing => Some(crate::DocumentKind::Drawing),
            Self::Kanban => Some(crate::DocumentKind::Kanban),
            Self::Calendar => Some(crate::DocumentKind::Calendar),
            Self::Bases => None,
        }
    }
}

/// One extension's row in the vault format table.
#[derive(Debug)]
pub struct AssetFormat {
    /// Bare extension, lowercase, no dot.
    pub ext: &'static str,
    pub kind: AssetKind,
    pub mime: &'static str,
    pub surface: Surface,
    /// The leaf group owning this extension, when a leaf (not the asset
    /// leaf) opens it.
    pub leaf_kind: Option<LeafExtensionKind>,
    pub capabilities: VaultCapabilities,
}

/// One compound leaf suffix's row (e.g. `.excalidraw.md`).
#[derive(Debug)]
pub struct CompoundFormat {
    /// Dotted suffix, lowercase, longest-first in [`COMPOUND_FORMATS`].
    pub suffix: &'static str,
    pub kind: AssetKind,
    pub mime: &'static str,
    pub surface: Surface,
    pub leaf_kind: LeafExtensionKind,
    pub capabilities: VaultCapabilities,
}

/// Every extension Basalt recognises. Sorted by `ext`.
pub static ASSET_FORMATS: &[AssetFormat] = &[
    AssetFormat {
        ext: "3gp",
        kind: AssetKind::Video,
        mime: "video/3gpp",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "aac",
        kind: AssetKind::Audio,
        mime: "audio/aac",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "aif",
        kind: AssetKind::Audio,
        mime: "audio/aiff",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "aiff",
        kind: AssetKind::Audio,
        mime: "audio/aiff",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "avi",
        kind: AssetKind::Video,
        mime: "video/x-msvideo",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "avif",
        kind: AssetKind::Image,
        mime: "image/avif",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "base",
        kind: AssetKind::Document,
        mime: "text/yaml",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Bases),
        capabilities: VaultCapabilities::BASE,
    },
    AssetFormat {
        ext: "bmp",
        kind: AssetKind::Image,
        mime: "image/bmp",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "canvas",
        kind: AssetKind::Document,
        mime: "application/json",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Canvas),
        capabilities: VaultCapabilities::NOTE,
    },
    AssetFormat {
        ext: "csv",
        kind: AssetKind::Document,
        mime: "text/csv",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "doc",
        kind: AssetKind::Document,
        mime: "application/msword",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "docx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::SWITCHER_FULLTEXT,
    },
    AssetFormat {
        ext: "excalidraw",
        kind: AssetKind::Document,
        mime: "application/json",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Drawing),
        capabilities: VaultCapabilities::NOTE,
    },
    AssetFormat {
        ext: "flac",
        kind: AssetKind::Audio,
        mime: "audio/flac",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "flv",
        kind: AssetKind::Video,
        mime: "video/x-flv",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "gif",
        kind: AssetKind::Image,
        mime: "image/gif",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "heic",
        kind: AssetKind::Image,
        mime: "image/heic",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "heif",
        kind: AssetKind::Image,
        mime: "image/heif",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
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
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "ico",
        kind: AssetKind::Image,
        mime: "image/x-icon",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "jfif",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "jpeg",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "jpg",
        kind: AssetKind::Image,
        mime: "image/jpeg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "jxl",
        kind: AssetKind::Image,
        mime: "image/jxl",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "kanban",
        kind: AssetKind::Document,
        mime: "application/json",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Kanban),
        capabilities: VaultCapabilities::NOTE,
    },
    AssetFormat {
        ext: "m4a",
        kind: AssetKind::Audio,
        mime: "audio/mp4",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "m4v",
        kind: AssetKind::Video,
        mime: "video/x-m4v",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "markdown",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Markdown),
        capabilities: VaultCapabilities::NOTE,
    },
    AssetFormat {
        ext: "md",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: Some(LeafExtensionKind::Markdown),
        capabilities: VaultCapabilities::NOTE,
    },
    AssetFormat {
        ext: "mkv",
        kind: AssetKind::Video,
        mime: "video/x-matroska",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "mov",
        kind: AssetKind::Video,
        mime: "video/quicktime",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "mp3",
        kind: AssetKind::Audio,
        mime: "audio/mpeg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "mp4",
        kind: AssetKind::Video,
        mime: "video/mp4",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "mpeg",
        kind: AssetKind::Video,
        mime: "video/mpeg",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "mpg",
        kind: AssetKind::Video,
        mime: "video/mpeg",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "odp",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.presentation",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "ods",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.spreadsheet",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "odt",
        kind: AssetKind::Document,
        mime: "application/vnd.oasis.opendocument.text",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::SWITCHER_FULLTEXT,
    },
    AssetFormat {
        ext: "oga",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "ogg",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "ogv",
        kind: AssetKind::Video,
        mime: "video/ogg",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    // `.opus` files are Ogg-encapsulated, and Ogg+Opus decodes in this renderer.
    AssetFormat {
        ext: "opus",
        kind: AssetKind::Audio,
        mime: "audio/ogg",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    // Chromium's PDF viewer (PDFium + the viewer extension) ships inside
    // Electron's Chromium, so the leaf renders PDFs itself. The viewer honours
    // the `#page=N` fragment, which is what Phase 3's search anchors will use.
    AssetFormat {
        ext: "pdf",
        kind: AssetKind::Pdf,
        mime: "application/pdf",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::SWITCHER_FULLTEXT,
    },
    AssetFormat {
        ext: "png",
        kind: AssetKind::Image,
        mime: "image/png",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "ppt",
        kind: AssetKind::Document,
        mime: "application/vnd.ms-powerpoint",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "pptx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::SWITCHER_FULLTEXT,
    },
    AssetFormat {
        ext: "rtf",
        kind: AssetKind::Document,
        mime: "application/rtf",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "svg",
        kind: AssetKind::Image,
        mime: "image/svg+xml",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "tif",
        kind: AssetKind::Image,
        mime: "image/tiff",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "tiff",
        kind: AssetKind::Image,
        mime: "image/tiff",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "txt",
        kind: AssetKind::Document,
        mime: "text/plain",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "wav",
        kind: AssetKind::Audio,
        mime: "audio/wav",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "webm",
        kind: AssetKind::Video,
        mime: "video/webm",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "webp",
        kind: AssetKind::Image,
        mime: "image/webp",
        surface: Surface::InApp,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "wma",
        kind: AssetKind::Audio,
        mime: "audio/x-ms-wma",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "wmv",
        kind: AssetKind::Video,
        mime: "video/x-ms-wmv",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "xls",
        kind: AssetKind::Document,
        mime: "application/vnd.ms-excel",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::NONE,
    },
    AssetFormat {
        ext: "xlsx",
        kind: AssetKind::Document,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        surface: Surface::System,
        leaf_kind: None,
        capabilities: VaultCapabilities::SWITCHER_FULLTEXT,
    },
];

/// Compound leaf suffixes, longest-first so `.excalidraw.md` wins over `.md`.
pub static COMPOUND_FORMATS: &[CompoundFormat] = &[
    CompoundFormat {
        suffix: ".excalidraw.md",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: LeafExtensionKind::Drawing,
        capabilities: VaultCapabilities::NOTE,
    },
    CompoundFormat {
        suffix: ".calendar.md",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: LeafExtensionKind::Calendar,
        capabilities: VaultCapabilities::NOTE,
    },
    CompoundFormat {
        suffix: ".drawing.md",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: LeafExtensionKind::Drawing,
        capabilities: VaultCapabilities::NOTE,
    },
    CompoundFormat {
        suffix: ".kanban.md",
        kind: AssetKind::Document,
        mime: "text/markdown",
        surface: Surface::InApp,
        leaf_kind: LeafExtensionKind::Kanban,
        capabilities: VaultCapabilities::NOTE,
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

/// A vault format resolved from a file name: a compound suffix row wins
/// over the single-extension row for its final extension.
#[derive(Debug, Clone, Copy)]
pub enum ResolvedVaultFormat {
    Single(&'static AssetFormat),
    Compound(&'static CompoundFormat),
}

impl ResolvedVaultFormat {
    pub fn kind(self) -> AssetKind {
        match self {
            Self::Single(row) => row.kind,
            Self::Compound(row) => row.kind,
        }
    }

    pub fn mime(self) -> &'static str {
        match self {
            Self::Single(row) => row.mime,
            Self::Compound(row) => row.mime,
        }
    }

    pub fn surface(self) -> Surface {
        match self {
            Self::Single(row) => row.surface,
            Self::Compound(row) => row.surface,
        }
    }

    pub fn leaf_kind(self) -> Option<LeafExtensionKind> {
        match self {
            Self::Single(row) => row.leaf_kind,
            Self::Compound(row) => Some(row.leaf_kind),
        }
    }

    pub fn capabilities(self) -> VaultCapabilities {
        match self {
            Self::Single(row) => row.capabilities,
            Self::Compound(row) => row.capabilities,
        }
    }
}

/// Resolve a file name or path against the vault format table. Compound
/// suffixes (longest-first) win over the bare final extension; matching is
/// case-insensitive. `None` for unrecognised formats.
pub fn resolve_vault_format(name: &str) -> Option<ResolvedVaultFormat> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    if !base.is_empty() {
        if let Some(row) = COMPOUND_FORMATS.iter().find(|row| {
            base.len() >= row.suffix.len()
                && base.as_bytes()[base.len() - row.suffix.len()..]
                    .eq_ignore_ascii_case(row.suffix.as_bytes())
        }) {
            return Some(ResolvedVaultFormat::Compound(row));
        }
    }
    lookup(extension_of(name)).map(ResolvedVaultFormat::Single)
}

/// Capabilities for a file name or path; unrecognised formats have none.
pub fn capabilities_for_name(name: &str) -> VaultCapabilities {
    resolve_vault_format(name).map_or(VaultCapabilities::NONE, |row| row.capabilities())
}

/// The leaf group owning a file name or path, when a leaf owns it.
pub fn leaf_extension_kind_for_name(name: &str) -> Option<LeafExtensionKind> {
    resolve_vault_format(name).and_then(|row| row.leaf_kind())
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
    fn vault_capabilities_stay_in_one_byte() {
        assert_eq!(std::mem::size_of::<VaultCapabilities>(), 1);
        assert_eq!(VaultCapabilities::NOTE.bits(), 0b1111);
        assert_eq!(VaultCapabilities::BASE.bits(), 0b0110);
        assert_eq!(VaultCapabilities::SWITCHER_FULLTEXT.bits(), 0b1010);
    }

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
    fn vault_table_covers_leaf_and_asset_formats() {
        for ext in [
            "md",
            "markdown",
            "canvas",
            "excalidraw",
            "kanban",
            "base",
            "pdf",
            "docx",
            "png",
        ] {
            assert!(
                lookup(ext).is_some(),
                "{ext} missing from vault format table"
            );
        }
        assert_eq!(surface_of("md"), Surface::InApp);
        assert_eq!(surface_of("base"), Surface::InApp);
        assert_eq!(mime_of("md"), "text/markdown");
        assert_eq!(mime_of("base"), "text/yaml");
    }

    #[test]
    fn compound_suffixes_are_longest_first_lowercase_and_dotted() {
        for row in COMPOUND_FORMATS {
            assert!(
                row.suffix.starts_with('.'),
                "{} must start with a dot",
                row.suffix
            );
            assert_eq!(
                row.suffix,
                row.suffix.to_ascii_lowercase(),
                "{} is not lowercase",
                row.suffix
            );
            assert_eq!(
                row.suffix.matches('.').count(),
                2,
                "{} must be a compound (two-dot) suffix",
                row.suffix
            );
        }
        for pair in COMPOUND_FORMATS.windows(2) {
            assert!(
                pair[0].suffix.len() >= pair[1].suffix.len(),
                "COMPOUND_FORMATS must be longest-first: {} then {}",
                pair[0].suffix,
                pair[1].suffix
            );
        }
        for suffix in [
            ".excalidraw.md",
            ".calendar.md",
            ".drawing.md",
            ".kanban.md",
        ] {
            assert!(
                COMPOUND_FORMATS.iter().any(|row| row.suffix == suffix),
                "{suffix} missing from COMPOUND_FORMATS"
            );
        }
    }

    #[test]
    fn capability_resolution_for_leaf_and_asset_formats() {
        let caps = |name: &str| capabilities_for_name(name);
        let note = VaultCapabilities::new(true, true, true, true);
        for name in [
            "note.md",
            "note.markdown",
            "schedule.calendar.md",
            "board.kanban.md",
            "board.kanban",
            "sketch.excalidraw.md",
            "sketch.drawing.md",
            "sketch.excalidraw",
            "board.canvas",
        ] {
            assert_eq!(caps(name), note, "{name} must be a graph note everywhere");
        }
        assert_eq!(
            caps("Projects.base"),
            VaultCapabilities::new(false, true, true, false),
            ".base is switcher/link-suggest only, never graph or fulltext"
        );
        let switcher_fulltext = VaultCapabilities::new(false, true, false, true);
        assert_eq!(caps("paper.pdf"), switcher_fulltext);
        assert_eq!(caps("letter.docx"), switcher_fulltext);
        assert_eq!(caps("slides.pptx"), switcher_fulltext);
        assert_eq!(caps("sheet.xlsx"), switcher_fulltext);
        assert_eq!(caps("doc.odt"), switcher_fulltext);
        for name in ["photo.png", "archive.zip", "noext", "song.mp3", "notes.txt"] {
            assert_eq!(
                caps(name),
                VaultCapabilities::NONE,
                "{name} must have no capabilities"
            );
        }
    }

    #[test]
    fn leaf_kind_resolution_prefers_compound_suffixes() {
        assert_eq!(
            leaf_extension_kind_for_name("schedule.calendar.md"),
            Some(LeafExtensionKind::Calendar)
        );
        assert_eq!(
            leaf_extension_kind_for_name("board.kanban.md"),
            Some(LeafExtensionKind::Kanban)
        );
        assert_eq!(
            leaf_extension_kind_for_name("sketch.excalidraw.md"),
            Some(LeafExtensionKind::Drawing)
        );
        assert_eq!(
            leaf_extension_kind_for_name("sketch.drawing.md"),
            Some(LeafExtensionKind::Drawing)
        );
        assert_eq!(
            leaf_extension_kind_for_name("sketch.excalidraw"),
            Some(LeafExtensionKind::Drawing)
        );
        assert_eq!(
            leaf_extension_kind_for_name("board.canvas"),
            Some(LeafExtensionKind::Canvas)
        );
        assert_eq!(
            leaf_extension_kind_for_name("note.md"),
            Some(LeafExtensionKind::Markdown)
        );
        assert_eq!(
            leaf_extension_kind_for_name("note.markdown"),
            Some(LeafExtensionKind::Markdown)
        );
        assert_eq!(
            leaf_extension_kind_for_name("Projects.base"),
            Some(LeafExtensionKind::Bases)
        );
        assert_eq!(leaf_extension_kind_for_name("paper.pdf"), None);
        assert_eq!(leaf_extension_kind_for_name("photo.png"), None);
        assert_eq!(leaf_extension_kind_for_name("archive.zip"), None);
        // `.base` stays out of the closed DocumentKind set.
        assert_eq!(LeafExtensionKind::Bases.document_kind(), None);
        assert_eq!(
            LeafExtensionKind::Canvas.document_kind(),
            Some(crate::DocumentKind::Canvas)
        );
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
