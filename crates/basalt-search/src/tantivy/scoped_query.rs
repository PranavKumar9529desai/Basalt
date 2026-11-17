#[derive(Clone, Copy)]
pub(super) enum ScopeKind {
    Line,
    Block,
    Section,
    Task(Option<TaskState>),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum TaskState {
    Todo,
    Done,
}

pub(super) struct ScopedTerm {
    pub lowered: String,
    pub raw: String,
}

const LEAF_PREFIXES: &[(&str, basalt_types::DocumentKind)] = &[
    (":d", basalt_types::DocumentKind::Drawing),
    (":c", basalt_types::DocumentKind::Canvas),
    (":b", basalt_types::DocumentKind::Kanban),
    (":m", basalt_types::DocumentKind::Markdown),
];

pub(super) struct ScopedClause {
    kind: ScopeKind,
    terms: Vec<ScopedTerm>,
}

pub(super) struct ParsedQuery {
    pub terms: Vec<(String, String)>,
    clauses: Vec<ScopedClause>,
    pub leaf_filter: Option<basalt_types::DocumentKind>,
    pub valid: bool,
}

impl ParsedQuery {
    pub fn parse(query: &str) -> Self {
        let trimmed = query.trim_start();
        let mut leaf_filter = None;
        let mut query_to_parse = query;

        for &(prefix, ref kind) in LEAF_PREFIXES {
            if trimmed == prefix {
                leaf_filter = Some(*kind);
                query_to_parse = "";
                break;
            }
            if let Some(rest) = trimmed.strip_prefix(prefix) {
                if rest.starts_with(' ') {
                    leaf_filter = Some(*kind);
                    query_to_parse = rest.trim_start();
                    break;
                }
            }
        }
        let mut terms = Vec::new();
        let mut clauses = Vec::new();
        let mut active_scope: Option<(ScopeKind, Vec<ScopedTerm>)> = None;
        let mut valid = true;

        for token in query_to_parse.split_whitespace() {
            let (lowered, raw) = (token.to_lowercase(), token.to_string());
            if let Some((_, scope_terms)) = active_scope.as_mut() {
                let closes = raw.ends_with(')');
                let content = if closes {
                    raw.trim_end_matches(')')
                } else {
                    raw.as_str()
                };
                if !content.is_empty() {
                    add_term(&mut terms, scope_terms, content);
                }
                if closes {
                    let (kind, scope_terms) = active_scope.take().expect("active scope exists");
                    if scope_terms.is_empty() {
                        valid = false;
                    } else {
                        clauses.push(ScopedClause {
                            kind,
                            terms: scope_terms,
                        });
                    }
                }
                continue;
            }

            let scope_prefix = [
                ("line:(", ScopeKind::Line),
                ("block:(", ScopeKind::Block),
                ("section:(", ScopeKind::Section),
                ("task:(", ScopeKind::Task(None)),
                ("task-todo:(", ScopeKind::Task(Some(TaskState::Todo))),
                ("task-done:(", ScopeKind::Task(Some(TaskState::Done))),
            ]
            .into_iter()
            .find(|(prefix, _)| lowered.starts_with(prefix));
            if let Some((prefix, kind)) = scope_prefix {
                let content = &raw[prefix.len()..];
                let closes = content.ends_with(')');
                let content = if closes {
                    content.trim_end_matches(')')
                } else {
                    content
                };
                let mut scope_terms = Vec::new();
                if !content.is_empty() {
                    add_term(&mut terms, &mut scope_terms, content);
                }
                if closes {
                    if scope_terms.is_empty() {
                        valid = false;
                    } else {
                        clauses.push(ScopedClause {
                            kind,
                            terms: scope_terms,
                        });
                    }
                } else {
                    active_scope = Some((kind, scope_terms));
                }
                continue;
            }

            if let Some((kind, _)) = parse_task_operator(&lowered) {
                let mut task_terms = Vec::new();
                let value = raw.get(raw.find(':').unwrap() + 1..).unwrap_or("");
                if !value.is_empty() {
                    add_term(&mut terms, &mut task_terms, value);
                }
                clauses.push(ScopedClause {
                    kind: ScopeKind::Task(kind),
                    terms: task_terms,
                });
                continue;
            }

            terms.push((lowered, raw));
        }

        if active_scope.is_some() {
            valid = false;
        }
        Self {
            terms,
            clauses,
            leaf_filter,
            valid,
        }
    }

