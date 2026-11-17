//! Tokenizer and recursive-descent parser for the search expression.
//!
//! Precedence: `-` binds a primary, juxtaposition is AND, `OR` is the loosest.
//! Body-scoped clauses (`line:`, `block:`, `section:`, `task:`) are only valid
//! on the top-level AND path: the body filter runs after retrieval, so it
//! cannot resolve an OR branch or a negation of a scope.

use super::scoped::{ParsedQuery, QueryExpr, ScopeKind, ScopedClause, ScopedTerm, LEAF_PREFIXES};

const SCOPE_PREFIXES: &[(&str, ScopeKind)] = &[
    ("line:(", ScopeKind::Line),
    ("block:(", ScopeKind::Block),
    ("section:(", ScopeKind::Section),
    ("task:(", ScopeKind::Task(None)),
    (
        "task-todo:(",
        ScopeKind::Task(Some(super::scoped::TaskState::Todo)),
    ),
    (
        "task-done:(",
        ScopeKind::Task(Some(super::scoped::TaskState::Done)),
    ),
];

#[derive(Clone, Debug, PartialEq, Eq)]
enum Token {
    Word(String),
    Phrase(String),
    ScopeOpen(ScopeKind),
    LParen,
    RParen,
    Or,
    Invalid,
}

pub(super) fn parse_query(input: &str) -> ParsedQuery {
    let (leaf_filter, has_task_filter, body) = split_leaf_filter(input);
    if body.trim().is_empty() {
        let has_filter = leaf_filter.is_some() || has_task_filter;
        return ParsedQuery {
            expr: QueryExpr::And(Vec::new()),
            leaf_filter,
            has_task_filter,
            terms: Vec::new(),
            valid: has_filter,
        };
    }
    let mut state = Parser {
        tokens: tokenize(body),
        pos: 0,
        valid: true,
    };
    let expr = state.parse_or();
    if state.pos != state.tokens.len() {
        state.valid = false;
    }
    if !validate(&expr, false) || contains_dangling_boolean(&expr) {
        state.valid = false;
    }
    let mut terms = Vec::new();
    collect_terms(&expr, &mut terms);
    ParsedQuery {
        expr,
        leaf_filter,
        has_task_filter,
        terms,
        valid: state.valid,
    }
}

fn split_leaf_filter(
    input: &str,
) -> (Option<basalt_types::DocumentKind>, bool, &str) {
    let trimmed = input.trim_start();
    if trimmed == ":t" {
        return (None, true, "");
    }
    if let Some(rest) = trimmed.strip_prefix(":t") {
        if rest.starts_with(' ') {
            return (None, true, rest.trim_start());
        }
    }
    for &(prefix, kind) in LEAF_PREFIXES {
        if trimmed == prefix {
            return (Some(kind), false, "");
        }
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            if rest.starts_with(' ') {
                return (Some(kind), false, rest.trim_start());
            }
        }
    }
    (None, false, trimmed)
}

fn tokenize(input: &str) -> Vec<Token> {
    let bytes = input.as_bytes();
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let byte = bytes[i];
        if byte.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if byte == b'(' {
            tokens.push(Token::LParen);
            i += 1;
            continue;
        }
        if byte == b')' {
            tokens.push(Token::RParen);
            i += 1;
            continue;
        }
        if byte == b'"' {
            match input[i + 1..].find('"') {
                Some(len) => {
                    tokens.push(Token::Phrase(input[i + 1..i + 1 + len].to_string()));
                    i += len + 2;
                }
                // Unterminated quote: the query is malformed, not a phrase.
                None => {
                    tokens.push(Token::Invalid);
                    break;
                }
            }
            continue;
        }
        if let Some((kind, prefix_len)) = scope_opener(input, i) {
            tokens.push(Token::ScopeOpen(kind));
            i += prefix_len;
            continue;
        }
        // `-` before a group, phrase, or scope opener negates that primary;
        // keep it separate so the parser sees the negation.
        if byte == b'-'
            && (matches!(bytes.get(i + 1), Some(b'(' | b'"'))
                || scope_opener(input, i + 1).is_some())
        {
            tokens.push(Token::Word("-".to_string()));
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && !bytes[i].is_ascii_whitespace() && !matches!(bytes[i], b'(' | b')')
        {
            i += 1;
        }
        let word = &input[start..i];
        if word.is_empty() {
            i += 1;
            continue;
        }
        if word.eq_ignore_ascii_case("or") {
            tokens.push(Token::Or);
        } else {
            tokens.push(Token::Word(word.to_string()));
        }
    }
    tokens
}

fn scope_opener(input: &str, at: usize) -> Option<(ScopeKind, usize)> {
    let bytes = input.as_bytes();
    for &(prefix, kind) in SCOPE_PREFIXES {
        let end = at + prefix.len();
        if end <= bytes.len() && bytes[at..end].eq_ignore_ascii_case(prefix.as_bytes()) {
            return Some((kind, prefix.len()));
        }
    }
    None
}

