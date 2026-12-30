//! Scoped clause evaluation: the markdown-aware matchers behind
//! `line:`, `block:`, `section:`, and `task:`.
//!
//! These run over the stored body after retrieval; they have no index terms.

use basalt_types::DocumentKind;
use basalt_types::TagPattern;
use basalt_types::TaskStatus;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScopeKind {
    Line,
    Block,
    Section,
    Task(Option<TaskState>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TaskState {
    Todo,
    Done,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ScopedTerm {
    pub lowered: String,
    pub raw: String,
}

impl ScopedTerm {
    pub fn new(raw: &str) -> Self {
        Self {
            lowered: raw.to_lowercase(),
            raw: raw.to_string(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ScopedClause {
    pub kind: ScopeKind,
    pub terms: Vec<ScopedTerm>,
}

/// Parsed query expression. Negation only reaches primaries that the index
/// can decide; body-scoped clauses stay at the top-level AND because the body
/// filter runs after retrieval and cannot resolve an OR branch.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum QueryExpr {
    Term { lowered: String, raw: String },
    Phrase(Vec<ScopedTerm>),
    Tag(TagPattern),
    Scope(ScopedClause),
    And(Vec<QueryExpr>),
    Or(Vec<QueryExpr>),
    Not(Box<QueryExpr>),
}

/// The `:d`/`:c`/`:b`/`:m` document-kind filter, stripped from the query start.
pub(crate) const LEAF_PREFIXES: &[(&str, DocumentKind)] = &[
    (":d", DocumentKind::Drawing),
    (":c", DocumentKind::Canvas),
    (":b", DocumentKind::Kanban),
    (":k", DocumentKind::Calendar),
    (":m", DocumentKind::Markdown),
];

/// Parse-time facade over the expression tree.
pub(crate) struct ParsedQuery {
    pub expr: QueryExpr,
    pub leaf_filter: Option<DocumentKind>,
    /// `:t` — notes whose body contains at least one checkbox line.
    pub has_task_filter: bool,
    /// Terms in document order for snippet highlighting: plain words, phrase
    /// words, and scoped-clause terms. Tag operands are excluded because the
    /// tag itself is what should highlight in the body.
    pub terms: Vec<(String, String)>,
    pub valid: bool,
}

impl ParsedQuery {
    pub fn parse(input: &str) -> Self {
        super::parse::parse_query(input)
    }

    pub fn is_empty(&self) -> bool {
        self.leaf_filter.is_none()
            && !self.has_task_filter
            && matches!(&self.expr, QueryExpr::And(items) if items.is_empty())
    }

    /// True when a term or phrase survives outside any negation. Only those
    /// leaves have body snippets, so the `Aa`/whole-word snippet filter must
    /// not run for tag-only or negation-only queries.
    pub fn has_positive_terms(&self) -> bool {
        fn positive(expr: &QueryExpr, negated: bool) -> bool {
            match expr {
                QueryExpr::Term { .. } | QueryExpr::Phrase(_) => !negated,
                QueryExpr::Tag(_) | QueryExpr::Scope(_) => false,
                QueryExpr::And(items) | QueryExpr::Or(items) => {
                    items.iter().any(|item| positive(item, negated))
                }
                QueryExpr::Not(inner) => positive(inner, !negated),
            }
        }
        positive(&self.expr, false)
    }

    pub fn has_body_scopes(&self) -> bool {
        let mut found = false;
        walk(&self.expr, &mut |expr| {
            if matches!(expr, QueryExpr::Scope(_)) {
                found = true;
            }
        });
        found
    }

    /// Body post-filter: every scope clause must match. Scopes are restricted
    /// to the top-level AND at parse time, so conjunction is the whole rule.
    pub fn matches(&self, body: &str, case_sensitive: bool, whole_word: bool) -> bool {
        let flags = MatchFlags {
            case_sensitive,
            whole_word,
        };
        let mut ok = true;
        walk(&self.expr, &mut |expr| {
            if let QueryExpr::Scope(clause) = expr {
                ok &= clause.matches(body, flags);
            }
        });
        ok
    }
}

pub(crate) fn walk(expr: &QueryExpr, visit: &mut impl FnMut(&QueryExpr)) {
    visit(expr);
    match expr {
        QueryExpr::And(items) | QueryExpr::Or(items) => {
            for item in items {
                walk(item, visit);
            }
        }
        QueryExpr::Not(inner) => walk(inner, visit),
        QueryExpr::Term { .. } | QueryExpr::Phrase(_) | QueryExpr::Tag(_) | QueryExpr::Scope(_) => {
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) struct MatchFlags {
    pub case_sensitive: bool,
    pub whole_word: bool,
}

impl ScopedClause {
    pub fn matches(&self, body: &str, flags: MatchFlags) -> bool {
        match self.kind {
            ScopeKind::Line => body.lines().any(|line| {
                self.terms
                    .iter()
                    .all(|term| term_matches(line, term, flags))
            }),
            ScopeKind::Block => markdown_blocks(body).any(|block| {
                self.terms
                    .iter()
                    .all(|term| term_matches(block, term, flags))
            }),
            ScopeKind::Section => markdown_sections(body).any(|section| {
                self.terms
                    .iter()
                    .all(|term| term_matches(section, term, flags))
            }),
            ScopeKind::Task(state) => task_matches(body, state, &self.terms, flags),
        }
    }
}

fn term_matches(text: &str, term: &ScopedTerm, flags: MatchFlags) -> bool {
    let needle = if flags.case_sensitive {
        term.raw.as_str()
    } else {
        term.lowered.as_str()
    };
    let query_parts = needle
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|part| !part.is_empty());
    let mut has_query = false;

    for query in query_parts {
        has_query = true;
        let found = text
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .filter(|part| !part.is_empty())
            .any(|token| {
                if flags.case_sensitive {
                    if flags.whole_word {
                        token == query
                    } else {
                        token.starts_with(query)
                    }
                } else if token.is_ascii() && query.is_ascii() {
                    if flags.whole_word {
                        token.eq_ignore_ascii_case(query)
                    } else {
                        token.len() >= query.len()
                            && token.as_bytes()[..query.len()]
                                .eq_ignore_ascii_case(query.as_bytes())
                    }
                } else {
                    let lowered = token.to_lowercase();
                    if flags.whole_word {
                        lowered == query
                    } else {
                        lowered.starts_with(query)
                    }
                }
            });
        if !found {
            return false;
        }
    }
    has_query
}

/// Line iterator yielding `(line_without_eol, start_offset, end_offset)`
/// where offsets are byte positions in the original body. Zero-copy: each
/// item borrows the original body except for the stripped trailing `\r`.
struct BodyLines<'a> {
    rest: &'a str,
    offset: usize,
}

impl<'a> BodyLines<'a> {
    fn new(body: &'a str) -> Self {
        Self {
            rest: body,
            offset: 0,
        }
    }
}

impl<'a> Iterator for BodyLines<'a> {
    type Item = (&'a str, usize, usize);

    fn next(&mut self) -> Option<Self::Item> {
        if self.rest.is_empty() {
            return None;
        }
        let (raw, next_rest) = match self.rest.find('\n') {
            Some(index) => (&self.rest[..index], &self.rest[index + 1..]),
            None => (self.rest, ""),
        };
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        let start = self.offset;
        let end = start + line.len();
        self.offset += self.rest.len() - next_rest.len();
        self.rest = next_rest;
        Some((line, start, end))
    }
}

/// Zero-copy markdown block iterator: yields contiguous `&str` slices of the
/// body (no per-line/per-block `String` allocation). A block is a paragraph,
/// a fenced code block (opening through closing fence), or a single heading.
struct MarkdownBlocks<'a> {
    body: &'a str,
    lines: BodyLines<'a>,
    current: Option<(usize, usize)>,
    pending: Option<(usize, usize)>,
    fence: Option<u8>,
    done: bool,
}

impl<'a> Iterator for MarkdownBlocks<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        if let Some((start, end)) = self.pending.take() {
            return Some(&self.body[start..end]);
        }
        if self.done {
            return None;
        }
        loop {
            let Some((line, start, end)) = self.lines.next() else {
                self.done = true;
                return self.current.take().map(|(s, e)| &self.body[s..e]);
            };
            let trimmed = line.trim_start();
            if let Some(marker) = self.fence {
                let block_start = self.current.map_or(start, |(s, _)| s);
                self.current = Some((block_start, end));
                if fence_closes(trimmed, marker) {
                    self.fence = None;
                    return self.current.take().map(|(s, e)| &self.body[s..e]);
                }
            } else if let Some(marker) = fence_marker(trimmed) {
                if let Some(previous) = self.current.replace((start, end)) {
                    self.fence = Some(marker);
                    return Some(&self.body[previous.0..previous.1]);
                }
                self.fence = Some(marker);
            } else if line.trim().is_empty() {
                if let Some(block) = self.current.take() {
                    return Some(&self.body[block.0..block.1]);
                }
            } else if is_heading(line) {
                if let Some(block) = self.current.take() {
                    self.pending = Some((start, end));
                    return Some(&self.body[block.0..block.1]);
                }
                return Some(&self.body[start..end]);
            } else if let Some((block_start, _)) = self.current {
                self.current = Some((block_start, end));
            } else {
                self.current = Some((start, end));
            }
        }
    }
}

fn markdown_blocks(body: &str) -> MarkdownBlocks<'_> {
    MarkdownBlocks {
        body,
        lines: BodyLines::new(body),
        current: None,
        pending: None,
        fence: None,
        done: false,
    }
}

/// Zero-copy markdown section iterator: one `&str` slice per heading scope,
/// from the heading line through the last line before the next heading of the
/// same or higher level. No per-section or per-line `String` allocation.
struct MarkdownSections<'a> {
    body: &'a str,
    sections: Vec<(usize, usize)>,
    next: usize,
}

impl<'a> Iterator for MarkdownSections<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        let (start, end) = *self.sections.get(self.next)?;
        self.next += 1;
        Some(&self.body[start..end])
    }
}

