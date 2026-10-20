use std::cell::RefCell;
use std::collections::HashSet;

use basalt_types::{stem_of, FileResult};
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config, Matcher, Utf32Str};

use super::ranking::{penalize_fuzzy_score, score_structural_match};
use super::types::{Candidate, ScoredMatch};

thread_local! {
    static MATCHER: RefCell<Matcher> = RefCell::new({
        let mut config = Config::DEFAULT;
        config.prefer_prefix = true;
        Matcher::new(config)
    });
}

/// In-memory fuzzy file switcher index.
/// Operates entirely in RAM with sub-2ms latency for 25k notes.
pub struct QuickSwitcherIndex {
    candidates: Vec<Candidate>,
    path_set: HashSet<String>,
}

impl QuickSwitcherIndex {
    pub fn new(paths: Vec<String>) -> Self {
        let mut candidates = Vec::with_capacity(paths.len());
        let mut path_set = HashSet::with_capacity(paths.len());

        for p in paths {
            if path_set.insert(p.clone()) {
                let title = stem_of(&p).unwrap_or(&p).to_string();
                candidates.push(Candidate::new(p, title));
            }
        }

        Self {
            candidates,
            path_set,
        }
    }

    pub fn search(&self, query: &str, limit: usize) -> Vec<FileResult> {
        self.search_with_preemption(query, limit, || false)
    }

