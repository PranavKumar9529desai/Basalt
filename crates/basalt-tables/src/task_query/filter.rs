use chrono::NaiveDate;

use super::deps::TaskDepIndex;
use super::types::TaskFilter;
use basalt_types::TaskData;

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

/// ASCII fast-path, case-insensitive `contains`. Zero allocation for the
/// common ASCII case (byte-window scan + `eq_ignore_ascii_case`, ADR-023);
/// falls back to Unicode-aware (allocating) matching if either side has
/// non-ASCII text, preserving the old `to_lowercase().contains()` semantics.
pub(crate) fn contains_ignore_case(haystack: &str, needle: &str) -> bool {
    if haystack.is_ascii() && needle.is_ascii() {
        needle.is_empty()
            || (needle.len() <= haystack.len()
                && haystack
                    .as_bytes()
                    .windows(needle.len())
                    .any(|w| w.eq_ignore_ascii_case(needle.as_bytes())))
    } else {
        haystack.to_lowercase().contains(&needle.to_lowercase())
    }
}

/// ASCII fast-path, case-insensitive equality; Unicode-aware fallback.
pub(crate) fn equals_ignore_case(a: &str, b: &str) -> bool {
    if a.is_ascii() && b.is_ascii() {
        a.eq_ignore_ascii_case(b)
    } else {
        a.to_lowercase() == b.to_lowercase()
    }
}

/// A filter with its per-task work hoisted OUT of the retain loop
/// (ADR-023): `value_lower` and the normalized status target are computed
/// once per query, not once per task — the old `matches_filter` rebuilt
/// `filter.value.to_lowercase()` for every task, one heap allocation per
/// task per filter.
pub(crate) struct PreparedFilter<'a> {
    field: &'a str,
    op: &'a str,
    value: &'a str,
    value_lower: String,
    /// Normalized status name ("in progress" → "in_progress"); only
    /// meaningful when `field == "status"`.
    status_target: Option<&'a str>,
}

pub(crate) fn prepare_filter(filter: &TaskFilter) -> PreparedFilter<'_> {
    let value_lower = filter.value.to_lowercase();
    let status_target = (filter.field == "status").then(|| {
        let lowered = value_lower.replace(' ', "_");
        match lowered.as_str() {
            "in_progress" => "in_progress",
            "on_hold" => "on_hold",
            // Common cases map to the wire spelling; anything else keeps
            // its trimmed original (same semantics as the old normalizer).
            _ => filter.value.trim(),
        }
    });
    PreparedFilter {
        field: &filter.field,
        op: &filter.op,
        value: &filter.value,
        value_lower,
        status_target,
    }
}

/// Apply a single filter predicate to a task (allocation-free hot path).
/// `path` is the source file's vault-relative path (needed for
/// path/folder/filename predicates).
pub(crate) fn matches_prepared(path: &str, task: &TaskData, pf: &PreparedFilter<'_>) -> bool {
    matches_prepared_with_deps(path, task, pf, None)
}