struct Parser {
    tokens: Vec<Token>,
    pos: usize,
    valid: bool,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn parse_or(&mut self) -> QueryExpr {
        let first = self.parse_and();
        let mut branches = vec![first];
        while self.peek() == Some(&Token::Or) {
            self.pos += 1;
            branches.push(self.parse_and());
        }
        if branches.len() == 1 {
            branches.pop().expect("one branch")
        } else {
            QueryExpr::Or(branches)
        }
    }

    fn parse_and(&mut self) -> QueryExpr {
        let mut items = Vec::new();
        while let Some(token) = self.peek() {
            if matches!(token, Token::Or | Token::RParen) {
                break;
            }
            items.push(self.parse_unary());
        }
        if items.is_empty() {
            self.valid = false;
            return QueryExpr::And(items);
        }
        if items.len() == 1 {
            items.pop().expect("one item")
        } else {
            QueryExpr::And(items)
        }
    }

    fn parse_unary(&mut self) -> QueryExpr {
        match self.peek().cloned() {
            Some(Token::Word(word)) if word == "-" => {
                self.pos += 1;
                QueryExpr::Not(Box::new(self.parse_primary()))
            }
            Some(Token::Word(word)) if word.starts_with('-') && word.len() > 1 => {
                self.pos += 1;
                let inner = parse_leaf_word(&word[1..], &mut self.valid);
                QueryExpr::Not(Box::new(inner))
            }
            _ => self.parse_primary(),
        }
    }

    fn parse_primary(&mut self) -> QueryExpr {
        match self.peek().cloned() {
            Some(Token::LParen) => {
                self.pos += 1;
                let inner = self.parse_or();
                if self.peek() == Some(&Token::RParen) {
                    self.pos += 1;
                } else {
                    self.valid = false;
                }
                inner
            }
            Some(Token::ScopeOpen(kind)) => {
                self.pos += 1;
                self.parse_scope(kind)
            }
            Some(Token::Word(word)) => {
                self.pos += 1;
                parse_leaf_word(&word, &mut self.valid)
            }
            Some(Token::Phrase(text)) => {
                self.pos += 1;
                let words: Vec<ScopedTerm> = text.split_whitespace().map(ScopedTerm::new).collect();
                if words.is_empty() {
                    self.valid = false;
                    QueryExpr::And(Vec::new())
                } else {
                    QueryExpr::Phrase(words)
                }
            }
            Some(Token::Invalid) => {
                self.pos += 1;
                self.valid = false;
                QueryExpr::And(Vec::new())
            }
            Some(Token::Or) | Some(Token::RParen) | None => {
                self.valid = false;
                QueryExpr::And(Vec::new())
            }
        }
    }

    fn parse_scope(&mut self, kind: ScopeKind) -> QueryExpr {
        let mut terms = Vec::new();
        loop {
            match self.peek().cloned() {
                Some(Token::Word(word)) => {
                    self.pos += 1;
                    terms.push(ScopedTerm::new(&word));
                }
                Some(Token::Phrase(text)) => {
                    self.pos += 1;
                    terms.push(ScopedTerm::new(&text));
                }
                Some(Token::RParen) => {
                    self.pos += 1;
                    break;
                }
                _ => {
                    self.valid = false;
                    break;
                }
            }
        }
        if terms.is_empty() {
            self.valid = false;
        }
        QueryExpr::Scope(ScopedClause { kind, terms })
    }
}

fn parse_leaf_word(word: &str, valid: &mut bool) -> QueryExpr {
    if let Some(operand) = strip_prefix_ignore_case(word, "tag:") {
        return match basalt_types::TagPattern::parse(operand) {
            Ok(pattern) => QueryExpr::Tag(pattern),
            Err(_) => {
                *valid = false;
                QueryExpr::And(Vec::new())
            }
        };
    }
    for (prefix, state) in [
        ("task-todo:", Some(super::scoped::TaskState::Todo)),
        ("task-done:", Some(super::scoped::TaskState::Done)),
        ("task:", None),
    ] {
        if let Some(value) = strip_prefix_ignore_case(word, prefix) {
            let terms = if value.is_empty() {
                Vec::new()
            } else {
                vec![ScopedTerm::new(value)]
            };
            return QueryExpr::Scope(ScopedClause {
                kind: ScopeKind::Task(state),
                terms,
            });
        }
    }
    QueryExpr::Term {
        lowered: word.to_lowercase(),
        raw: word.to_string(),
    }
}

fn strip_prefix_ignore_case<'a>(word: &'a str, prefix: &str) -> Option<&'a str> {
    let head = word.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix)
        .then(|| &word[prefix.len()..])
}

fn contains_scope(expr: &QueryExpr) -> bool {
    let mut found = false;
    super::scoped::walk(expr, &mut |node| {
        if matches!(node, QueryExpr::Scope(_)) {
            found = true;
        }
    });
    found
}

/// Scopes only make sense on the top-level AND path (see module docs).
fn validate(expr: &QueryExpr, inside_boolean: bool) -> bool {
    match expr {
        QueryExpr::And(items) => items.iter().all(|item| validate(item, inside_boolean)),
        QueryExpr::Or(items) => {
            if items.iter().any(contains_scope) {
                return false;
            }
            items.iter().all(|item| validate(item, true))
        }
        QueryExpr::Not(inner) => !contains_scope(inner) && validate(inner, true),
        QueryExpr::Scope(_) => !inside_boolean,
        QueryExpr::Term { .. } | QueryExpr::Phrase(_) | QueryExpr::Tag(_) => true,
    }
}

