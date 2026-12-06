//! Query Matcher — canonical tokenization and matching shared across
//! Tantivy search, backend snippet highlighting, and live cross-leaf highlighting (ADR-0127).
//!
//! Pure Rust with zero Tantivy dependency so it compiles to both native and WASM.
//! All returned [`Highlight`] offsets are **UTF-16 code units**.

use basalt_types::{Highlight, SearchOptions};
use regex::{Regex, RegexBuilder};
use rust_stemmers::{Algorithm, Stemmer};

/// Input mode for [`Matcher`].
#[derive(Debug, Clone)]
pub enum MatcherInput {
    /// Vault-search query mode: Tantivy-aligned terms, quoted phrases,
    /// stems, prefixes, and 1-typo tolerance for 4+ char words.
    Query {
        terms: Vec<String>,
        phrases: Vec<String>,
    },
    /// Exact literal word or sentence mode (case-insensitive by default,
    /// or honoring `opts.case_sensitive` / `opts.whole_word`).
    Literal(String),
    /// Regex pattern mode.
    Regex(String),
}

/// Compiled matcher ready to scan any unit or document text.
#[derive(Clone)]
pub struct Matcher {
    inner: MatcherInner,
    case_sensitive: bool,
    whole_word: bool,
}

#[derive(Clone)]
enum MatcherInner {
    Empty,
    Query {
        terms: Vec<CompiledTerm>,
        phrases: Vec<Vec<String>>,
    },
    Literal {
        needle: String,
    },
    Regex(Regex),
}

#[derive(Clone)]
struct CompiledTerm {
    raw: String,
    lower: String,
    stem: Option<String>,
}

