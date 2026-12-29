pub mod asset;
pub mod asset_format;
pub mod asset_sniff;
pub mod change;
pub mod entry;
pub mod error_code;
pub mod frontmatter;
pub mod frontmatter_bounds;
pub mod generation;
pub mod leaf_kind;
pub mod line_ending;
pub mod link_key;
pub mod metadata;
pub mod search;
#[cfg(not(target_arch = "wasm32"))]
pub mod settings;
pub mod tag;
pub mod task;
pub mod text_extract;

pub use asset::{AssetInfo, FileType};
pub use asset_format::{
    AssetFormat, AssetKind, CompoundFormat, LeafExtensionKind, ResolvedVaultFormat, Surface,
    VaultCapabilities, ASSET_FORMATS, COMPOUND_FORMATS,
};
pub use asset_sniff::{infer_ext_from_data, infer_ext_from_name};
pub use change::{VaultChange, VaultChangeBatch, VaultChangeKind, VaultChangeOrigin};
pub use entry::{sniff_content, ContentKind, EntryFacts, SNIFF_BYTES};
pub use error_code::{CodedError, ErrorCode};
pub use generation::{GenerationKeyed, GenerationSource, GenerationToken, StaleGenerationError};
pub use leaf_kind::DocumentKind;
pub use line_ending::split_line_ending;

pub use frontmatter::{
    decode_frontmatter_pairs, decode_frontmatter_pairs_projected,
    decode_frontmatter_properties_projected, encode_typed_pairs, validate_blob,
    DecodedFrontmatterProperty, FrontmatterBlob, FrontmatterDecodeError, FrontmatterDiagnostic,
    FrontmatterDiagnosticKind, FrontmatterEntry, FrontmatterModel, FrontmatterPool,
    FrontmatterValue, PropertyType, BLOB_VERSION, TAG_CHECKBOX, TAG_DATE, TAG_DATETIME, TAG_LINK,
    TAG_LIST, TAG_NULL, TAG_NUMBER, TAG_TEXT,
};
pub use frontmatter_bounds::{frontmatter_bounds, has_frontmatter_opener, FrontmatterBounds};
pub use metadata::{FileMetadata, Span};
pub use search::{
    ContextLine, FileMatch, FileResult, Highlight, LeafType, LineMatch, SearchAnchor,
    SearchContentResult, SearchOptions,
};
#[cfg(not(target_arch = "wasm32"))]
pub use settings::{
    SettingDefinition, SettingScope, SettingsMigrationConflict, SettingsMigrationReport,
    SettingsSchema,
};
pub use tag::{TagError, TagKey, TagPattern, TagSegment};
pub use task::{
    is_task_marker_start, is_valid_task_marker, TaskData, TaskExtras, TaskOnCompletion, TaskPriority, TaskStatus, TaskViewData,
    DATE_CANCELLED, DATE_CREATED, DATE_DONE, DATE_DUE, DATE_SCHEDULED, DATE_START, DEPENDS_ON,
    ON_COMPLETION, PRIORITY_HIGH, PRIORITY_HIGHEST, PRIORITY_LOW, PRIORITY_LOWEST, PRIORITY_MEDIUM,
    RECURRENCE, SIGNIFIER_EMOJIS, TASK_ID,
};
pub mod path_utils;
pub mod property;
pub mod value;
pub mod wikilink;
pub mod workspace;

/// Compact string type used by metadata lists: ≤24-byte strings (tags,
/// wikilinks, aliases) are stored inline with no heap allocation.
pub use compact_str::CompactString;
/// Compact vector: 8-byte header instead of `Vec`'s 24, so a struct holding
/// many lists stays small. Serialises byte-identically to `Vec`.
pub use thin_vec::ThinVec;

/// A `FileMetadata` string list: compact container of compact strings.
pub type StringList = ThinVec<CompactString>;

/// `(key, value)` pairs parsed from `key:: value` inline-field lines.
pub type InlineFields = ThinVec<(CompactString, CompactString)>;

/// Owned `Vec<String>` copy of a metadata list, for the boundaries that still
/// hand out plain strings (IPC payloads, the plugin port, the graph snapshot).
#[must_use]
pub fn to_string_vec(list: &StringList) -> Vec<String> {
    list.iter().map(ToString::to_string).collect()
}

pub use path_utils::{
    basename_without_md, is_base_path, is_calendar_path, is_canvas_path, is_drawing_path,
    is_kanban_path, is_md_path, is_note_path, is_office_doc_path, is_pdf_path, is_searchable_path,
    mtime_secs, parse_frontmatter_timestamps, path_without_md, resolve_creation_path, stem_lower,
    stem_of, PathError, VaultPath,
};
pub use property::{canonicalize, de_canonicalize};
pub use text_extract::push_unique_text;
pub use value::{
    compare_typed, inline_str_to_typed, parse_date_ts, parse_datetime_ts, type_tier, yaml_to_typed,
    yaml_to_typed_pairs, DurationUnitSetter, DurationValue, TypedValue,
};
pub use wikilink::{wikilink_alias_and_target_owned, wikilink_target, wikilink_target_owned};
pub use workspace::{FileSortOrder, TabsWorkspaceSnapshot, WorkspaceSnapshot};