pub(crate) fn matches_prepared_with_deps(
    path: &str,
    task: &TaskData,
    pf: &PreparedFilter<'_>,
    deps: Option<&TaskDepIndex>,
) -> bool {
    match pf.field {
        "status" => match pf.op {
            // Parser-emitted semantics — exclude done AND cancelled.
            "done" => task.is_done(),
            "not_done" => task.is_todo(),
            // Name comparison, normalized ("in progress" → "in_progress").
            _ => {
                let target = pf.status_target.unwrap_or_else(|| pf.value.trim());
                match pf.op {
                    "equals" => task.status.name() == target,
                    "not_equals" => task.status.name() != target,
                    _ => false,
                }
            }
        },
        "priority" => {
            let priority_name = task.priority.name();
            match pf.op {
                "equals" => priority_name == pf.value_lower.as_str(),
                "not_equals" => priority_name != pf.value_lower.as_str(),
                "above" => {
                    // "above X" means numeric rank < X's rank.
                    let target_rank = priority_rank_from_name(&pf.value_lower);
                    task.priority.numeric() < target_rank
                }
                "below" => {
                    let target_rank = priority_rank_from_name(&pf.value_lower);
                    task.priority.numeric() > target_rank
                }
                _ => false,
            }
        }
        "due" => compare_date_field(task.due, pf.op, pf.value),
        "scheduled" => compare_date_field(task.scheduled, pf.op, pf.value),
        "start" => compare_date_field(task.start, pf.op, pf.value),
        "created" => compare_date_field(task.created, pf.op, pf.value),
        "happens" => compare_date_field(task.happens(), pf.op, pf.value),
        "description" => match pf.op {
            "includes" => contains_ignore_case(&task.description, pf.value),
            "equals" => equals_ignore_case(&task.description, pf.value),
            _ => false,
        },
        "tags" => {
            let tag = pf.value.trim_start_matches('#');
            match pf.op {
                "includes" => task.tags.iter().any(|t| {
                    let t_clean = t.trim_start_matches('#');
                    t_clean == tag
                        || (t_clean.starts_with(tag) && t_clean[tag.len()..].starts_with('/'))
                }),
                _ => false,
            }
        }
        "path" => match pf.op {
            "includes" => contains_ignore_case(path, pf.value),
            "equals" => equals_ignore_case(path, pf.value),
            _ => false,
        },
        "folder" => {
            let folder = path.rfind('/').map(|i| &path[..i]).unwrap_or("");
            match pf.op {
                "includes" => contains_ignore_case(folder, pf.value),
                "equals" => equals_ignore_case(folder, pf.value),
                _ => false,
            }
        }
        "filename" => {
            let name = path
                .rsplit('/')
                .next()
                .unwrap_or(path)
                .trim_end_matches(".md");
            match pf.op {
                "includes" => contains_ignore_case(name, pf.value),
                "equals" => equals_ignore_case(name, pf.value),
                _ => false,
            }
        }
        "depends_on" => match pf.op {
            "exists" => !task.depends_on.is_empty(),
            "is_empty" => task.depends_on.is_empty(),
            _ => false,
        },
        "recurrence" => match pf.op {
            "exists" => task.recurrence.is_some(),
            "is_empty" => task.recurrence.is_none(),
            "includes" => task
                .recurrence
                .as_deref()
                .map(|r| contains_ignore_case(r, pf.value))
                .unwrap_or(false),
            _ => false,
        },
        "is_blocked" | "blocked" => match pf.op {
            "equals" => deps.is_some_and(|d| d.is_blocked(task)) == (pf.value == "true"),
            "exists" => deps.is_some_and(|d| d.is_blocked(task)),
            "is_empty" => deps.is_none_or(|d| !d.is_blocked(task)),
            _ => false,
        },
        "is_blocking" | "blocking" => match pf.op {
            "equals" => deps.is_some_and(|d| d.is_blocking(task)) == (pf.value == "true"),
            "exists" => deps.is_some_and(|d| d.is_blocking(task)),
            "is_empty" => deps.is_none_or(|d| !d.is_blocking(task)),
            _ => false,
        },
        _ => false,
    }
}

/// Thin shim over [`prepare_filter`] + [`matches_prepared`]; used by the
/// unit tests. The production hot loop calls `matches_prepared` directly
/// with a pre-lowered `PreparedFilter`.
#[cfg(test)]
pub(crate) fn matches_filter(path: &str, task: &TaskData, filter: &TaskFilter) -> bool {
    matches_prepared(path, task, &prepare_filter(filter))
}

/// Compare an optional date field against a filter value.
pub(crate) fn compare_date_field(field: Option<NaiveDate>, op: &str, value: &str) -> bool {
    let target = match NaiveDate::parse_from_str(value, "%Y-%m-%d") {
        Ok(d) => d,
        Err(_) => return false,
    };
    match (field, op) {
        (None, "is_empty") => true,
        (None, _) => false,
        (Some(d), "equals") | (Some(d), "on") => d == target,
        (Some(d), "not_equals") => d != target,
        (Some(d), "before") => d < target,
        (Some(d), "on_or_before") => d <= target,
        (Some(d), "after") => d > target,
        (Some(d), "on_or_after") => d >= target,
        (Some(_), "exists") => true,
        _ => false,
    }
}

/// Map priority name to numeric rank for "above"/"below" comparisons.
pub(crate) fn priority_rank_from_name(name: &str) -> u8 {
    match name {
        "highest" => 0,
        "high" => 1,
        "medium" => 2,
        "none" => 3,
        "low" => 4,
        "lowest" => 5,
        _ => 3,
    }
}