    pub fn has_scopes(&self) -> bool {
        !self.clauses.is_empty() || self.leaf_filter.is_some()
    }

    /// Only line/block/section/task clauses need the stored body re-read;
    /// tag patterns and leaf filters are index-exact.
    #[must_use]
    pub fn has_body_scopes(&self) -> bool {
        !self.clauses.is_empty()
    }

    pub fn matches(&self, body: &str, case_sensitive: bool, whole_word: bool) -> bool {
        let flags = MatchFlags {
            case_sensitive,
            whole_word,
        };
        self.clauses
            .iter()
            .all(|clause| clause.matches(body, flags))
    }
}

fn add_term(
    query_terms: &mut Vec<(String, String)>,
    scoped_terms: &mut Vec<ScopedTerm>,
    raw: &str,
) {
    let lowered = raw.to_lowercase();
    query_terms.push((lowered.clone(), raw.to_string()));
    scoped_terms.push(ScopedTerm {
        lowered,
        raw: raw.to_string(),
    });
}

fn parse_task_operator(token: &str) -> Option<(Option<TaskState>, &str)> {
    [
        ("task-todo:", Some(TaskState::Todo)),
        ("task-done:", Some(TaskState::Done)),
        ("task:", None),
    ]
    .into_iter()
    .find_map(|(prefix, state)| token.strip_prefix(prefix).map(|value| (state, value)))
}

#[derive(Clone, Copy, Default)]
pub(super) struct MatchFlags {
    pub case_sensitive: bool,
    pub whole_word: bool,
}

impl ScopedClause {
    fn matches(&self, body: &str, flags: MatchFlags) -> bool {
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
        let tokens = text
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .filter(|part| !part.is_empty());
        let found = tokens.into_iter().any(|token| {
            if flags.case_sensitive {
                if flags.whole_word {
                    token == query
                } else {
                    token.starts_with(query)
                }
            } else if flags.whole_word {
                token.eq_ignore_ascii_case(query)
            } else {
                token.len() >= query.len() && token[..query.len()].eq_ignore_ascii_case(query)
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
    let trimmed = line.trim_start();
    let marker = trimmed
        .strip_prefix("- ")
        .or_else(|| trimmed.strip_prefix("* "))
        .or_else(|| trimmed.strip_prefix("+ "))
        .or_else(|| {
            let digits = trimmed.bytes().take_while(u8::is_ascii_digit).count();
            let rest = trimmed.get(digits..)?;
            (digits > 0)
                .then(|| rest.strip_prefix(". ").or_else(|| rest.strip_prefix(") ")))
                .flatten()
        })?;
    let checkbox = marker.get(..3)?;
    let state = match checkbox {
        "[ ]" => TaskState::Todo,
        "[x]" | "[X]" => TaskState::Done,
        _ => return None,
    };
    let text = marker.get(3..)?.trim_start();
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
    use super::*;

    #[test]
    fn line_and_section_require_all_terms_in_the_same_scope() {
        let parsed = ParsedQuery::parse("line:(alpha beta) section:(Roadmap launch)");
        assert!(parsed.valid);
        assert!(parsed.matches("# Roadmap\n\nalpha beta\nlaunch next", false, false));
        assert!(!parsed.matches("# Roadmap\n\nalpha\nbeta\nlaunch next", false, false));
        assert!(!parsed.matches(
            "# Other\n\nalpha beta\nlaunch\n\n# Roadmap\n\nnothing",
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
    fn parenthesized_task_scope_matches() {
        let parsed = ParsedQuery::parse("task:(ship fast)");
        assert!(parsed.valid);
        assert!(parsed.matches("- [ ] ship fast today", false, false));
        assert!(!parsed.matches("- [ ] ship today\n- [ ] fast tomorrow", false, false));
    }
}
