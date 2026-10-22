pub use basalt_types::FileType;

use basalt_types::asset_format;

/// Classify a bare extension (no dot, any case).
///
/// The extension set lives in `basalt_types::asset_format` (the one capability
/// table); this module only adapts it to the index-facing `FileType`, where
/// `Pdf` folds into `Document` so stored wire values stay stable.
pub fn infer_file_type_by_ext(ext: &str) -> FileType {
    asset_format::kind_of(ext).file_type()
}

/// Infer file type from a filename's extension.
pub fn infer_file_type(filename: &str) -> FileType {
    infer_file_type_by_ext(asset_format::extension_of(filename))
}

/// Infer MIME type from a filename's extension. Returns a static string so the
/// hot path performs no allocation (ADR-023 §2.5).
pub fn infer_mime_type(filename: &str) -> &'static str {
    asset_format::mime_of(asset_format::extension_of(filename))
}
