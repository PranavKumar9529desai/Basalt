use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};
use std::collections::HashSet;

use basalt_types::{stem_of, FileResult};

thread_local! {
    static MATCHER: std::cell::RefCell<Matcher> =
        std::cell::RefCell::new(Matcher::new(Config::DEFAULT));
}

/// Scores vault file paths against a query using nucleo's Smith-Waterman
/// fuzzy algorithm — the same engine used by the Helix editor.
/// Operates entirely in RAM on the paths already held in the vault arena.
pub struct NucleoScorer {
    /// Each item is (vault-relative path, title) — title is the filename stem.
    items: Vec<(String, String)>,
    /// O(1) membership check for canonical vault-relative paths.
    path_set: HashSet<String>,
}

impl NucleoScorer {
    /// Create a scorer from canonical vault-relative paths.
    /// Titles are derived automatically as the filename stem.
    pub fn new(paths: Vec<String>) -> Self {
        let items = paths
            .iter()
            .map(|p| {
                let title = stem_of(p).unwrap_or(p).to_string();
                (p.clone(), title)
            })
            .collect();
        let path_set: HashSet<String> = paths.into_iter().collect();
        Self {
            items,
            path_set,
        }
    }

    /// Score all items against `query` and return top `limit` results with their
    /// canonical vault-relative paths. Scores use the title (filename stem).
    /// An empty query returns the first `limit` items with score 0.
    ///
    /// Implements ADR-035 Two-Stage Scoring:
    /// - Stage 1 (Score Only): Evaluates candidates with `pattern.score`,
    ///   requiring zero heap allocations.
    /// - Bounded Top-K: Selects top `limit` elements in O(N) using
    ///   `select_nth_unstable_by_key`, avoiding full vector sort.
    /// - Stage 2 (Highlight Top `limit` Only): Only computes match indices
    ///   for the top `limit` items using reusable scratch buffers, with an
    ///   ASCII fast-path.
    pub fn search(&self, query: &str, limit: usize) -> Vec<FileResult> {
        self.search_with_preemption(query, limit, || false)
    }

    /// Search with cooperative preemption checking (`is_superseded`).
    /// If a newer search query has started, candidate scoring aborts early.
    pub fn search_with_preemption(
        &self,
        query: &str,
        limit: usize,
        is_superseded: impl Fn() -> bool,
    ) -> Vec<FileResult> {
        if limit == 0 || is_superseded() {
            return Vec::new();
        }

        if query.is_empty() {
            return self
                .items
                .iter()
                .take(limit)
                .map(|(path, title)| FileResult {
                    path: path.clone(),
                    title: title.clone(),
                    score: 0,
                    indices: Vec::new(),
                })
                .collect();
        }

        let pattern = Pattern::parse(query, CaseMatching::Smart, Normalization::Smart);
        let mut char_buf = Vec::new();
        let mut scored = Vec::with_capacity(self.items.len().min(1024));
        let mut match_indices = Vec::new();

        MATCHER.with(|matcher_cell| {
            let mut matcher = matcher_cell.borrow_mut();
            if !score_candidates(
                &self.items,
                &pattern,
                &mut matcher,
                &mut char_buf,
                &mut scored,
                &is_superseded,
            ) || scored.is_empty()
            {
                return Vec::new();
            }

            select_top_k(&mut scored, limit);

            compute_highlights(
                &self.items,
                &scored,
                &pattern,
                &mut matcher,
                &mut char_buf,
                &mut match_indices,
                &is_superseded,
            )
            .unwrap_or_default()
        })
    }

    /// Add a canonical vault-relative path with a title (falls back to its stem if empty).
    /// No-op if the path is already present.
    pub fn add_item(&mut self, path: String, title: String) {
        if self.path_set.contains(&path) {
            return;
        }
        let resolved = if title.is_empty() {
            stem_of(&path).unwrap_or(&path).to_string()
        } else {
            title
        };
        self.path_set.insert(path.clone());
        self.items.push((path, resolved));
    }