    pub fn search_with_preemption(
        &self,
        query: &str,
        limit: usize,
        is_superseded: impl Fn() -> bool,
    ) -> Vec<FileResult> {
        if limit == 0 || is_superseded() {
            return Vec::new();
        }

        let q_trimmed = query.trim();
        if q_trimmed.is_empty() {
            return self
                .candidates
                .iter()
                .take(limit)
                .map(|c| FileResult {
                    path: c.path.clone(),
                    title: c.title.clone(),
                    score: 0,
                    indices: Vec::new(),
                })
                .collect();
        }

        let query_lower = q_trimmed.to_lowercase();
        let pattern = Pattern::parse(q_trimmed, CaseMatching::Smart, Normalization::Smart);

        let mut scored_matches: Vec<ScoredMatch> = Vec::with_capacity(limit * 2);
        let mut fuzzy_candidates: Vec<(u32, usize)> = Vec::new();
        let mut char_buf = Vec::new();

        MATCHER.with(|matcher_cell| {
            let mut matcher = matcher_cell.borrow_mut();

            // Pass 1: Scan candidates with sequence preemption
            for (idx, candidate) in self.candidates.iter().enumerate() {
                if (idx & 0xFF) == 0 && is_superseded() {
                    return Vec::new();
                }

                // Check high-priority structural match (Exact, Prefix, Substring, Acronym)
                if let Some((score, indices)) =
                    score_structural_match(candidate, q_trimmed, &query_lower)
                {
                    scored_matches.push(ScoredMatch {
                        path: candidate.path.clone(),
                        title: candidate.title.clone(),
                        score,
                        indices,
                    });
                    continue;
                }

                // Fall back to Nucleo fuzzy alignment
                let haystack = if candidate.title.is_ascii() {
                    Utf32Str::Ascii(candidate.title.as_bytes())
                } else {
                    Utf32Str::new(candidate.title.as_str(), &mut char_buf)
                };

                if let Some(score) = pattern.score(haystack, &mut matcher) {
                    fuzzy_candidates.push((score, idx));
                }
            }

            if is_superseded() {
                return Vec::new();
            }

            // If structural matches satisfy the requested limit, sort and return immediately
            if scored_matches.len() >= limit {
                scored_matches.sort_unstable_by_key(|m| std::cmp::Reverse(m.score));
                scored_matches.truncate(limit);
                return scored_matches
                    .into_iter()
                    .map(ScoredMatch::into_file_result)
                    .collect();
            }

            // Pass 2: Fill remaining slots with penalized fuzzy matches
            let remaining_slots = limit - scored_matches.len();
            if !fuzzy_candidates.is_empty() {
                // Select top K fuzzy candidates
                if fuzzy_candidates.len() > remaining_slots {
                    fuzzy_candidates.select_nth_unstable_by_key(remaining_slots, |a| {
                        (std::cmp::Reverse(a.0), a.1)
                    });
                    fuzzy_candidates.truncate(remaining_slots);
                }
                fuzzy_candidates.sort_unstable_by_key(|a| (std::cmp::Reverse(a.0), a.1));

                let mut match_indices = Vec::new();
                let query_char_count = q_trimmed.chars().count();

                for (raw_score, idx) in fuzzy_candidates {
                    if is_superseded() {
                        return Vec::new();
                    }
                    let candidate = &self.candidates[idx];
                    match_indices.clear();

                    let haystack = if candidate.title.is_ascii() {
                        Utf32Str::Ascii(candidate.title.as_bytes())
                    } else {
                        Utf32Str::new(candidate.title.as_str(), &mut char_buf)
                    };

                    let byte_indices =
                        if pattern.indices(haystack, &mut matcher, &mut match_indices).is_some() {
                            match_indices.sort_unstable();
                            match_indices.dedup();
                            if candidate.title.is_ascii() {
                                match_indices.clone()
                            } else {
                                let char_to_byte: Vec<u32> = candidate
                                    .title
                                    .char_indices()
                                    .map(|(b, _)| b as u32)
                                    .collect();
                                match_indices
                                    .iter()
                                    .filter_map(|&i| char_to_byte.get(i as usize).copied())
                                    .collect()
                            }
                        } else {
                            Vec::new()
                        };

                    let final_score = penalize_fuzzy_score(
                        raw_score,
                        &byte_indices,
                        &candidate.title,
                        query_char_count,
                    );

                    // Only include fuzzy matches that survived the dispersion penalty
                    if final_score > 0 {
                        scored_matches.push(ScoredMatch {
                            path: candidate.path.clone(),
                            title: candidate.title.clone(),
                            score: final_score,
                            indices: byte_indices,
                        });
                    }
                }
            }

            // Final sort across structural + penalized fuzzy matches
            scored_matches.sort_unstable_by_key(|m| std::cmp::Reverse(m.score));
            scored_matches.truncate(limit);
            scored_matches
                .into_iter()
                .map(ScoredMatch::into_file_result)
                .collect()
        })
    }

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
        self.candidates.push(Candidate::new(path, resolved));
    }

    pub fn remove_item(&mut self, path: &str) {
        if self.path_set.remove(path) {
            self.candidates.retain(|c| c.path != path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rust_query_screenshot_parity() {
        let paths = vec![
            "Rust.md".to_string(),
            "Fleeing/Study Notes/CSS/gradient Text color using Tailwind.md".to_string(),
            "Fleeing/Study Notes/React/Recoil + React + Custom Hooks.md".to_string(),
            "Temp/Trust me Bro Benchmarks.com.md".to_string(),
            "Religous debates.md".to_string(),
            "Fleeing/Vim/How to Create the Split and use them.md".to_string(),
            "DSA/Permutation in String.md".to_string(),
        ];

        let index = QuickSwitcherIndex::new(paths);
        let results = index.search("rust", 10);

        assert!(
            results.len() >= 2,
            "Expected at least Rust and Trust me Bro to match"
        );

        // 1. Rust must be #1 (Exact match)
        assert_eq!(results[0].title, "Rust");
        assert_eq!(results[0].indices, vec![0, 1, 2, 3]);

        // 2. Trust me Bro must be #2 (Contiguous substring match)
        assert_eq!(results[1].title, "Trust me Bro Benchmarks.com");
        assert_eq!(results[1].indices, vec![1, 2, 3, 4]);

        // 3. Scattered noise matches must NOT outrank contiguous substring
        let trust_score = results[1].score;
        for r in &results[2..] {
            assert!(
                r.score < trust_score,
                "Candidate '{}' (score {}) should not outrank Trust me Bro (score {})",
                r.title,
                r.score,
                trust_score
            );
        }
    }

    #[test]
    fn test_prefix_beats_middle_substring() {
        let paths = vec![
            "Trust.md".to_string(),
            "Rust Book.md".to_string(),
            "Rust.md".to_string(),
        ];
        let index = QuickSwitcherIndex::new(paths);
        let results = index.search("rust", 5);

        assert_eq!(results[0].title, "Rust"); // Exact
        assert_eq!(results[1].title, "Rust Book"); // Prefix
        assert_eq!(results[2].title, "Trust"); // Substring inside word
    }

    #[test]
    fn test_acronym_search() {
        let paths = vec![
            "Daily Notes.md".to_string(),
            "Quick Switcher.md".to_string(),
            "Random Note.md".to_string(),
        ];
        let index = QuickSwitcherIndex::new(paths);
        let results = index.search("dn", 5);

        assert!(!results.is_empty());
        assert_eq!(results[0].title, "Daily Notes");
        assert_eq!(results[0].indices, vec![0, 6]);
    }

    #[test]
    fn test_empty_query_returns_top_items() {
        let paths = vec!["a.md".to_string(), "b.md".to_string()];
        let index = QuickSwitcherIndex::new(paths);
        let results = index.search("", 5);
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].score, 0);
        assert!(results[0].indices.is_empty());
    }

    #[test]
    fn test_add_and_remove_item() {
        let mut index = QuickSwitcherIndex::new(vec!["a.md".to_string()]);
        index.add_item("b.md".to_string(), "Beta".to_string());
        let results = index.search("beta", 5);
        assert_eq!(results[0].title, "Beta");

        index.remove_item("b.md");
        let results = index.search("beta", 5);
        assert!(results.is_empty());
    }
}
