use serde_json::Value;
use std::path::Path;

/// Recursively normalizes string paths inside workspace JSON to be vault-relative
/// with forward slashes if they are absolute paths within `vault_path`.
pub fn normalize_workspace_paths(vault_path: &Path, value: &mut Value) {
    match value {
        Value::String(s) => {
            let path = Path::new(s.as_str());
            if path.is_absolute() {
                if let Ok(rel) = path.strip_prefix(vault_path) {
                    let rel_str = rel.to_string_lossy().replace('\\', "/");
                    *s = rel_str.trim_start_matches('/').to_string();
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                normalize_workspace_paths(vault_path, item);
            }
        }
        Value::Object(map) => {
            for (_, v) in map {
                normalize_workspace_paths(vault_path, v);
            }
        }
        _ => {}
    }
}
