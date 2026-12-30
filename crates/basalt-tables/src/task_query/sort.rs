use chrono::NaiveDate;

use basalt_types::TaskData;

use basalt_task::calculate_urgency;

use super::types::TaskSort;

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

/// Compare optional dates: `None` sorts after any `Some` (undated tasks
/// trail dated ones in ascending sorts — Obsidian Tasks semantics).
pub(crate) fn opt_date_cmp(a: &Option<NaiveDate>, b: &Option<NaiveDate>) -> std::cmp::Ordering {
    match (a, b) {
        (Some(x), Some(y)) => x.cmp(y),
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, None) => std::cmp::Ordering::Equal,
    }
}

/// Compare optional dates for a sorted field, keeping undated tasks last in
/// BOTH directions (Obsidian Tasks semantics): only the date order flips
/// with `reverse`, never the dated-vs-undated precedence.
pub(crate) fn date_field_cmp(
    a: &Option<NaiveDate>,
    b: &Option<NaiveDate>,
    reverse: bool,
) -> std::cmp::Ordering {
    match (a, b) {
        (Some(x), Some(y)) => {
            if reverse {
                x.cmp(y).reverse()
            } else {
                x.cmp(y)
            }
        }
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, None) => std::cmp::Ordering::Equal,
    }
}

/// Precomputed, copy-cheap sort keys for one task row (ADR-020 §2 (Schwartzian Transform & Top-K Heap)
/// Schwartzian transform). Built once per task — comparators never
/// recompute urgency, `happens()` or date math during O(N log N) sorting.
#[derive(Clone, Copy)]
pub(crate) struct TaskSortKey<'a> {
    path: &'a str,
    description: &'a str,
    status_name: &'static str,
    line: u32,
    urgency: i32,
    due: Option<NaiveDate>,
    scheduled: Option<NaiveDate>,
    start: Option<NaiveDate>,
    created: Option<NaiveDate>,
    happens: Option<NaiveDate>,
    priority: u8,
}

impl<'a> TaskSortKey<'a> {
    fn build(path: &'a str, task: &'a TaskData, today: NaiveDate) -> Self {
        Self {
            path,
            description: &task.description,
            status_name: task.status.name(),
            line: task.line,
            urgency: calculate_urgency(task, today),
            due: task.due(),
            scheduled: task.scheduled(),
            start: task.start(),
            created: task.created(),
            happens: task.happens(),
            priority: task.priority.numeric(),
        }
    }
}

/// Compare one sort field against precomputed keys. Returns the comparison
/// and whether the direction was already baked in (`true` for date fields,
/// which keep undated tasks last in BOTH directions — the generic
/// `reverse` must not flip that precedence).
pub(crate) fn field_cmp(
    a: &TaskSortKey<'_>,
    b: &TaskSortKey<'_>,
    field: &str,
    reverse: bool,
) -> (std::cmp::Ordering, bool) {
    match field {
        "due" => (date_field_cmp(&a.due, &b.due, reverse), true),
        "scheduled" => (date_field_cmp(&a.scheduled, &b.scheduled, reverse), true),
        "start" => (date_field_cmp(&a.start, &b.start, reverse), true),
        "created" => (date_field_cmp(&a.created, &b.created, reverse), true),
        "happens" => (date_field_cmp(&a.happens, &b.happens, reverse), true),
        "urgency" => (a.urgency.cmp(&b.urgency), false),
        "priority" => (a.priority.cmp(&b.priority), false),
        "status" => (a.status_name.cmp(b.status_name), false),
        "description" => (a.description.cmp(b.description), false),
        "path" => (a.path.cmp(b.path), false),
        "line" => (a.line.cmp(&b.line), false),
        _ => (std::cmp::Ordering::Equal, false),
    }
}

/// Compare two key buffers by the full sort spec list (applied in reverse
/// order — the last `sort by` line is the primary key, matching the previous
/// stable sequential sorts). A final `(path, line)` tie-break keeps output
/// deterministic even though `collect_matching_tasks` iterates a HashMap and its
/// input order is not stable across runs.
pub(crate) fn compare_keys(
    a: &TaskSortKey<'_>,
    b: &TaskSortKey<'_>,
    sorts: &[TaskSort],
) -> std::cmp::Ordering {
    if sorts.is_empty() {
        // Default sort: urgency desc, due asc, priority asc, path asc, line asc.
        return b
            .urgency
            .cmp(&a.urgency)
            .then_with(|| opt_date_cmp(&a.due, &b.due))
            .then_with(|| a.priority.cmp(&b.priority))
            .then_with(|| a.path.cmp(b.path))
            .then_with(|| a.line.cmp(&b.line));
    }
    for sort in sorts.iter().rev() {
        let (mut cmp, handled) = field_cmp(a, b, &sort.field, sort.reverse);
        if !handled && sort.reverse {
            cmp = cmp.reverse();
        }
        if cmp != std::cmp::Ordering::Equal {
            return cmp;
        }
    }
    a.path.cmp(b.path).then_with(|| a.line.cmp(&b.line))
}

