use std::collections::HashSet;

use serde_json::Value;

/// Extract non-empty text values from active (non-deleted) text elements in an Excalidraw JSON payload.
pub fn extract_text_elements_from_json(data_json: &str) -> Vec<String> {
    let Ok(val) = serde_json::from_str::<Value>(data_json) else {
        return Vec::new();
    };

    let Some(elements) = val.get("elements").and_then(|e| e.as_array()) else {
        return Vec::new();
    };

    let mut result = Vec::new();
    let mut seen = HashSet::new();

    for elem in elements {
        let is_deleted = elem
            .get("isDeleted")
            .and_then(|d| d.as_bool())
            .unwrap_or(false);
        if is_deleted {
            continue;
        }

        if let Some(text_str) = elem.get("text").and_then(|t| t.as_str()) {
            for line in text_str.lines() {
                let trimmed = line.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                    result.push(trimmed.to_string());
                }
            }
        }
    }

    result
}
