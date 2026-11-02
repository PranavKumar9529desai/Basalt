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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchContentArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
    /// Reserved for scoped search; accepted so the field is not a wire error.
    #[serde(default)]
    pub options: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SearchFilesArgs {
    #[serde(default)]
    pub query: String,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PathArgs {
    pub path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrefixArgs {
    #[serde(default)]
    pub prefix: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineArgs {
    pub path: String,
    pub line_number: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TagRenameArgs {
    pub old_tag: String,
    pub new_tag: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TagDeleteArgs {
    pub tag: String,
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