/// An `OR`/`AND` with no operand on one side parses as an empty conjunction.
fn contains_dangling_boolean(expr: &QueryExpr) -> bool {
    match expr {
        QueryExpr::And(items) | QueryExpr::Or(items) => {
            items.is_empty() || items.iter().any(contains_dangling_boolean)
        }
        QueryExpr::Not(inner) => contains_dangling_boolean(inner),
        _ => false,
    }
}

fn collect_terms(expr: &QueryExpr, out: &mut Vec<(String, String)>) {
    match expr {
        QueryExpr::Term { lowered, raw } => out.push((lowered.clone(), raw.clone())),
        QueryExpr::Phrase(words) => {
            for word in words {
                out.push((word.lowered.clone(), word.raw.clone()));
            }
        }
        QueryExpr::Scope(clause) => {
            for term in &clause.terms {
                out.push((term.lowered.clone(), term.raw.clone()));
            }
        }
        QueryExpr::And(items) | QueryExpr::Or(items) => {
            for item in items {
                collect_terms(item, out);
            }
        }
        QueryExpr::Not(inner) => collect_terms(inner, out),
        QueryExpr::Tag(_) => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use basalt_types::TagPattern;

    fn parsed(query: &str) -> ParsedQuery {
        ParsedQuery::parse(query)
    }

    fn term(word: &str) -> QueryExpr {
        QueryExpr::Term {
            lowered: word.to_lowercase(),
            raw: word.to_string(),
        }
    }

    #[test]
    fn and_binds_tighter_than_or() {
        assert_eq!(
            parsed("a b OR c").expr,
            QueryExpr::Or(vec![QueryExpr::And(vec![term("a"), term("b")]), term("c")])
        );
        assert_eq!(
            parsed("a OR b c").expr,
            QueryExpr::Or(vec![term("a"), QueryExpr::And(vec![term("b"), term("c")])])
        );
    }

    #[test]
    fn parentheses_override_precedence() {
        assert_eq!(
            parsed("(a OR b) c").expr,
            QueryExpr::And(vec![QueryExpr::Or(vec![term("a"), term("b")]), term("c")])
        );
    }

    #[test]
    fn negation_binds_a_single_primary() {
        assert_eq!(
            parsed("-tag:a/b").expr,
            QueryExpr::Not(Box::new(QueryExpr::Tag(
                TagPattern::parse("a/b").expect("valid")
            )))
        );
        assert_eq!(
            parsed("-(a b)").expr,
            QueryExpr::Not(Box::new(QueryExpr::And(vec![term("a"), term("b")])))
        );
        assert_eq!(
            parsed("a -b").expr,
            QueryExpr::And(vec![term("a"), QueryExpr::Not(Box::new(term("b")))])
        );
    }

    #[test]
    fn tags_accept_the_obsidian_hash_spelling_and_negation() {
        let p = parsed("tag:#mainframe/test -tag:done");
        assert!(p.valid);
        assert_eq!(
            p.expr,
            QueryExpr::And(vec![
                QueryExpr::Tag(TagPattern::parse("mainframe/test").expect("valid")),
                QueryExpr::Not(Box::new(QueryExpr::Tag(
                    TagPattern::parse("done").expect("valid")
                ))),
            ])
        );
    }

    #[test]
    fn quoted_phrase_is_one_leaf() {
        let p = parsed("\"fast api\"");
        assert!(p.valid);
        assert_eq!(
            p.expr,
            QueryExpr::Phrase(vec![ScopedTerm::new("fast"), ScopedTerm::new("api")])
        );
    }

    #[test]
    fn invalid_shapes_are_flagged_not_searched_literally() {
        for query in [
            "a OR",
            "OR a",
            "()",
            "\"unterminated",
            "tag:",
            "tag:a/*/b",
            "line:(a) OR b",
            "-line:(a)",
        ] {
            assert!(!parsed(query).valid, "{query} should be invalid");
        }
    }

    #[test]
    fn scopes_stay_on_the_top_level_and_path() {
        let p = parsed("line:(alpha beta) section:(Roadmap)");
        assert!(p.valid);
        assert!(p.has_body_scopes());
        assert_eq!(p.terms.len(), 3);
    }

    #[test]
    fn leaf_filter_prefix_is_stripped_before_parsing() {
        let p = parsed(":c tag:diagram");
        assert!(p.valid);
        assert_eq!(p.leaf_filter, Some(basalt_types::DocumentKind::Canvas));
        assert_eq!(
            p.expr,
            QueryExpr::Tag(TagPattern::parse("diagram").expect("valid"))
        );
    }

    #[test]
    fn case_insensitive_operators() {
        assert_eq!(parsed("a OR b").expr, parsed("a or b").expr,);
        assert!(parsed("TAG:MainFrame").valid);
    }
}
