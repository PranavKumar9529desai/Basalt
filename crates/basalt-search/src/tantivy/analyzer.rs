use std::borrow::Cow;
use std::cell::RefCell;

use rust_stemmers::{Algorithm, Stemmer};
use tantivy::tokenizer::{TextAnalyzer, Token, TokenStream, Tokenizer};

pub(crate) const BASALT_EN_STEM: &str = "basalt_en_stem";
const TOKEN_LENGTH_LIMIT: usize = 40;
const CACHE_SLOTS: usize = 4096;
const CACHE_MASK: usize = CACHE_SLOTS - 1;
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

struct StemCacheEntry {
    key: Box<str>,
    stem: Box<str>,
}

thread_local! {
    static STEM_CACHE: RefCell<Vec<Option<StemCacheEntry>>> =
        const { RefCell::new(Vec::new()) };
    static ENGLISH_STEMMER: RefCell<Stemmer> =
        RefCell::new(Stemmer::create(Algorithm::English));
}

/// ASCII-fast alphanumeric tokenizer with a 40-byte length cap, Unicode-safe
/// lowercasing, and a thread-local cached English Snowball stemmer. Emits the
/// same tokens, offsets, and positions as Tantivy's built-in `en_stem`.
#[derive(Clone, Default)]
pub(crate) struct BasaltEnStemTokenizer {
    token: Token,
}

impl Tokenizer for BasaltEnStemTokenizer {
    type TokenStream<'a> = BasaltEnStemTokenStream<'a>;

    fn token_stream<'a>(&'a mut self, text: &'a str) -> Self::TokenStream<'a> {
        self.token.reset();
        BasaltEnStemTokenStream {
            text,
            cursor: 0,
            token: &mut self.token,
        }
    }
}

pub(crate) struct BasaltEnStemTokenStream<'a> {
    text: &'a str,
    cursor: usize,
    token: &'a mut Token,
}

impl TokenStream for BasaltEnStemTokenStream<'_> {
    fn advance(&mut self) -> bool {
        let bytes = self.text.as_bytes();
        while self.cursor < bytes.len() {
            let Some((start, first_len)) = next_alphanumeric(self.text, self.cursor) else {
                self.cursor = bytes.len();
                return false;
            };
            let mut end = start + first_len;
            while end < bytes.len() {
                let (is_alnum, width) = char_is_alphanumeric(self.text, end);
                if !is_alnum {
                    break;
                }
                end += width;
            }
            self.cursor = end;
            self.token.position = self.token.position.wrapping_add(1);
            self.token.offset_from = start;
            self.token.offset_to = end;
            self.token.position_length = 1;
            if end - start >= TOKEN_LENGTH_LIMIT {
                continue;
            }
            lowercase_into(&self.text[start..end], &mut self.token.text);
            stem_cached(&mut self.token.text);
            return true;
        }
        false
    }

    fn token(&self) -> &Token {
        self.token
    }

    fn token_mut(&mut self) -> &mut Token {
        self.token
    }
}

fn next_alphanumeric(text: &str, mut pos: usize) -> Option<(usize, usize)> {
    let bytes = text.as_bytes();
    while pos < bytes.len() {
        let (is_alnum, width) = char_is_alphanumeric(text, pos);
        if is_alnum {
            return Some((pos, width));
        }
        pos += width;
    }
    None
}

fn char_is_alphanumeric(text: &str, pos: usize) -> (bool, usize) {
    let byte = text.as_bytes()[pos];
    if byte < 0x80 {
        (byte.is_ascii_alphanumeric(), 1)
    } else {
        let ch = text[pos..]
            .chars()
            .next()
            .expect("cursor must land on a UTF-8 char boundary");
        (ch.is_alphanumeric(), ch.len_utf8())
    }
}

fn lowercase_into(source: &str, output: &mut String) {
    output.clear();
    if source.is_ascii() {
        output.push_str(source);
        output.make_ascii_lowercase();
    } else {
        for ch in source.chars() {
            output.extend(ch.to_lowercase());
        }
    }
}

fn cache_index(key: &str) -> usize {
    let mut hash = FNV_OFFSET;
    for &byte in key.as_bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    (hash as usize) & CACHE_MASK
}

fn stem_cached(token_text: &mut String) {
    let index = cache_index(token_text);
    let hit = STEM_CACHE.with(|cache_cell| {
        let cache = cache_cell.borrow();
        let Some(entry) = cache.get(index).and_then(Option::as_ref) else {
            return false;
        };
        if entry.key.as_ref() != token_text.as_str() {
            return false;
        }
        let stem = entry.stem.as_ref();
        token_text.clear();
        token_text.push_str(stem);
        true
    });
    if hit {
        return;
    }

    let key: Box<str> = token_text.as_str().into();
    let stem: Cow<'_, str> =
        ENGLISH_STEMMER.with(|stemmer| stemmer.borrow().stem(token_text.as_str()));
    let stem: Box<str> = stem.as_ref().into();
    token_text.clear();
    token_text.push_str(&stem);
    STEM_CACHE.with(|cache_cell| {
        let mut cache = cache_cell.borrow_mut();
        if cache.is_empty() {
            cache.resize_with(CACHE_SLOTS, || None);
        }
        cache[index] = Some(StemCacheEntry { key, stem });
    });
}

