use std::borrow::Cow;
use std::collections::HashSet;

use serde::Deserialize;

#[derive(Deserialize)]
struct ExcalidrawProbe<'a> {
    #[serde(borrow)]
    elements: Option<Vec<ExcalidrawElementProbe<'a>>>,
}

#[derive(Deserialize)]
struct ExcalidrawElementProbe<'a> {
    #[serde(borrow)]
    text: Option<Cow<'a, str>>,
    #[serde(default)]
    #[serde(rename = "isDeleted")]
    is_deleted: bool,
}

/// Extract non-empty text values from active (non-deleted) text elements in an Excalidraw JSON payload.
pub fn extract_text_elements_from_json(data_json: &str) -> Vec<String> {
    let Ok(probe) = serde_json::from_str::<ExcalidrawProbe>(data_json) else {
        return Vec::new();
    };

    let Some(elements) = probe.elements else {
        return Vec::new();
    };

    let mut result = Vec::new();
    let mut seen = HashSet::new();

    for elem in elements {
        if elem.is_deleted {
            continue;
        }

        if let Some(text_str) = elem.text {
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
