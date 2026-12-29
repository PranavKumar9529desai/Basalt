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
    let Some(prev_bytes) = s.get(..byte_idx) else {
        return false;
    };
    let Some(curr_bytes) = s.get(byte_idx..) else {
        return false;
    };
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

/// Find a case-insensitive substring and return its **original string** byte
/// range (always char-boundary safe, even when lowercasing changes byte
/// lengths or expands a character).
fn find_ci_range(
    target: &str,
    target_lower: &str,
    query: &str,
    query_lower: &str,
) -> Option<(usize, usize)> {
    if target.is_ascii() && query.is_ascii() {
        let start = target_lower.find(query_lower)?;
        let end = start + query.len();
        return (end <= target.len()).then_some((start, end));
    }
    // Non-ASCII char-wise lower comparison; never slices the original string
    // with a lowercased byte offset (which can land mid-UTF-8 or mid-char).
    if query_lower.is_empty() {
        return Some((0, 0));
    }
    for (start, _) in target.char_indices() {
        let mut expected = query_lower.chars();
        let mut next_expected = expected.next();
        let mut end = None;
        let mut failed = false;
        for (offset, ch) in target[start..].char_indices() {
            for lower_ch in ch.to_lowercase() {
                match next_expected {
                    Some(want) if want == lower_ch => {
                        next_expected = expected.next();
                    }
                    _ => {
                        failed = true;
                        break;
                    }
                }
                if next_expected.is_none() {
                    end = Some(start + offset + ch.len_utf8());
                    break;
                }
            }
            if failed || end.is_some() {
                break;
            }
        }
        if !failed {
            if let Some(end) = end {
                return Some((start, end));
            }
        }
    }
    // Contextual lowercase rules can differ from char-wise expansion; map by
    // char position so offsets remain valid char boundaries.
    let lower_start = target_lower.find(query_lower)?;
    let char_start = target_lower[..lower_start].chars().count();
    let char_end = char_start + query_lower.chars().count();
    let start = byte_offset_for_char_count(target, char_start);
    let end = byte_offset_for_char_count(target, char_end);
    Some((start, end))
}

/// Evaluates high-tier non-fuzzy matches: Exact, Prefix, Substring, and Acronym.
/// `query_chars` is the lowercased query precomputed once per query (no
/// per-note `Vec<char>` allocation for acronym matching).
/// Returns (score, byte_indices) if a structural match is found.
pub fn score_structural_match(
    candidate: &Candidate<'_>,
    query: &str,
    query_lower: &str,
    query_chars: &[char],
) -> Option<(u32, Vec<u32>)> {
    if query_lower.is_empty() {
        return None;
    }

    let is_path_query = query_lower.contains('/') || query_lower.contains('\\');
    let target = if is_path_query {
        candidate.path
    } else {
        candidate.title
    };
    let target_lower = if is_path_query {
        candidate.path_lower
    } else {
        candidate.title_lower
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
        let match_end = if target.is_ascii() && query.is_ascii() {
            query.len().min(target.len())
        } else {
            find_ci_range(target, target_lower, query, query_lower)
                .filter(|(start, _)| *start == 0)
                .map_or_else(
                    || byte_offset_for_char_count(target, query_lower.chars().count()),
                    |(_, end)| end,
                )
        };
        let byte_indices = byte_range_indices(target, 0, match_end);
        return Some((score, byte_indices));
    }

    // 3. Tier 3 & 4: Contiguous Substring match
    if let Some((start_byte, match_end)) = find_ci_range(target, target_lower, query, query_lower) {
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
        if target.get(start_byte..match_end) == Some(query) {
            score += 200; // Case match bonus
        }

        let byte_indices = byte_range_indices(target, start_byte, match_end);
        return Some((score, byte_indices));
    }

    // 4. Tier 5: Acronym / Word-Initial match (e.g. "dn" for "Daily Notes")
    if let Some(acronym_indices) = match_acronym(target, query_chars) {
        let len_diff = target.len().min(100) as u32;
        let score = ACRONYM_MATCH_SCORE + (100 - len_diff) * 10;
        return Some((score, acronym_indices));
    }

    None
}

