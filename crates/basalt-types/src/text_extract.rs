//! Trim + dedupe helper shared by scene-text indexers (`basalt-canvas`,
//! `basalt-drawing`). One home per §12.6/§12.8 — never copy-paste it.

use std::collections::HashSet;

/// Push `trimmed` once: a single `HashSet::insert` both hashes and reports
/// first sight, so one allocation feeds both `seen` and `result`.
pub fn push_unique_text(result: &mut Vec<String>, seen: &mut HashSet<String>, trimmed: &str) {
    if !trimmed.is_empty() {
        let owned = trimmed.to_string();
        if seen.insert(owned.clone()) {
            result.push(owned);
        }
    }
}
