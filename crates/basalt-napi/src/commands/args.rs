//! Typed command arguments.
//!
//! One struct per command family, one parse per call. The previous shape
//! probed `Value::get` for every field, which made a renamed field a runtime
//! `unwrap_or_default()` instead of an error and turned a typo into a silently
//! empty argument. `deny_unknown_fields` makes the wire contract strict.

use serde::Deserialize;
use serde_json::Value;

/// Parse one command payload into its typed shape.
pub fn parse<T: serde::de::DeserializeOwned>(payload: Value) -> napi::Result<T> {
    serde_json::from_value(payload).map_err(|error| napi::Error::from_reason(error.to_string()))
}

#[derive(Debug, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(transparent)]
#[ts(type = "unknown")]
pub struct JsonValue(pub Value);

#[derive(Debug, Default, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct EmptyArgs {}

#[derive(Debug, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SuccessResult {
    pub success: bool,
}

#[derive(Debug, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CountResult {
    #[ts(type = "number")]
    pub count: u64,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct QueryArgs {
    #[serde(default)]
    pub dql: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ContentArgs {
    pub content: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CanvasAnchorArgs {
    pub content: String,
    #[serde(default)]
    pub line: usize,
}

/// Three-state compare-and-swap expectation for document-leaf saves
/// (canvas/kanban/drawing): the wire field is absent for legacy blind
/// writers, `null` for expected-absent, or the MD5 hex of the disk bytes
/// the caller loaded. The document hook always sends an explicit value;
/// omission stays blind only for non-hook callers (benchmarks, tests).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExpectedRev {
    Blind,
    Absent,
    Rev(String),
}

impl ExpectedRev {
    pub fn from_wire(wire: &Option<Option<String>>) -> Self {
        match wire {
            None => Self::Blind,
            Some(None) => Self::Absent,
            Some(Some(rev)) => Self::Rev(rev.clone()),
        }
    }
}

/// `Option<Option<T>>` presence: serde's derive maps JSON `null` to the
/// outer `None`, so a present field must opt into `Some` explicitly (same
/// idiom as `TagRecordPatch::deserialize_some`).
pub(crate) fn deserialize_some<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveKanbanArgs {
    pub path: String,
    pub board: basalt_kanban::KanbanBoard,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveCanvasArgs {
    pub path: String,
    pub content: String,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

/// Save a `.base` document (raw YAML source) under an optional CAS expectation.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveBaseArgs {
    pub path: String,
    pub content: String,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveCalendarArgs {
    pub path: String,
    pub model: basalt_calendar::CalendarModel,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

fn default_date_format() -> String {
    "YYYY-MM-DD".to_string()
}
fn default_year() -> i32 {
    2026
}
fn default_month() -> u32 {
    1
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CalendarActivityArgs {
    #[serde(default)]
    pub parent: Option<String>,
    #[serde(default = "default_date_format")]
    pub date_format: String,
    #[serde(default = "default_year")]
    pub year: i32,
    #[serde(default = "default_month")]
    pub month: u32,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveDrawingArgs {
    pub path: String,
    pub data_json: String,
    #[serde(default)]
    pub raw_markdown: Option<String>,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SerializeDrawingArgs {
    pub data_json: String,
    #[serde(default)]
    pub existing_markdown: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct NameArgs {
    pub name: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct OpenDailyNoteArgs {
    #[serde(default)]
    pub parent: Option<String>,
    pub name: String,
    #[serde(default)]
    pub content: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct BookmarksArgs {
    #[ts(type = "unknown")]
    pub data: Value,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CreateNewVaultArgs {
    #[serde(default)]
    pub parent_path: String,
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct DiffRecoveryArgs {
    pub path: String,
    #[serde(default)]
    pub older_timestamp: Option<WireU64>,
    pub newer_timestamp: WireU64,
}

#[derive(Debug, Default, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
#[serde(rename_all = "camelCase")]
pub struct GetVaultTreeArgs {
    #[serde(default)]
    #[ts(as = "Option<basalt_types::FileSortOrder>", optional)]
    pub sort_order: Option<basalt_types::FileSortOrder>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct FileViewStateEntry {
    pub path: String,
    pub state: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveWorkspaceStateArgs {
    pub snapshot: basalt_types::WorkspaceSnapshot,
    #[serde(default)]
    #[ts(as = "Option<Vec<FileViewStateEntry>>", optional)]
    pub file_view_states: Vec<FileViewStateEntry>,
    #[serde(default)]
    #[ts(as = "Option<bool>", optional)]
    pub immediate: bool,
}

/// Unsigned 64-bit wire integer accepting a JSON integer, an exact-integer float,
/// or a decimal string (recovery epoch-ms timestamps exceed `u32::MAX`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, ts_rs::TS)]
#[ts(type = "number | string")]
pub struct WireU64(pub u64);

impl<'de> Deserialize<'de> for WireU64 {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let value = Value::deserialize(deserializer)?;
        let number = match &value {
            Value::Number(n) => {
                if let Some(v) = n.as_u64() {
                    return Ok(WireU64(v));
                }
                n.as_f64()
                    .ok_or_else(|| serde::de::Error::custom("invalid u64 number"))?
            }
            Value::String(s) => {
                return s
                    .parse::<u64>()
                    .map(WireU64)
                    .map_err(|_| serde::de::Error::custom("invalid decimal u64 string"));
            }
            _ => return Err(serde::de::Error::custom("expected u64 number or decimal string")),
        };
        if number >= 0.0 && number.fract() == 0.0 && (number as u64) as f64 == number {
            Ok(WireU64(number as u64))
        } else {
            Err(serde::de::Error::custom("non-integral float for u64"))
        }
    }
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct IdArgs {
    pub id: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct EnabledArgs {
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveNoteArgs {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveNoteWithRevArgs {
    pub path: String,
    pub content: String,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub expected_rev: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub force: Option<bool>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PathsArgs {
    #[serde(default)]
    pub paths: Vec<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct FinalizeDeletePathsArgs {
    pub plan_id: String,
    #[serde(default)]
    pub trashed_paths: Vec<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ParentArgs {
    #[serde(default)]
    pub parent: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CreateEntryArgs {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub parent: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RenamePathArgs {
    pub path: String,
    #[serde(default)]
    pub new_name: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct MovePathsArgs {
    #[serde(default)]
    pub source_paths: Vec<String>,
    #[serde(default)]
    pub destination_rel_path: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SearchContentArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
    /// Reserved for scoped search; accepted so the field is not a wire error.
    #[serde(default)]
    #[ts(type = "unknown")]
    pub options: Option<Value>,
    /// Search surface owning this query (`overlay`/`dock`/`agent`); tickets
    /// are per-channel so surfaces never cancel each other (ADR-0140/40).
    #[serde(default)]
    pub channel: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SearchFilesArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
    /// Owning surface (`agent`); per-channel tickets as for content search.
    #[serde(default)]
    pub channel: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PathArgs {
    pub path: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PrefixArgs {
    #[serde(default)]
    pub prefix: String,
}

/// Unified suggestion query: one endpoint for the quick switcher, `[[…]]`
/// completion, and the canvas pickers.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SuggestArgs {
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub limit: Option<usize>,
    /// `"link"` (default) or `"open"`. Anything else is treated as `"link"`.
    #[serde(default)]
    pub mode: Option<String>,
}

/// Sync the active plugin-registered leaf extensions to core (ADR-0129):
/// the full normalized set on every register/unregister change, never a
/// per-keystroke delta.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PluginLeafExtensionsArgs {
    #[serde(default)]
    pub extensions: Vec<String>,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct PluginLeafExtensionsResult {
    #[ts(type = "number")]
    pub revision: u64,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct LineArgs {
    pub path: String,
    pub line_number: usize,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ToggleTaskArgs {
    pub path: String,
    pub line_number: usize,
    #[serde(default)]
    pub expected_line: Option<String>,
    #[serde(default)]
    pub status_sequence: Option<Vec<String>>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RecoveryVersionArgs {
    pub path: String,
    pub timestamp: WireU64,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveFileViewStateArgs {
    pub path: String,
    pub state: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveNamedWorkspaceArgs {
    pub name: String,
    #[serde(default)]
    #[ts(type = "unknown")]
    pub value: Value,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct WriteDevReportArgs {
    pub file_name: String,
    #[serde(default)]
    pub contents: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct DevConsoleArgs {
    #[serde(default)]
    pub msg: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SetSettingArgs {
    pub key: String,
    #[serde(default)]
    #[ts(type = "unknown")]
    pub value: Value,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SetSnippetEnabledArgs {
    pub id: String,
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveAttachmentArgs {
    pub name: String,
    pub data: Vec<u8>,
    #[serde(default)]
    pub note_path: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CopyAttachmentFromPathArgs {
    pub source_path: String,
    #[serde(default)]
    pub note_path: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PlanObsidianImportArgs {
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ApplyObsidianImportArgs {
    #[serde(default)]
    #[ts(type = "number")]
    pub expected_generation: u64,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct ExpectedGenerationArgs {
    #[serde(default)]
    #[ts(type = "number")]
    pub expected_generation: u64,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RunPluginCommandArgs {
    pub command_id: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct DispatchPluginEventArgs {
    pub event: String,
    #[serde(default)]
    pub payload: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PluginUiPromptResultArgs {
    pub prompt_id: WireU64,
    #[serde(default)]
    pub value: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct MaterializePasteAssetsArgs {
    #[serde(default)]
    pub note_path: Option<String>,
    #[serde(default)]
    pub assets: Vec<crate::commands::paste::MaterializeAsset>,
}

fn default_paste_extension() -> String {
    "html".to_string()
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct MaterializePasteArtifactArgs {
    #[serde(default)]
    pub note_path: Option<String>,
    #[serde(default = "default_paste_extension")]
    pub extension: String,
    #[serde(default)]
    pub content: String,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct PasteArtifactResult {
    pub path: String,
    pub name: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct NormalizePasteArgs {
    #[serde(default)]
    pub html: Option<String>,
    #[serde(default)]
    pub plain: String,
    #[serde(default)]
    pub source_url: Option<String>,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub enum PasteLane {
    #[serde(rename = "markdown")]
    Markdown,
    #[serde(rename = "inlineHtml")]
    InlineHtml,
    #[serde(rename = "svgAsset")]
    SvgAsset,
    #[serde(rename = "widgetAsset")]
    WidgetAsset,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct PasteArtifact {
    #[ts(type = "\"svg\" | \"html\"")]
    pub extension: String,
    pub content: String,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct PasteAsset {
    pub url: String,
    pub alt: Option<String>,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct PasteIsland {
    #[ts(type = "\"svg\" | \"html\"")]
    pub extension: String,
    pub content: String,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct NormalizePasteResult {
    pub markdown: String,
    pub lane: PasteLane,
    pub artifact: Option<PasteArtifact>,
    pub assets: Vec<PasteAsset>,
    pub islands: Vec<PasteIsland>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct CreateBaseItemArgs {
    pub path: String,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub view: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PatchBaseArgs {
    pub path: String,
    pub patch: basalt_bases::BaseConfigPatch,
    #[serde(default, deserialize_with = "deserialize_some")]
    #[ts(optional)]
    pub expected_rev: Option<Option<String>>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RunBaseArgs {
    pub path: String,
    #[ts(optional = nullable)]
    #[serde(default)]
    pub view: Option<String>,
    #[serde(default)]
    pub page: Option<usize>,
    #[serde(default)]
    pub page_size: Option<usize>,
    #[serde(default)]
    pub search: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct TagRenameArgs {
    pub old_tag: String,
    pub new_tag: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct TagDeleteArgs {
    pub tag: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct TagNotesArgs {
    pub tag: String,
    /// Group rows browse the tag and its children; leaf rows browse exactly.
    #[serde(default)]
    pub include_descendants: bool,
}

#[cfg(test)]
mod export_bindings {
    use ts_rs::TS;

    /// `cargo test -p basalt-napi export_bindings` refreshes the generated TS.
    #[test]
    fn export_ts_bindings() {
        let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/platform/src/generated/types");
        std::fs::create_dir_all(&out).unwrap();
        for (name, body) in [
            (
                "VaultChange.ts",
                basalt_types::VaultChange::export_to_string().unwrap(),
            ),
            (
                "VaultChangeBatch.ts",
                basalt_types::VaultChangeBatch::export_to_string().unwrap(),
            ),
            (
                "VaultChangeKind.ts",
                basalt_types::VaultChangeKind::export_to_string().unwrap(),
            ),
            (
                "VaultChangeOrigin.ts",
                basalt_types::VaultChangeOrigin::export_to_string().unwrap(),
            ),
        ] {
            std::fs::write(out.join(name), body).unwrap();
        }
        let generated_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../packages/platform/src/generated");
        crate::ipc::contract::emit_core_contract(
            crate::ipc::manifest::ENDPOINTS,
            crate::ipc::manifest::BULK_ENDPOINTS,
            &generated_dir,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snake_case_is_the_wire_casing() {
        let args: LineArgs = parse(serde_json::json!({ "path": "a.md", "line_number": 4 })).unwrap();
        assert_eq!(args.path, "a.md");
        assert_eq!(args.line_number, 4);
    }

    #[test]
    fn a_renamed_field_is_an_error_not_a_default() {
        let error = parse::<PathArgs>(serde_json::json!({ "file": "a.md" })).unwrap_err();
        assert!(error.to_string().contains("path"), "{error}");
    }

    #[test]
    fn unknown_fields_are_rejected() {
        let error =
            parse::<PrefixArgs>(serde_json::json!({ "prefix": "a", "extra": 1 })).unwrap_err();
        assert!(error.to_string().contains("extra"), "{error}");
    }

    #[test]
    fn save_note_with_rev_args_accepts_optional_cas_fields_and_rejects_unknown() {
        let minimal: SaveNoteWithRevArgs =
            parse(serde_json::json!({ "path": "a.md", "content": "hi" })).unwrap();
        assert_eq!(minimal.path, "a.md");
        assert_eq!(minimal.content, "hi");
        assert_eq!(minimal.expected_rev, None);
        assert_eq!(minimal.force, None);

        let full: SaveNoteWithRevArgs = parse(serde_json::json!({
            "path": "a.md",
            "content": "hi",
            "expected_rev": "abc123",
            "force": true
        }))
        .unwrap();
        assert_eq!(full.expected_rev.as_deref(), Some("abc123"));
        assert_eq!(full.force, Some(true));

        let nullable: SaveNoteWithRevArgs = parse(serde_json::json!({
            "path": "a.md",
            "content": "hi",
            "expected_rev": null,
            "force": null
        }))
        .unwrap();
        assert_eq!(nullable.expected_rev, None);
        assert_eq!(nullable.force, None);

        let err = parse::<SaveNoteWithRevArgs>(serde_json::json!({
            "path": "a.md",
            "content": "hi",
            "unknown": 1
        }))
        .unwrap_err();
        assert!(err.to_string().contains("unknown"), "{err}");
    }

    #[test]
    fn document_save_args_parse_three_state_expected_rev() {
        let blind: SaveCanvasArgs =
            parse(serde_json::json!({ "path": "a.canvas", "content": "{}" })).unwrap();
        assert_eq!(ExpectedRev::from_wire(&blind.expected_rev), ExpectedRev::Blind);

        let absent: SaveCanvasArgs = parse(serde_json::json!({
            "path": "a.canvas", "content": "{}", "expected_rev": null
        }))
        .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&absent.expected_rev),
            ExpectedRev::Absent
        );

        let rev: SaveCanvasArgs = parse(serde_json::json!({
            "path": "a.canvas", "content": "{}", "expected_rev": "abc123", "force": false
        }))
        .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&rev.expected_rev),
            ExpectedRev::Rev("abc123".to_string())
        );
        assert_eq!(rev.force, Some(false));

        let drawing: SaveDrawingArgs =
            parse(serde_json::json!({ "path": "a.excalidraw.md", "data_json": "{}" }))
                .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&drawing.expected_rev),
            ExpectedRev::Blind
        );

        let calendar_blind: SaveCalendarArgs = parse(serde_json::json!({
            "path": "a.md",
            "model": {
                "frontmatter": "---\ncalendar-plugin: calendar\n---\n",
                "events": [],
                "shell_lines": [],
                "prefix": "",
                "suffix": ""
            }
        }))
        .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&calendar_blind.expected_rev),
            ExpectedRev::Blind
        );

        let calendar_absent: SaveCalendarArgs = parse(serde_json::json!({
            "path": "a.md",
            "expected_rev": null,
            "model": {
                "frontmatter": "---\ncalendar-plugin: calendar\n---\n",
                "events": [],
                "shell_lines": [],
                "prefix": "",
                "suffix": ""
            }
        }))
        .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&calendar_absent.expected_rev),
            ExpectedRev::Absent
        );

        let base_blind: SaveBaseArgs =
            parse(serde_json::json!({ "path": "a.base", "content": "views: []\n" })).unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&base_blind.expected_rev),
            ExpectedRev::Blind
        );

        let base_patch: PatchBaseArgs = parse(serde_json::json!({
            "path": "a.base", "patch": {}, "expected_rev": "abc123"
        }))
        .unwrap();
        assert_eq!(
            ExpectedRev::from_wire(&base_patch.expected_rev),
            ExpectedRev::Rev("abc123".to_string())
        );

        let err = parse::<SaveCanvasArgs>(serde_json::json!({
            "path": "a.canvas", "content": "{}", "unknown": 1
        }))
        .unwrap_err();
        assert!(err.to_string().contains("unknown"), "{err}");
    }
}