/// Matches precomputed lowercase query chars against the initials of words in
/// `target`. Zero per-note query allocation.
fn match_acronym(target: &str, query_chars: &[char]) -> Option<Vec<u32>> {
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

    fn chars(query_lower: &str) -> Vec<char> {
        query_lower.chars().collect()
    }

    #[test]
    fn test_exact_match_highest() {
        let c = Candidate::new("Rust.md", "Rust", "rust", "rust.md");
        let (score, indices) = score_structural_match(&c, "rust", "rust", &chars("rust")).unwrap();
        assert!(score >= EXACT_MATCH_SCORE);
        assert_eq!(indices, vec![0, 1, 2, 3]);
    }

    #[test]
    fn test_prefix_match() {
        let c = Candidate::new("Rustlings.md", "Rustlings", "rustlings", "rustlings.md");
        let (score, indices) = score_structural_match(&c, "rust", "rust", &chars("rust")).unwrap();
        assert!(score >= PREFIX_MATCH_SCORE);
        assert!(score < EXACT_MATCH_SCORE);
        assert_eq!(indices, vec![0, 1, 2, 3]);
    }

    #[test]
    fn test_contiguous_substring_beats_scattered() {
        let trust = Candidate::new(
            "Temp/Trust me Bro Benchmarks.com.md",
            "Trust me Bro Benchmarks.com",
            "trust me bro benchmarks.com",
            "temp/trust me bro benchmarks.com.md",
        );
        let (score_trust, indices) =
            score_structural_match(&trust, "rust", "rust", &chars("rust")).unwrap();
        assert!(score_trust >= CONTIGUOUS_SUBSTRING_SCORE);
        assert_eq!(indices, vec![1, 2, 3, 4]);

        let scattered = Candidate::new(
            "gradient Text color using Tailwind.md",
            "gradient Text color using Tailwind",
            "gradient text color using tailwind",
            "gradient text color using tailwind.md",
        );
        let structural = score_structural_match(&scattered, "rust", "rust", &chars("rust"));
        assert!(structural.is_none());

        let indices_scattered = vec![18, 24, 25, 30]; // r, u, s, T
        let penalized = penalize_fuzzy_score(150, &indices_scattered, scattered.title, 4);
        assert!(penalized < score_trust);
        assert_eq!(penalized, 0);
    }

    #[test]
    fn test_acronym_match() {
        let c = Candidate::new(
            "Daily Notes.md",
            "Daily Notes",
            "daily notes",
            "daily notes.md",
        );
        let (score, indices) = score_structural_match(&c, "dn", "dn", &chars("dn")).unwrap();
        assert!(score >= ACRONYM_MATCH_SCORE);
        assert_eq!(indices, vec![0, 6]); // 'D' at 0, 'N' at 6
    }

    #[test]
    fn non_ascii_queries_never_panic_and_slice_valid_indices() {
        let title = "Café 日本語 🎉 Notes";
        let lower = title.to_lowercase();
        let path = format!("{title}.md");
        let path_lower = path.to_lowercase();
        let c = Candidate::new(&path, title, &lower, &path_lower);
        for (query, query_lower) in [
            ("café", "café"),
            ("日本語", "日本語"),
            ("notes", "notes"),
            ("é", "é"),
            ("CAFÉ", "café"),
        ] {
            let indices = super::super::ranking::score_structural_match(
                &c,
                query,
                query_lower,
                &chars(query_lower),
            )
            .map(|(_, indices)| indices)
            .unwrap_or_default();
            for index in indices {
                assert!(
                    title.is_char_boundary(index as usize),
                    "{query:?} produced non-boundary index {index}"
                );
            }
        }
    }
}
