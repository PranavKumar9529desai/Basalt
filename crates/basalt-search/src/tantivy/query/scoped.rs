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
                    .all(|term| term_matches(&block, term, flags))
            }),
            ScopeKind::Section => markdown_sections(body).any(|section| {
                self.terms
                    .iter()
                    .all(|term| term_matches(&section, term, flags))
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
                } else if flags.whole_word {
                    token.eq_ignore_ascii_case(query)
                } else {
                    token.len() >= query.len()
                        && token
                            .get(..query.len())
                            .is_some_and(|prefix| prefix.eq_ignore_ascii_case(query))
                }
            });
        if !found {
            return false;
        }
    }
    has_query
}

fn markdown_blocks(body: &str) -> impl Iterator<Item = String> + '_ {
    let mut blocks = Vec::new();
    let mut current = Vec::new();
    let mut fence = None;
    for line in body.lines() {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            current.push(line);
            if fence_closes(trimmed, marker) {
                fence = None;
                blocks.push(current.join("\n"));
                current.clear();
            }
        } else if let Some(marker) = fence_marker(trimmed) {
            if !current.is_empty() {
                blocks.push(current.join("\n"));
                current.clear();
            }
            current.push(line);
            fence = Some(marker);
        } else if line.trim().is_empty() {
            if !current.is_empty() {
                blocks.push(current.join("\n"));
                current.clear();
            }
        } else if is_heading(line) {
            if !current.is_empty() {
                blocks.push(current.join("\n"));
                current.clear();
            }
            blocks.push(line.to_string());
        } else {
            current.push(line);
        }
    }
    if !current.is_empty() {
        blocks.push(current.join("\n"));
    }
    blocks.into_iter()
}

fn markdown_sections(body: &str) -> impl Iterator<Item = String> + '_ {
    let lines: Vec<_> = body.lines().collect();
    let mut headings = Vec::new();
    let mut fence = None;
    for (index, line) in lines.iter().enumerate() {
        let trimmed = line.trim_start();
        if let Some(marker) = fence {
            if fence_closes(trimmed, marker) {
                fence = None;
            }
        } else if let Some(marker) = fence_marker(trimmed) {
            fence = Some(marker);
        } else if let Some(level) = heading_level(line) {
            headings.push((index, level));
        }
    }

    headings
        .iter()
        .enumerate()
        .map(|(index, &(start, level))| {
            let end = headings[index + 1..]
                .iter()
                .find(|(_, next_level)| *next_level <= level)
                .map_or(lines.len(), |(next, _)| *next);
            lines[start..end].join("\n")
        })
        .collect::<Vec<_>>()
        .into_iter()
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