/// Compile a [`Matcher`] from [`MatcherInput`] and [`SearchOptions`].
pub fn compile(input: MatcherInput, opts: SearchOptions) -> Result<Matcher, String> {
    let case_sensitive = opts.case_sensitive;
    let whole_word = opts.whole_word;

    match input {
        MatcherInput::Query { terms, phrases } => {
            if terms.is_empty() && phrases.is_empty() {
                return Ok(Matcher {
                    inner: MatcherInner::Empty,
                    case_sensitive,
                    whole_word,
                });
            }
            let stemmer = Stemmer::create(Algorithm::English);
            let compiled_terms = terms
                .into_iter()
                .filter(|t| !t.is_empty())
                .map(|raw| {
                    let lower = raw.to_lowercase();
                    let stem = if !case_sensitive && !whole_word {
                        let s = stemmer.stem(&lower).to_string();
                        if !s.is_empty() && s != lower {
                            Some(s)
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    CompiledTerm { raw, lower, stem }
                })
                .collect();

            let compiled_phrases = phrases
                .into_iter()
                .map(|p| {
                    tokenize_words(&p)
                        .into_iter()
                        .map(|w| if case_sensitive { w.text } else { w.text.to_lowercase() })
                        .collect::<Vec<_>>()
                })
                .filter(|p| !p.is_empty())
                .collect();

            Ok(Matcher {
                inner: MatcherInner::Query {
                    terms: compiled_terms,
                    phrases: compiled_phrases,
                },
                case_sensitive,
                whole_word,
            })
        }
        MatcherInput::Literal(needle) => {
            if needle.is_empty() {
                return Ok(Matcher {
                    inner: MatcherInner::Empty,
                    case_sensitive,
                    whole_word,
                });
            }
            let needle = if case_sensitive {
                needle
            } else {
                needle.to_lowercase()
            };
            Ok(Matcher {
                inner: MatcherInner::Literal { needle },
                case_sensitive,
                whole_word,
            })
        }
        MatcherInput::Regex(pattern) => {
            if pattern.is_empty() {
                return Ok(Matcher {
                    inner: MatcherInner::Empty,
                    case_sensitive,
                    whole_word,
                });
            }
            let re = RegexBuilder::new(&pattern)
                .case_insensitive(!case_sensitive)
                .build()
                .map_err(|e| e.to_string())?;
            Ok(Matcher {
                inner: MatcherInner::Regex(re),
                case_sensitive,
                whole_word,
            })
        }
    }
}

impl Matcher {
    /// Find all matching ranges in `text`, returned as sorted, disjoint **UTF-16** offsets.
    pub fn find(&self, text: &str) -> Vec<Highlight> {
        if text.is_empty() {
            return Vec::new();
        }
        let raw = match &self.inner {
            MatcherInner::Empty => return Vec::new(),
            MatcherInner::Query { terms, phrases } => {
                self.find_query(text, terms, phrases)
            }
            MatcherInner::Literal { needle } => self.find_literal(text, needle),
            MatcherInner::Regex(re) => self.find_regex(text, re),
        };
        merge_highlights(raw)
    }

    fn find_query(
        &self,
        text: &str,
        terms: &[CompiledTerm],
        phrases: &[Vec<String>],
    ) -> Vec<Highlight> {
        let words = tokenize_words(text);
        if words.is_empty() {
            return Vec::new();
        }
        let stemmer = Stemmer::create(Algorithm::English);
        let mut out = Vec::new();

        for w in &words {
            let w_cmp = if self.case_sensitive {
                w.text.clone()
            } else {
                w.text.to_lowercase()
            };
            let matched = terms.iter().any(|t| {
                let target = if self.case_sensitive { &t.raw } else { &t.lower };
                if self.whole_word {
                    return w_cmp == *target;
                }
                if w_cmp == *target {
                    return true;
                }
                if target.chars().count() >= 2 && w_cmp.starts_with(target.as_str()) {
                    return true;
                }
                if let Some(stem) = &t.stem {
                    if stemmer.stem(&w_cmp) == *stem {
                        return true;
                    }
                }
                if target.chars().count() >= 4 && levenshtein_le_1(&w_cmp, target) {
                    return true;
                }
                false
            });
            if matched {
                out.push(Highlight {
                    start: w.utf16_start,
                    end: w.utf16_end,
                });
            }
        }

        for phrase in phrases {
            if phrase.is_empty() || words.len() < phrase.len() {
                continue;
            }
            for win in words.windows(phrase.len()) {
                let ok = win.iter().zip(phrase.iter()).all(|(w, p)| {
                    if self.case_sensitive {
                        w.text == *p
                    } else {
                        w.text.to_lowercase() == *p
                    }
                });
                if ok {
                    out.push(Highlight {
                        start: win.first().unwrap().utf16_start,
                        end: win.last().unwrap().utf16_end,
                    });
                }
            }
        }

        out
    }

    fn find_literal(&self, text: &str, needle: &str) -> Vec<Highlight> {
        if !self.case_sensitive {
            let Ok(re) = RegexBuilder::new(&regex::escape(needle))
                .case_insensitive(true)
                .build()
            else {
                return Vec::new();
            };
            return self.find_regex(text, &re);
        }
        let mut out = Vec::new();
        let mut search_from = 0;
        while let Some(rel) = text[search_from..].find(needle) {
            let byte_start = search_from + rel;
            let byte_end = byte_start + needle.len();
            let boundary_ok = !self.whole_word
                || (is_word_boundary_before(text, byte_start)
                    && is_word_boundary_after(text, byte_end));
            if boundary_ok {
                out.push(Highlight {
                    start: byte_to_utf16(text, byte_start),
                    end: byte_to_utf16(text, byte_end),
                });
            }
            search_from = byte_end.max(search_from + 1);
        }
        out
    }

    fn find_regex(&self, text: &str, re: &Regex) -> Vec<Highlight> {
        re.find_iter(text)
            .filter(|m| {
                !self.whole_word
                    || (is_word_boundary_before(text, m.start())
                        && is_word_boundary_after(text, m.end()))
            })
            .map(|m| Highlight {
                start: byte_to_utf16(text, m.start()),
                end: byte_to_utf16(text, m.end()),
            })
            .collect()
    }
}

struct WordToken {
    text: String,
    utf16_start: usize,
    utf16_end: usize,
}

fn tokenize_words(text: &str) -> Vec<WordToken> {
    let mut tokens = Vec::new();
    let mut utf16_pos = 0usize;
    let mut cur_start_utf16 = 0usize;
    let mut cur = String::new();

    for ch in text.chars() {
        let ch_utf16 = ch.len_utf16();
        if ch.is_alphanumeric() {
            if cur.is_empty() {
                cur_start_utf16 = utf16_pos;
            }
            cur.push(ch);
        } else if !cur.is_empty() {
            tokens.push(WordToken {
                text: std::mem::take(&mut cur),
                utf16_start: cur_start_utf16,
                utf16_end: utf16_pos,
            });
        }
        utf16_pos += ch_utf16;
    }
    if !cur.is_empty() {
        tokens.push(WordToken {
            text: cur,
            utf16_start: cur_start_utf16,
            utf16_end: utf16_pos,
        });
    }
    tokens
}

fn byte_to_utf16(text: &str, byte_idx: usize) -> usize {
    text[..byte_idx].encode_utf16().count()
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn is_word_boundary_before(text: &str, byte_idx: usize) -> bool {
    text[..byte_idx]
        .chars()
        .next_back()
        .map_or(true, |c| !is_word_char(c))
}

fn is_word_boundary_after(text: &str, byte_idx: usize) -> bool {
    text[byte_idx..]
        .chars()
        .next()
        .map_or(true, |c| !is_word_char(c))
}

fn levenshtein_le_1(a: &str, b: &str) -> bool {
    let ac: Vec<char> = a.chars().collect();
    let bc: Vec<char> = b.chars().collect();
    let (la, lb) = (ac.len(), bc.len());
    if la.abs_diff(lb) > 1 {
        return false;
    }
    if la == lb {
        return ac.iter().zip(bc.iter()).filter(|(x, y)| x != y).count() <= 1;
    }
    let (short, long) = if la < lb { (&ac, &bc) } else { (&bc, &ac) };
    let (mut i, mut j, mut edits) = (0, 0, 0);
    while i < short.len() && j < long.len() {
        if short[i] == long[j] {
            i += 1;
            j += 1;
        } else {
            edits += 1;
            if edits > 1 {
                return false;
            }
            j += 1;
        }
    }
    true
}

fn merge_highlights(mut raw: Vec<Highlight>) -> Vec<Highlight> {
    raw.sort_unstable_by_key(|h| h.start);
    let mut merged: Vec<Highlight> = Vec::with_capacity(raw.len());
    for h in raw {
        if let Some(last) = merged.last_mut() {
            if h.start <= last.end {
                last.end = last.end.max(h.end);
                continue;
            }
        }
        merged.push(h);
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emoji_prefix_returns_utf16_offsets() {
        let m = compile(
            MatcherInput::Query {
                terms: vec!["test".to_string()],
                phrases: vec![],
            },
            SearchOptions::default(),
        )
        .unwrap();
        let hits = m.find("🎉 test");
        assert_eq!(hits.len(), 1);
        assert_eq!((hits[0].start, hits[0].end), (3, 7));
    }

    #[test]
    fn typo_and_stem_match_whole_word() {
        let m = compile(
            MatcherInput::Query {
                terms: vec!["borow".to_string()],
                phrases: vec![],
            },
            SearchOptions::default(),
        )
        .unwrap();
        let hits = m.find("Rust borrow checker");
        assert_eq!(hits.len(), 1);
        assert_eq!((hits[0].start, hits[0].end), (5, 11));
    }

    #[test]
    fn literal_mode_matches_exact_sentence() {
        let m = compile(
            MatcherInput::Literal("tables test suite".to_string()),
            SearchOptions::default(),
        )
        .unwrap();
        let hits = m.find("Interactive Tables Test Suite");
        assert_eq!(hits.len(), 1);
        assert_eq!((hits[0].start, hits[0].end), (12, 29));
    }
}