    /// Remove a canonical vault-relative path. No-op if it is not present.
    pub fn remove_item(&mut self, path: &str) {
        if self.path_set.remove(path) {
            self.items.retain(|(p, _)| p != path);
        }
    }
}

/// Stage 1: score-only candidate pass with cooperative sequence preemption (zero allocations).
fn score_candidates(
    items: &[(String, String)],
    pattern: &Pattern,
    matcher: &mut Matcher,
    char_buf: &mut Vec<char>,
    scored: &mut Vec<(u32, usize)>,
    is_superseded: &impl Fn() -> bool,
) -> bool {
    for (idx, (_, title)) in items.iter().enumerate() {
        if (idx & 0xFF) == 0 && is_superseded() {
            return false;
        }
        let haystack = if title.is_ascii() {
            Utf32Str::Ascii(title.as_bytes())
        } else {
            Utf32Str::new(title.as_str(), char_buf)
        };
        if let Some(score) = pattern.score(haystack, matcher) {
            scored.push((score, idx));
        }
    }
    !is_superseded()
}

/// Bounded Top-K: O(N) selection when candidate count exceeds limit.
fn select_top_k(scored: &mut Vec<(u32, usize)>, limit: usize) {
    if scored.len() > limit {
        scored.select_nth_unstable_by_key(limit, |a| (std::cmp::Reverse(a.0), a.1));
        scored.truncate(limit);
    }
    scored.sort_unstable_by_key(|a| (std::cmp::Reverse(a.0), a.1));
}