fn trim_trailing_eol(slice: &str) -> &str {
    slice
        .strip_suffix('\n')
        .map_or(slice, |rest| rest.strip_suffix('\r').unwrap_or(rest))
}

fn markdown_sections(body: &str) -> MarkdownSections<'_> {
    let mut headings: Vec<(usize, usize)> = Vec::new();
    let mut fence = None;
    for (line, start, _end) in BodyLines::new(body) {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            if fence_closes(trimmed, marker) {
                fence = None;
            }
        } else if let Some(marker) = fence_marker(trimmed) {
            fence = Some(marker);
        } else if let Some(level) = heading_level(line) {
            headings.push((start, level));
        }
    }
    let mut sections = Vec::with_capacity(headings.len());
    for (index, &(start, level)) in headings.iter().enumerate() {
        let raw_end = headings[index + 1..]
            .iter()
            .find(|&&(_, next_level)| next_level <= level)
            .map_or(body.len(), |&(next_start, _)| next_start);
        let end = trim_trailing_eol(&body[start..raw_end]).len() + start;
        sections.push((start, end));
    }
    MarkdownSections {
        body,
        sections,
        next: 0,
    }
}

fn fence_marker(line: &str) -> Option<u8> {
    let marker = *line.as_bytes().first()?;
    (marker == b'`' || marker == b'~')
        .then_some(marker)
        .filter(|marker| line.bytes().take_while(|byte| byte == marker).count() >= 3)
}

