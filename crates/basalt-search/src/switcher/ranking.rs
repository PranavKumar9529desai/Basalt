use super::types::Candidate;

pub const EXACT_MATCH_SCORE: u32 = 100_000;
pub const PREFIX_MATCH_SCORE: u32 = 50_000;
pub const WORD_BOUNDARY_SUBSTRING_SCORE: u32 = 30_000;
pub const CONTIGUOUS_SUBSTRING_SCORE: u32 = 20_000;
pub const ACRONYM_MATCH_SCORE: u32 = 15_000;

/// Checks if byte_idx in `s` is at a word boundary (start of string, after delimiter,
/// or camelCase uppercase following lowercase).
pub fn is_word_boundary(s: &str, byte_idx: usize) -> bool {
    if byte_idx == 0 {
        return true;
    }
    let prev_bytes = &s[..byte_idx];
    let curr_bytes = &s[byte_idx..];
    let prev_char = match prev_bytes.chars().next_back() {
        Some(c) => c,
        None => return true,
    };
    let curr_char = match curr_bytes.chars().next() {
        Some(c) => c,
        None => return false,
    };

    // Delimiters: space, dash, underscore, slash, dot, colon, etc.
    if prev_char.is_whitespace()
        || prev_char == '-'
        || prev_char == '_'
        || prev_char == '/'
        || prev_char == '\\'
        || prev_char == '.'
        || prev_char == ':'
        || prev_char == '('
        || prev_char == '['
        || prev_char == '{'
    {
        return true;
    }

    // camelCase / PascalCase boundary: lower followed by upper
    if prev_char.is_lowercase() && curr_char.is_uppercase() {
        return true;
    }

    false
}

/// Evaluates high-tier non-fuzzy matches: Exact, Prefix, Substring, and Acronym.
/// Returns (score, byte_indices) if a structural match is found.
pub fn score_structural_match(
    candidate: &Candidate,
    query: &str,
    query_lower: &str,
) -> Option<(u32, Vec<u32>)> {
    if query_lower.is_empty() {
        return None;
    }

    let is_path_query = query_lower.contains('/') || query_lower.contains('\\');
    let target = if is_path_query {
        &candidate.path
    } else {
        &candidate.title
    };
    let target_lower = if is_path_query {
        &candidate.path_lower
    } else {
        &candidate.title_lower
    };

    // 1. Tier 1: Exact match
    if target_lower == query_lower {
        let mut score = EXACT_MATCH_SCORE;
        if target == query {
            score += 1_000; // Case match bonus
        }
        let byte_indices = byte_range_indices(target, 0, target.len());
        return Some((score, byte_indices));
    }

    // 2. Tier 2: Prefix match
    if target_lower.starts_with(query_lower) {
        let mut score = PREFIX_MATCH_SCORE;
        let len_diff = (target.len().saturating_sub(query.len())).min(100) as u32;
        score += (100 - len_diff) * 20;
        if target.starts_with(query) {
            score += 500;
        }
        // Match query byte length in target
        let match_end = byte_offset_for_char_count(target, query.chars().count());
        let byte_indices = byte_range_indices(target, 0, match_end);
        return Some((score, byte_indices));
    }

    // 3. Tier 3 & 4: Contiguous Substring match
    if let Some(start_byte) = target_lower.find(query_lower) {
        let is_boundary = is_word_boundary(target, start_byte);
        let base_score = if is_boundary {
            WORD_BOUNDARY_SUBSTRING_SCORE
        } else {
            CONTIGUOUS_SUBSTRING_SCORE
        };

        let start_pos_bonus = (50_u32.saturating_sub(start_byte.min(50) as u32))
            * (if is_boundary { 20 } else { 10 });
        let len_diff = (target.len().saturating_sub(query.len())).min(100) as u32;
        let len_bonus = (100 - len_diff) * (if is_boundary { 10 } else { 5 });

        let mut score = base_score + start_pos_bonus + len_bonus;
        if &target[start_byte..start_byte + query.len()] == query {
            score += 200; // Case match bonus
        }

        let match_end = start_byte + query.len();
        let byte_indices = byte_range_indices(target, start_byte, match_end);
        return Some((score, byte_indices));
    }

    // 4. Tier 5: Acronym / Word-Initial match (e.g. "dn" for "Daily Notes")
    if let Some(acronym_indices) = match_acronym(target, query_lower) {
        let len_diff = target.len().min(100) as u32;
        let score = ACRONYM_MATCH_SCORE + (100 - len_diff) * 10;
        return Some((score, acronym_indices));
    }

    None
}