/// Stage 2: compute highlight indices only for the top `limit` candidates.
fn compute_highlights(
    items: &[(String, String)],
    scored: &[(u32, usize)],
    pattern: &Pattern,
    matcher: &mut Matcher,
    char_buf: &mut Vec<char>,
    match_indices: &mut Vec<u32>,
    is_superseded: &impl Fn() -> bool,
) -> Option<Vec<FileResult>> {
    let mut results = Vec::with_capacity(scored.len());
    for &(score, idx) in scored {
        if is_superseded() {
            return None;
        }
        let (path, title) = &items[idx];
        match_indices.clear();
        let haystack = if title.is_ascii() {
            Utf32Str::Ascii(title.as_bytes())
        } else {
            Utf32Str::new(title.as_str(), char_buf)
        };
        let byte_indices = if pattern.indices(haystack, matcher, match_indices).is_some() {
            match_indices.sort_unstable();
            match_indices.dedup();
            if title.is_ascii() {
                match_indices.clone()
            } else {
                let char_to_byte: Vec<u32> =
                    title.char_indices().map(|(byte, _)| byte as u32).collect();
                match_indices
                    .iter()
                    .filter_map(|&i| char_to_byte.get(i as usize).copied())
                    .collect()
            }
        } else {
            Vec::new()
        };

        results.push(FileResult {
            path: path.clone(),
            title: title.clone(),
            score,
            indices: byte_indices,
        });
    }
    Some(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_fuzzy_match_finds_best() {
        let paths = vec![
            "rust-notes/borrow-checker.md".to_string(),
            "daily/2026-04-01.md".to_string(),
            "projects/basalt.md".to_string(),
        ];
        let scorer = NucleoScorer::new(paths);
        let results = scorer.search("borrow", 5);
        assert!(!results.is_empty());
        assert!(results[0].path.contains("borrow-checker"));
    }

    #[test]
    fn test_empty_query_returns_top_items() {
        let paths = vec!["a.md".to_string(), "b.md".to_string()];
        let scorer = NucleoScorer::new(paths);
        let results = scorer.search("", 5);
        assert_eq!(results.len(), 2);
        assert!(results.iter().all(|r| r.indices.is_empty()));
    }

    #[test]
    fn test_add_and_remove_item() {
        let mut scorer = NucleoScorer::new(vec!["a.md".to_string()]);
        scorer.add_item("b.md".to_string(), "b".to_string());
        let results = scorer.search("b", 5);
        assert!(results.iter().any(|r| r.path == "b.md"));

        scorer.remove_item("b.md");
        let results = scorer.search("b", 5);
        assert!(!results.iter().any(|r| r.path == "b.md"));
    }

    #[test]
    fn test_add_item_uses_provided_title() {
        let mut scorer = NucleoScorer::new(vec![]);
        scorer.add_item("my-note.md".to_string(), "Custom Title".to_string());
        let results = scorer.search("custom", 5);
        assert!(results.iter().any(|r| r.title == "Custom Title"));
    }
    #[test]
    fn test_indices_reconstruct_query_chars() {
        let paths = vec![
            "rust-notes/borrow-checker.md".to_string(),
            "daily/2026-04-01.md".to_string(),
            "projects/basalt.md".to_string(),
        ];
        let scorer = NucleoScorer::new(paths);

        // Consecutive prefix run — optimal alignment lands on chars 0..6.
        let results = scorer.search("borrow", 5);
        let first = &results[0];
        assert_eq!(first.title, "borrow-checker");
        assert!(first.indices.windows(2).all(|w| w[0] < w[1]));
        let matched: String = first
            .indices
            .iter()
            .map(|&b| first.title.as_bytes()[b as usize] as char)
            .collect();
        assert_eq!(matched, "borrow");

        // Non-contiguous subsequences — byte offsets spell the query in order.
        for q in ["owch", "rr", "bcr"] {
            let results = scorer.search(q, 3);
            let r = &results[0];
            let matched: String = r
                .indices
                .iter()
                .map(|&b| r.title.as_bytes()[b as usize] as char)
                .collect();
            assert_eq!(matched, q, "indices should spell '{q}'");
        }
    }

    #[test]
    fn test_zero_limit_returns_empty() {
        let paths = vec!["note.md".to_string()];
        let scorer = NucleoScorer::new(paths);
        assert!(scorer.search("note", 0).is_empty());
        assert!(scorer.search("", 0).is_empty());
    }

    #[test]
    fn test_bounded_top_k_selection() {
        let paths: Vec<String> = (0..100).map(|i| format!("item_{i:03}.md")).collect();
        let scorer = NucleoScorer::new(paths);
        let results = scorer.search("item_05", 5);
        assert!(!results.is_empty());
        assert!(results.len() <= 5);
        // Scores should be sorted descending.
        for window in results.windows(2) {
            assert!(window[0].score >= window[1].score);
        }
        assert_eq!(results[0].title, "item_050");
    }

    #[test]
    fn test_non_ascii_indices_correctness() {
        let paths = vec!["café-notes.md".to_string(), "resume.md".to_string()];
        let scorer = NucleoScorer::new(paths);
        let results = scorer.search("notes", 5);
        assert_eq!(results[0].title, "café-notes");
        // "café-notes": 'c' (0), 'a' (1), 'f' (2), 'é' (3..5, 2 bytes), '-' (5), 'n' (6)
        // Match for "notes" starts at byte 6.
        assert_eq!(results[0].indices, vec![6, 7, 8, 9, 10]);
    }

    #[test]
    fn test_preemption_aborts_search() {
        let paths = vec!["alpha.md".to_string(), "beta.md".to_string()];
        let scorer = NucleoScorer::new(paths);
        // If superseded initially or during scan, returns empty results
        let results = scorer.search_with_preemption("alpha", 5, || true);
        assert!(results.is_empty());
    }

    #[test]
    fn test_concurrent_searches_across_threads() {
        use std::sync::Arc;
        let paths = vec![
            "alpha.md".to_string(),
            "beta.md".to_string(),
            "gamma.md".to_string(),
        ];
        let scorer = Arc::new(NucleoScorer::new(paths));
        let mut handles = Vec::new();

        for i in 0..8 {
            let sc = Arc::clone(&scorer);
            handles.push(std::thread::spawn(move || {
                let q = if i % 2 == 0 { "alpha" } else { "beta" };
                let res = sc.search(q, 5);
                assert!(!res.is_empty());
            }));
        }

        for h in handles {
            h.join().unwrap();
        }
    }
}