/// Build the contiguous sort-key buffer (O(N), once per query).
pub(crate) fn build_sort_keys(
    tasks: &[(String, TaskData)],
    today: NaiveDate,
) -> Vec<TaskSortKey<'_>> {
    tasks
        .iter()
        .map(|(path, t)| TaskSortKey::build(path, t, today))
        .collect()
}

/// Apply an index permutation to a slice in place via cycle-following:
/// `order[k]` = source index that belongs at position k. O(N) swaps, one
/// scratch index vector.
pub(crate) fn apply_permutation(tasks: &mut [(String, TaskData)], order: &[usize]) {
    let n = order.len();
    if n < 2 {
        return;
    }
    // inv[old_index] = target position in the sorted layout. order is a
    // permutation, so inv is well-defined.
    let mut inv = vec![0usize; n];
    for (target, &src) in order.iter().enumerate() {
        inv[src] = target;
    }
    for i in 0..n {
        while inv[i] != i {
            let j = inv[i];
            tasks.swap(i, j);
            inv.swap(i, j);
        }
    }
}


/// Sort borrowed task references by `TaskSort` specs without cloning task data.
pub(crate) fn sort_task_refs<'a>(
    tasks: &mut Vec<(&'a str, &'a TaskData)>,
    sorts: &[TaskSort],
    limit: Option<usize>,
    today: NaiveDate,
) {
    let n = tasks.len();
    let k = limit.map(|k| k.min(n));
    if k == Some(0) {
        tasks.clear();
        return;
    }
    let order = {
        let keys: Vec<TaskSortKey<'_>> = tasks
            .iter()
            .map(|(path, task)| TaskSortKey::build(path, task, today))
            .collect();
        let mut order: Vec<usize> = (0..n).collect();
        let cmp = |&a: &usize, &b: &usize| compare_keys(&keys[a], &keys[b], sorts);
        match k {
            Some(k) if k < n => {
                order.select_nth_unstable_by(k - 1, cmp);
                order[..k].sort_by(cmp);
            }
            _ => order.sort_by(cmp),
        }
        order
    };
    let sorted: Vec<(&str, &TaskData)> = order.into_iter().map(|index| tasks[index]).collect();
    *tasks = sorted;
    if let Some(k) = k {
        tasks.truncate(k);
    }
}

/// Sort a task list according to `TaskSort` specifications.
///
/// ADR-020 §2 (Schwartzian Transform & Top-K Heap) Schwartzian transform: sort fields are pre-evaluated once
/// per task into [`TaskSortKey`]s, then an index permutation is sorted with
/// cheap precomputed-key comparisons — the previous comparator ran
/// `calculate_urgency`, `happens()` and date math on every comparison
/// (O(N log N) recomputations).
///
/// When `limit` is `Some(k)` with `k < n`, applies **top-K selection**
/// (ADR-020 §2 (Schwartzian Transform & Top-K Heap)): `select_nth_unstable_by` partitions in O(N), then only
/// the selected prefix is sorted — O(N + k log k) instead of O(N log N).
/// The partition comparator is a strict total order (see [`compare_keys`]
/// path/line tie-break), which `select_nth_unstable_by` requires.
pub(crate) fn sort_tasks(
    tasks: &mut Vec<(String, TaskData)>,
    sorts: &[TaskSort],
    limit: Option<usize>,
    today: NaiveDate,
) {
    let n = tasks.len();
    let k = limit.map(|k| k.min(n));

    if k == Some(0) {
        tasks.clear();
        return;
    }

    // Phase 1 — pre-evaluate keys (borrowing from the still-stable `tasks`
    // buffer) and order an index permutation with precomputed comparisons.
    let permutation = {
        let keys = build_sort_keys(tasks, today);
        let mut order: Vec<usize> = (0..n).collect();
        let cmp = |&a: &usize, &b: &usize| compare_keys(&keys[a], &keys[b], sorts);
        match k {
            // Top-K: O(N) partial partition, then sort only the winner prefix.
            Some(k) if k < n => {
                order.select_nth_unstable_by(k - 1, cmp);
                order[..k].sort_by(cmp);
            }
            _ => order.sort_by(cmp),
        }
        order
    };
    // Phase 2 — apply the permutation (`order` is a full, valid permutation
    // in both branches: the k winners land in positions 0..k). `keys` is out
    // of scope, so its borrows of `tasks` have ended and elements may move.
    apply_permutation(tasks, &permutation);
    if let Some(k) = k {
        tasks.truncate(k);
    }
}
