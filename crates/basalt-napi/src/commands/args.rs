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

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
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
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct SearchFilesArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct PathArgs {
    pub path: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct PrefixArgs {
    #[serde(default)]
    pub prefix: String,
}

/// Unified suggestion query: one endpoint for the quick switcher, `[[…]]`
/// completion, and the canvas pickers.
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct SuggestArgs {
    #[serde(default)]
    pub query: String,
    #[serde(default)]
    pub limit: Option<usize>,
    /// `"link"` (default) or `"open"`. Anything else is treated as `"link"`.
    #[serde(default)]
    pub mode: Option<String>,
}

/// Link autocomplete payload. `include_folders` is part of the command's
/// signature (`autocomplete_links(prefix, include_folders, state)`); omitting it
/// from the wire contract made every editor request that sent it a hard
/// `unknown field` error, which the renderer swallowed into "no suggestions".
#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct LinkAutocompleteArgs {
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub include_folders: Option<bool>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct LineArgs {
    pub path: String,
    pub line_number: usize,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct TagRenameArgs {
    pub old_tag: String,
    pub new_tag: String,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../../packages/platform/src/generated/types/")]
pub struct TagDeleteArgs {
    pub tag: String,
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
        LinkAutocompleteArgs::export().unwrap();
        SuggestArgs::export().unwrap();
        LineArgs::export().unwrap();
        TagRenameArgs::export().unwrap();
        TagDeleteArgs::export().unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camel_case_is_the_wire_casing() {
        let args: LineArgs =
            parse(serde_json::json!({ "path": "a.md", "lineNumber": 4 })).unwrap();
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