fn fence_closes(line: &str, marker: u8) -> bool {
    line.bytes().take_while(|byte| *byte == marker).count() >= 3
}

fn is_heading(line: &str) -> bool {
    heading_level(line).is_some()
}

fn heading_level(line: &str) -> Option<usize> {
    let trimmed = line.trim_start();
    let hashes = trimmed.bytes().take_while(|byte| *byte == b'#').count();
    (1..=6).contains(&hashes).then_some(hashes).filter(|_| {
        trimmed
            .as_bytes()
            .get(hashes)
            .is_some_and(u8::is_ascii_whitespace)
    })
}

fn task_text(line: &str) -> Option<(TaskState, &str)> {
    // The canonical recognizer lives in basalt-parser (ADR-0140 decision
    // 38): `task:` matches exactly the lines the parser/task crate
    // recognize as tasks — same markers, same indent/block-quote rules,
    // same status chars. The todo/done split mirrors the `TaskData`
    // groupings (`is_todo` / `is_done`): open statuses are todo, closed
    // statuses (done, cancelled) are done.
    let checkbox = basalt_parser::recognize_task_line(line)?;
    let state = match checkbox.status {
        TaskStatus::Todo | TaskStatus::InProgress | TaskStatus::OnHold => TaskState::Todo,
        TaskStatus::Done | TaskStatus::Cancelled | TaskStatus::NonTask => TaskState::Done,
    };
    let text = line.get(checkbox.content_start..)?.trim_start();
    Some((state, text))
}