pub(crate) fn basalt_en_stem_analyzer() -> TextAnalyzer {
    TextAnalyzer::builder(BasaltEnStemTokenizer::default()).build()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tantivy::tokenizer::{
        Language, LowerCaser, RemoveLongFilter, SimpleTokenizer, Stemmer as TantivyStemmer,
        TokenizerManager,
    };

    #[derive(Debug, PartialEq, Eq)]
    struct TokenSnapshot {
        text: String,
        offset_from: usize,
        offset_to: usize,
        position: usize,
        position_length: usize,
    }

    fn collect(mut analyzer: TextAnalyzer, input: &str) -> Vec<TokenSnapshot> {
        let mut stream = analyzer.token_stream(input);
        let mut tokens = Vec::new();
        while stream.advance() {
            let token = stream.token();
            tokens.push(TokenSnapshot {
                text: token.text.clone(),
                offset_from: token.offset_from,
                offset_to: token.offset_to,
                position: token.position,
                position_length: token.position_length,
            });
        }
        tokens
    }

    fn reference_analyzer() -> TextAnalyzer {
        TextAnalyzer::builder(SimpleTokenizer::default())
            .filter(RemoveLongFilter::limit(TOKEN_LENGTH_LIMIT))
            .filter(LowerCaser)
            .filter(TantivyStemmer::new(Language::English))
            .build()
    }

    fn assert_parity(inputs: &[&str]) {
        let ours = basalt_en_stem_analyzer();
        let builtin = TokenizerManager::default()
            .get("en_stem")
            .expect("tantivy en_stem");
        let reference = reference_analyzer();
        for input in inputs {
            let expected = collect(builtin.clone(), input);
            assert_eq!(
                collect(reference.clone(), input),
                expected,
                "reference en_stem mismatch for {input:?}"
            );
            assert_eq!(collect(ours.clone(), input), expected, "parity {input:?}");
        }
    }

    #[test]
    fn matches_builtin_en_stem_on_ascii_markdown_and_numbers() {
        assert_parity(&[
            "The quick brown foxes are jumping over the lazy dogs.",
            "# Heading\n\n**Bold** _italic_ `code` [link](https://example.com)\n- [ ] task",
            "Running runners ran runs running; connection connected connections.",
            "version 2026.12.30 build-42 snake_case kebab-case foo_bar-baz 123abc abc123",
            "Links [[Wiki Note]] and #tags/subtag plus ![[embed.png]].",
            "punctuation!!! ... --- ++ == === ??? ???",
            "UPPERCASE MiXeD CaSe iPhone macOS 3D 4K",
        ]);
    }

    #[test]
    fn matches_builtin_en_stem_on_length_boundaries() {
        let len_39 = "a".repeat(39);
        let len_40 = "b".repeat(40);
        let len_41 = "c".repeat(41);
        let long_token = "supercalifragilisticexpialidociousabcdefghijklmnopqrstuvwxyz";
        let input = format!("alpha {len_39} {len_40} {len_41} beta {long_token} gamma");
        let ours = basalt_en_stem_analyzer();
        let builtin = TokenizerManager::default().get("en_stem").unwrap();
        let expected = collect(builtin.clone(), &input);
        let actual = collect(ours.clone(), &input);
        assert_eq!(actual, expected);
        assert_eq!(actual.len(), 4);
        assert_eq!(
            actual.iter().map(|t| t.position).collect::<Vec<_>>(),
            [0, 1, 4, 6]
        );
    }

    #[test]
    fn matches_builtin_en_stem_on_unicode_and_cjk() {
        assert_parity(&[
            "Café naïve résumé coöperate déjà-vu fête",
            "İstanbul Ünïcode Σίσυφος ΟΔΟΣ Москва русский",
            "東京 中文测试 日本語のテキスト 한국어 테스트",
            "mixed café123 αβγ456 123東京 emoji😀split🙂word",
            "ÉĞİŞÇÖÜ ğüşıöç ÄÖÜ äöü",
            "ﬁle ﬃ ligature ß straße ǅ Ǆ ǆ",
            "e\u{0301}combining a\u{0308}tre",
            &"é".repeat(20),
            &"é".repeat(19),
            &"東".repeat(13),
            &"東".repeat(14),
        ]);
    }

    #[test]
    fn cached_path_stays_bit_identical_across_repopulation() {
        let ours = basalt_en_stem_analyzer();
        let builtin = TokenizerManager::default().get("en_stem").unwrap();
        let repeated = "the quick brown fox jumps over the lazy dog and runs running";
        let expected = collect(builtin.clone(), repeated);
        for _ in 0..8 {
            assert_eq!(collect(ours.clone(), repeated), expected);
        }

        let mut many = String::new();
        for i in 0..(CACHE_SLOTS * 2) {
            many.push_str(&format!("word{i} stemming {repeated} "));
        }
        assert_eq!(
            collect(ours.clone(), &many),
            collect(builtin.clone(), &many)
        );
    }
}
