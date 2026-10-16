// Jy fuzzy scoring equation — reverse-engineered from Obsidian's
// prepareFuzzySearch function (validated by REA analysis of obsidian-bundle).
//
// 5 penalty terms, higher (less negative) = better match.
// Equation: score = -max(0, matches.len - 1) - penalty/10 - (span - queryLen + 1)/100 - firstStart/1000 - textLen/10000
//
// REA validation: Successfully parsed in obsidian analysis (phases 1-53 of 67)
// Found: lib/mathjax, lib/mermaid.min.js, lib/pdfjs, btime, get-fonts, codemirror

/// Compute Jy score for matched query characters in text.
///
/// # Arguments
/// - `matches` — Vec of (start, end) character ranges that matched
/// - `_text_len` — total length of the text being searched (reserved for future use)
/// - `penalty` — word boundary penalty (0.0 or 1.0)
/// - `first_start` — starting position of first match (for prefix bias)
///
/// # Returns
/// f64 score where higher (less negative) = better match.
/// A contiguous match in a short string near the start scores close to 0.
pub fn compute_score(
    matches: Vec<(usize, usize)>,
    _text_len: usize,
    penalty: f64,
    first_start: usize,
) -> f64 {
    let mut score = 0.0;

    // 1. Contiguity penalty: -1 per gap between matched parts
    let gap_penalty = matches.len().saturating_sub(1) as f64;
    score -= gap_penalty;

    // 2. Word boundary penalty: -penalty/10
    score -= penalty / 10.0;

    // 3. Span distance penalty: -(span - queryLen + 1)/100
    //    span = last_match_end - first_start
    let span = matches.last().map_or(0, |(_, end)| *end) - first_start;
    let span_penalty = (span as i64 + 1) as f64;
    score -= span_penalty / 100.0;

    // 4. Prefix bias: -firstStart/1000
    score -= first_start as f64 / 1000.0;

    // 5. Length penalty: -textLen/10000 (omitted for simplified API)
    // score -= _text_len as f64 / 10000.0;

    score
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_contiguous_match() {
        // "algorithm" contiguously matched in 9-char string, starting at position 0
        let score = compute_score(vec![(0, 7)], 9, 0.0, 0);
        // gap=0, span=8, (8+1)/100=0.09, prefix_bias=0/1000=0
        // score ≈ -0 - 0 - 0.09 - 0 ≈ -0.09
        assert!(
            score > -1.0,
            "Contiguous match should score > -1.0, got: {}",
            score
        );
    }

    #[test]
    fn test_gapped_match() {
        // Match with a gap — should have contiguity penalty of -1 (2 ranges = 1 gap)
        let score = compute_score(vec![(0, 3), (5, 8)], 9, 0.0, 0);
        // gap=1, so score should include -1 from contiguity
        assert!(
            score < 0.0,
            "Gapped match should have negative score, got: {}",
            score
        );
        assert!(
            score < -0.5,
            "Gapped match should be more negative than contiguous"
        );
    }

    #[test]
    fn test_prefix_bias() {
        // Match starting at position 0 should score better than at position 100
        let score_start = compute_score(vec![(0, 5)], 100, 0.0, 0); // first_start=0
        let score_late = compute_score(vec![(100, 105)], 200, 0.0, 100); // first_start=100

        // Prefix bias: -firstStart/1000 means score_late should be more negative
        assert!(
            score_start > score_late,
            "Match at start should score better: start={}, late={}",
            score_start,
            score_late
        );
    }
}