fn task_matches(
    body: &str,
    state: Option<TaskState>,
    terms: &[ScopedTerm],
    flags: MatchFlags,
) -> bool {
    let mut fence = None;
    body.lines().any(|line| {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            if fence_closes(trimmed, marker) {
                fence = None;
            }
            return false;
        }
        if let Some(marker) = fence_marker(trimmed) {
            fence = Some(marker);
            return false;
        }
        task_text(line).is_some_and(|(line_state, text)| {
            state.is_none_or(|expected| expected == line_state)
                && terms.iter().all(|term| term_matches(text, term, flags))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::super::ParsedQuery;

    #[test]
    fn line_and_section_require_all_terms_in_the_same_scope() {
        let parsed = ParsedQuery::parse("line:(alpha beta) section:(Roadmap launch)");
        assert!(parsed.valid);
        assert!(parsed.matches("# Roadmap\n\nalpha beta\nlaunch next", false, false));
        assert!(!parsed.matches("# Roadmap\n\nalpha\nbeta\nlaunch next", false, false));
        assert!(!parsed.matches(
            "# Other\n\nalpha beta\n\n# Roadmap\n\nnothing",
            false,
            false
        ));
    }

    #[test]
    fn block_and_task_operators_are_bounded() {
        let parsed = ParsedQuery::parse("block:(alpha beta) task-todo:ship task-done:release");
        assert!(parsed.matches(
            "alpha beta\n\n- [ ] ship it\n- [x] release it",
            false,
            false
        ));
        assert!(!parsed.matches(
            "alpha\n\nbeta\n\n- [ ] ship it\n- [x] release it",
            false,
            false
        ));
        assert!(!parsed.matches(
            "alpha beta\n\n- [x] ship it\n- [ ] release it",
            false,
            false
        ));
    }

    #[test]
    fn query_without_task_term_matches_any_task_in_the_requested_state() {
        let parsed = ParsedQuery::parse("task-todo:");
        assert!(parsed.matches("- [ ] open item", false, false));
        assert!(!parsed.matches("- [x] closed item", false, false));
        assert!(parsed.matches("1. [ ] numbered task", false, false));
        assert!(!parsed.matches("```md\n- [ ] hidden task\n```", false, false));
    }

    #[test]
    fn task_scope_agrees_with_parser_and_task_crate_both_directions() {
        // ADR-0140 decision 38: `task:` matches exactly the lines the
        // parser/task crate recognize as tasks. Both oracles must agree
        // with search on every corpus line, accepted or rejected, and the
        // todo/done split must follow the parser task's status grouping
        // (`TaskData::is_todo` / `is_done`).
        use basalt_types::TaskStatus as CanonicalStatus;

        let corpus = [
            "- [ ] alpha",
            "* [x] alpha",
            "1. [ ] alpha",
            "12. [X] alpha",
            "  - [/] alpha",
            "\t- [?] alpha",
            "> - [-] alpha",
            ">> - [z] alpha",
            "- [ ]",
            "- [x]alpha",
            "  10. [ ] alpha",
            "+ [ ] alpha",
            "1) [ ] alpha",
            "foo - [ ] alpha",
            "[ ] alpha",
            "- alpha",
            "1. alpha",
            "-- [ ] alpha",
            "-  [ ] alpha",
            "1.  [ ] alpha",
            "- [] alpha",
            "- [xy] alpha",
            "- [\u{00e9}] alpha",
        ];
        let any = ParsedQuery::parse("task:");
        let todo = ParsedQuery::parse("task-todo:");
        let done = ParsedQuery::parse("task-done:");
        for line in corpus {
            let parser_tasks = basalt_parser::extract_metadata(line).tasks;
            let parser_task = parser_tasks.first();
            let task_crate_task = basalt_task::parse_task_line(line);
            assert_eq!(
                parser_task.map(|t| t.status),
                task_crate_task.map(|t| t.status),
                "parser and task crate diverged for {line:?}"
            );
            assert_eq!(
                any.matches(line, false, false),
                parser_task.is_some(),
                "task: diverged from parser for {line:?}"
            );
            let (want_todo, want_done) = match parser_task.map(|t| t.status) {
                Some(
                    CanonicalStatus::Todo | CanonicalStatus::InProgress | CanonicalStatus::OnHold,
                ) => (true, false),
                Some(_) => (false, true),
                None => (false, false),
            };
            assert_eq!(
                todo.matches(line, false, false),
                want_todo,
                "task-todo: diverged for {line:?}"
            );
            assert_eq!(
                done.matches(line, false, false),
                want_done,
                "task-done: diverged for {line:?}"
            );
        }
    }

    #[test]
    fn parenthesized_task_scope_matches() {
        let parsed = ParsedQuery::parse("task:(ship fast)");
        assert!(parsed.valid);
        assert!(parsed.matches("- [ ] ship it fast", false, false));
        assert!(!parsed.matches("- [ ] ship it", false, false));
    }
}
