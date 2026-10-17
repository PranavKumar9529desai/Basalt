//! CamelCase and PascalCase sub-word segmentation filter for Tantivy.
//!
//! Decomposes compound identifiers (e.g., `CroPia` -> `Cro`, `Pia`, `FastAPI` -> `Fast`, `API`)
//! so that sub-words and prefixes match naturally without requiring manual wildcards.

use tantivy::tokenizer::{Token, TokenFilter, TokenStream, Tokenizer};

/// Split a string into its CamelCase / PascalCase sub-words.
///
/// Examples:
/// - `"CroPia"` -> `["cro", "pia"]`
/// - `"FastAPI"` -> `["fast", "api"]`
/// - `"RwLock"` -> `["rw", "lock"]`
/// - `"simple"` -> `["simple"]`
pub fn split_camel_case(s: &str) -> Vec<String> {
    if s.is_empty() {
        return Vec::new();
    }

    let mut words = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = s.chars().collect();

    for i in 0..chars.len() {
        let c = chars[i];
        if !current.is_empty() {
            let prev = chars[i - 1];
            let next = chars.get(i + 1).copied();

            let is_boundary = (prev.is_lowercase() && c.is_uppercase())
                || (prev.is_uppercase() && c.is_uppercase() && next.is_some_and(|n| n.is_lowercase()))
                || (prev.is_alphabetic() && c.is_numeric())
                || (prev.is_numeric() && c.is_alphabetic());

            if is_boundary {
                words.push(std::mem::take(&mut current).to_lowercase());
            }
        }
        current.push(c);
    }

    if !current.is_empty() {
        words.push(current.to_lowercase());
    }

    words
}

#[derive(Clone, Copy, Debug, Default)]
pub struct CamelCaseFilter;

impl TokenFilter for CamelCaseFilter {
    type Tokenizer<T: Tokenizer> = CamelCaseFilterWrapper<T>;

    fn transform<T: Tokenizer>(self, tokenizer: T) -> Self::Tokenizer<T> {
        CamelCaseFilterWrapper {
            inner: tokenizer,
            parts: Vec::new(),
        }
    }
}

#[derive(Clone)]
pub struct CamelCaseFilterWrapper<T> {
    inner: T,
    parts: Vec<Token>,
}

impl<T: Tokenizer> Tokenizer for CamelCaseFilterWrapper<T> {
    type TokenStream<'a> = CamelCaseTokenStream<'a, T::TokenStream<'a>>;

    fn token_stream<'a>(&'a mut self, text: &'a str) -> Self::TokenStream<'a> {
        self.parts.clear();
        CamelCaseTokenStream {
            tail: self.inner.token_stream(text),
            parts: &mut self.parts,
        }
    }
}

pub struct CamelCaseTokenStream<'a, T> {
    tail: T,
    parts: &'a mut Vec<Token>,
}

impl<'a, T: TokenStream> TokenStream for CamelCaseTokenStream<'a, T> {
    fn advance(&mut self) -> bool {
        if let Some(token) = self.parts.pop() {
            *self.tail.token_mut() = token;
            return true;
        }

        if !self.tail.advance() {
            return false;
        }

        let token_text = self.tail.token().text.clone();
        let sub_words = split_camel_case(&token_text);
        if sub_words.len() > 1 {
            let orig = self.tail.token().clone();
            for sub in sub_words.into_iter().rev() {
                if sub != token_text.to_lowercase() {
                    let mut t = orig.clone();
                    t.text = sub;
                    self.parts.push(t);
                }
            }
        }

        true
    }

    fn token(&self) -> &Token {
        self.tail.token()
    }

    fn token_mut(&mut self) -> &mut Token {
        self.tail.token_mut()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_split_camel_case() {
        assert_eq!(split_camel_case("CroPia"), vec!["cro", "pia"]);
        assert_eq!(split_camel_case("FastAPI"), vec!["fast", "api"]);
        assert_eq!(split_camel_case("RwLock"), vec!["rw", "lock"]);
        assert_eq!(split_camel_case("simple"), vec!["simple"]);
        assert_eq!(split_camel_case("Agent2"), vec!["agent", "2"]);
    }
}
