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

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct SuccessResult {
    pub success: bool,
}

#[derive(Debug, serde::Serialize, ts_rs::TS)]
pub struct CountResult {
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

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveKanbanArgs {
    pub path: String,
    pub board: basalt_kanban::KanbanBoard,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveCalendarArgs {
    pub path: String,
    pub model: basalt_calendar::CalendarModel,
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

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SaveWorkspaceSnapshotArgs {
    pub snapshot: basalt_types::WorkspaceSnapshot,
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
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = WireU64;

            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a non-negative integer or decimal string")
            }

            fn visit_u64<E: serde::de::Error>(self, v: u64) -> Result<Self::Value, E> {
                Ok(WireU64(v))
            }

            fn visit_i64<E: serde::de::Error>(self, v: i64) -> Result<Self::Value, E> {
                u64::try_from(v).map(WireU64).map_err(|_| E::custom("negative u64"))
            }

            fn visit_f64<E: serde::de::Error>(self, v: f64) -> Result<Self::Value, E> {
                if v >= 0.0 && v.fract() == 0.0 && (v as u64) as f64 == v {
                    Ok(WireU64(v as u64))
                } else {
                    Err(E::custom("non-integral float for WireU64"))
                }
            }

            fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
                v.parse::<u64>()
                    .map(WireU64)
                    .map_err(|_| E::custom("invalid decimal u64 string"))
            }
        }
        deserializer.deserialize_any(Visitor)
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
pub struct PathsArgs {
    #[serde(default)]
    pub paths: Vec<String>,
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
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct SearchFilesArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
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
pub struct SaveFileMementoArgs {
    pub path: String,
    #[serde(default)]
    #[ts(type = "unknown")]
    pub memento: Value,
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
    #[serde(default)]
    pub rgba: Option<crate::commands::assets::save::RgbaSize>,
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
    #[serde(default)]
    pub view: Option<String>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct PatchBaseArgs {
    pub path: String,
    pub patch: basalt_bases::BaseConfigPatch,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(deny_unknown_fields)]
pub struct RunBaseArgs {
    pub path: String,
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
    use super::*;
    use ts_rs::TS;

    /// `cargo test -p basalt-napi export_bindings` refreshes the generated TS.
    #[test]
    fn export_ts_bindings() {
        SearchContentArgs::export().unwrap();
        SearchFilesArgs::export().unwrap();
        PathArgs::export().unwrap();
        PrefixArgs::export().unwrap();
        SuggestArgs::export().unwrap();
        LineArgs::export().unwrap();
        ToggleTaskArgs::export().unwrap();
        TagRenameArgs::export().unwrap();
        TagDeleteArgs::export().unwrap();
        TagNotesArgs::export().unwrap();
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
}