/// Matches query characters against the initials of words in `target`.
fn match_acronym(target: &str, query_lower: &str) -> Option<Vec<u32>> {
    let query_chars: Vec<char> = query_lower.chars().collect();
    if query_chars.len() < 2 {
        return None;
    }

    let mut matched_indices = Vec::with_capacity(query_chars.len());
    let mut q_idx = 0;

    for (byte_idx, c) in target.char_indices() {
        if is_word_boundary(target, byte_idx) {
            let c_lower = c.to_lowercase().next().unwrap_or(c);
            if c_lower == query_chars[q_idx] {
                matched_indices.push(byte_idx as u32);
                q_idx += 1;
                if q_idx == query_chars.len() {
                    return Some(matched_indices);
                }
            }
        }
    }

    None
}

/// Applies dispersion and distance penalties to raw Nucleo fuzzy scores.
/// Heavily penalizes matches where letters are scattered far apart in long titles.
pub fn penalize_fuzzy_score(
    raw_score: u32,
    indices: &[u32],
    title: &str,
    query_len_chars: usize,
) -> u32 {
    if indices.is_empty() {
        return 0;
    }

    let first_idx = indices[0];
    let last_idx = *indices.last().unwrap_or(&first_idx);
    let span_bytes = last_idx.saturating_sub(first_idx) + 1;
    let query_bytes = query_len_chars as u32;
    let excess_gap = span_bytes.saturating_sub(query_bytes);

    // Penalties:
    // 1. Gap penalty: -15 per excess byte gap between first and last match
    let gap_penalty = excess_gap * 15;
    // 2. Length penalty: -2 per character in the title
    let title_len_penalty = (title.len() as u32) * 2;
    // 3. Start penalty: -2 per byte from the start of the title
    let start_penalty = first_idx * 2;

    let total_penalty = gap_penalty + title_len_penalty + start_penalty;
    raw_score.saturating_sub(total_penalty)
}

fn byte_offset_for_char_count(s: &str, char_count: usize) -> usize {
    s.char_indices()
        .nth(char_count)
        .map(|(idx, _)| idx)
        .unwrap_or(s.len())
}

fn byte_range_indices(s: &str, start_byte: usize, end_byte: usize) -> Vec<u32> {
    s.char_indices()
        .filter_map(|(byte, _)| {
            if byte >= start_byte && byte < end_byte {
                Some(byte as u32)
            } else {
                None
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_exact_match_highest() {
        let c = Candidate::new("Rust.md".to_string(), "Rust".to_string());
        let (score, indices) = score_structural_match(&c, "rust", "rust").unwrap();
        assert!(score >= EXACT_MATCH_SCORE);
        assert_eq!(indices, vec![0, 1, 2, 3]);
    }

    #[test]
    fn test_prefix_match() {
        let c = Candidate::new("Rustlings.md".to_string(), "Rustlings".to_string());
        let (score, indices) = score_structural_match(&c, "rust", "rust").unwrap();
        assert!(score >= PREFIX_MATCH_SCORE);
        assert!(score < EXACT_MATCH_SCORE);
        assert_eq!(indices, vec![0, 1, 2, 3]);
    }

    #[test]
    fn test_contiguous_substring_beats_scattered() {
        let trust = Candidate::new(
            "Temp/Trust me Bro Benchmarks.com.md".to_string(),
            "Trust me Bro Benchmarks.com".to_string(),
        );
        let (score_trust, indices) = score_structural_match(&trust, "rust", "rust").unwrap();
        assert!(score_trust >= CONTIGUOUS_SUBSTRING_SCORE);
        assert_eq!(indices, vec![1, 2, 3, 4]);

        // Scattered match in long title: should have no structural match
        let scattered = Candidate::new(
            "gradient Text color using Tailwind.md".to_string(),
            "gradient Text color using Tailwind".to_string(),
        );
        let structural = score_structural_match(&scattered, "rust", "rust");
        assert!(structural.is_none());

        // Even with raw nucleo score ~150, penalty drops scattered score to 0
        let indices_scattered = vec![18, 24, 25, 30]; // r, u, s, T
        let penalized = penalize_fuzzy_score(150, &indices_scattered, &scattered.title, 4);
        assert!(penalized < score_trust);
        assert_eq!(penalized, 0);
    }

    #[test]
    fn test_acronym_match() {
        let c = Candidate::new("Daily Notes.md".to_string(), "Daily Notes".to_string());
        let (score, indices) = score_structural_match(&c, "dn", "dn").unwrap();
        assert!(score >= ACRONYM_MATCH_SCORE);
        assert_eq!(indices, vec![0, 6]); // 'D' at 0, 'N' at 6
    }
}
