//! DataView conformance suite.
//!
//! Runs a corpus harvested from upstream `blacksmithgu/obsidian-dataview`
//! (pinned commit, MIT — see `tests/dataview/README.md`) against Basalt's DQL
//! parser and engine, and reports a pass/fail matrix per feature area.
//!
//! The checked-in `baseline.json` is a ratchet: the test fails when a case
//! changes status in either direction, so the scoreboard is never stale.
//! Re-bless after an intentional change:
//!
//! ```sh
//! BASALT_CONFORMANCE_BLESS=1 cargo test -p basalt-tables --test dataview_conformance
//! ```
//!
//! Full gap report (normally captured by the test harness):
//!
//! ```sh
//! cargo test -p basalt-tables --test dataview_conformance -- --nocapture
//! ```

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use basalt_tables::{execute_query, DqlError};
use basalt_types::TypedValue;
use basalt_vault::Vault;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const DATAVIEW_COMMIT: &str = "5ad0994ff384cbb797de382e7edff2388141b73a";

// ---------------------------------------------------------------------------
// Corpus
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct QueryCase {
    id: String,
    source: String,
    areas: Vec<String>,
    dql: String,
}

#[derive(Deserialize)]
struct ExprCase {
    id: String,
    source: String,
    areas: Vec<String>,
    expr: String,
    expected: Value,
}

fn corpus_path(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/dataview")
        .join(name)
}

fn load_jsonl<T: for<'de> Deserialize<'de>>(path: &Path) -> Vec<T> {
    let text = std::fs::read_to_string(path)
        .unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()));
    text.lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            serde_json::from_str(line)
                .unwrap_or_else(|e| panic!("bad corpus row in {}: {e}\n{line}", path.display()))
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Pass,
    Fail,
}

#[derive(Debug)]
struct Outcome {
    status: Status,
    kind: &'static str,
    detail: String,
}

impl Outcome {
    fn pass() -> Self {
        Self {
            status: Status::Pass,
            kind: "pass",
            detail: String::new(),
        }
    }

    fn fail(kind: &'static str, detail: impl Into<String>) -> Self {
        Self {
            status: Status::Fail,
            kind,
            detail: detail.into(),
        }
    }
}

struct CaseResult {
    id: String,
    source: String,
    areas: Vec<String>,
    label: String,
    outcome: Outcome,
}

// ---------------------------------------------------------------------------
// Canonical values
//
// Both sides encode to the same tagged JSON. Dates collapse to `YYYY-MM-DD`
// (Basalt has no timezone-aware date; DataView's date-only comparisons are the
// only ones the corpus asserts). Numbers compare with a tolerance because
// JSON round-trips of f64 differ in the last digits.
// ---------------------------------------------------------------------------

const NUMBER_EPSILON: f64 = 1e-9;

fn canon_basalt(value: &TypedValue) -> Value {
    match value {
        TypedValue::Text { value } => json!({ "t": "text", "v": value }),
        TypedValue::Number { value } => json!({ "t": "number", "v": value }),
        TypedValue::Date { value } => json!({ "t": "date", "v": date_only(value) }),
        TypedValue::DateTime { value } => json!({ "t": "date", "v": date_only(value) }),
        TypedValue::Checkbox { value } => json!({ "t": "boolean", "v": value }),
        TypedValue::Link { name, path } => json!({
            "t": "link",
            "path": path,
            "display": name,
            "subpath": Value::Null,
            "embed": false,
        }),
        TypedValue::List { items } => {
            json!({ "t": "list", "v": items.iter().map(canon_basalt).collect::<Vec<_>>() })
        }
        TypedValue::Duration { value } => json!({
            "t": "duration",
            "years": value.years,
            "months": value.months,
            "weeks": value.weeks,
            "days": value.days,
            "hours": value.hours,
            "minutes": value.minutes,
            "seconds": value.seconds,
            "milliseconds": value.milliseconds,
        }),
        TypedValue::Object { value } => {
            let entries: serde_json::Map<String, Value> = value
                .iter()
                .map(|(key, value)| (key.clone(), canon_basalt(value)))
                .collect();
            json!({ "t": "object", "v": entries })
        }
        TypedValue::Null => json!({ "t": "null" }),
    }
}

fn date_only(value: &str) -> &str {
    value.get(..10).unwrap_or(value)
}

fn values_match(expected: &Value, actual: &Value) -> bool {
    match (expected, actual) {
        (Value::Number(a), Value::Number(b)) => match (a.as_f64(), b.as_f64()) {
            (Some(a), Some(b)) => (a - b).abs() <= NUMBER_EPSILON,
            _ => false,
        },
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| values_match(x, y))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(k, v)| b.get(k).is_some_and(|other| values_match(v, other)))
        }
        _ => expected == actual,
    }
}

fn brief(value: &Value) -> String {
    let text = value.to_string();
    if text.chars().count() <= 120 {
        text
    } else {
        let cut: String = text.chars().take(117).collect();
        format!("{cut}...")
    }
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

fn fixture_vault() -> Vault {
    let mut vault = Vault::new();
    // Empty body: expressions must not depend on indexed metadata, matching
    // upstream's `simpleContext()` which has no page in scope.
    vault.add_note("note.md", "");
    vault
}

fn run_query_case(vault: &Vault, case: &QueryCase) -> Outcome {
    if let Err(e) = basalt_parser::parse_query(&case.dql) {
        return Outcome::fail("parse", e.to_string());
    }
    match execute_query(vault, &case.dql) {
        Ok(_) => Outcome::pass(),
        Err(e) => Outcome::fail("runtime", e.to_string()),
    }
}

fn run_expr_case(vault: &Vault, case: &ExprCase) -> Outcome {
    // `TABLE (<expr>)` is the uniform mapping: parenthesized field expressions
    // accept comparison/logical operators, so booleans and values use one shape.
    let dql = format!("TABLE ({})", case.expr);
    let result = match execute_query(vault, &dql) {
        Ok(result) => result,
        Err(DqlError::Parse(e)) => return Outcome::fail("parse", e.to_string()),
        Err(e) => return Outcome::fail("runtime", e.to_string()),
    };
    let Some(row) = result.rows.first() else {
        return Outcome::fail("rows", "expected one row from the fixture note");
    };
    let Some(actual) = row.first() else {
        return Outcome::fail("columns", "expected one column");
    };
    let actual = canon_basalt(actual);
    if values_match(&case.expected, &actual) {
        Outcome::pass()
    } else {
        Outcome::fail(
            "value",
            format!("expected {} got {}", brief(&case.expected), brief(&actual)),
        )
    }
}

// ---------------------------------------------------------------------------
// Baseline
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize)]
struct Baseline {
    dataview_commit: String,
    note: String,
    cases: BTreeMap<String, Status>,
}

fn baseline_path() -> PathBuf {
    corpus_path("baseline.json")
}

fn read_baseline() -> Baseline {
    let text = std::fs::read_to_string(baseline_path())
        .expect("baseline.json missing; run with BASALT_CONFORMANCE_BLESS=1");
    serde_json::from_str(&text).expect("baseline.json is not valid JSON")
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

fn print_report(results: &[CaseResult]) {
    let total = results.len();
    let passed = results
        .iter()
        .filter(|r| r.outcome.status == Status::Pass)
        .count();
    let queries: Vec<&CaseResult> = results.iter().filter(|r| r.id.starts_with('q')).collect();
    let exprs: Vec<&CaseResult> = results.iter().filter(|r| r.id.starts_with('e')).collect();
    let q_pass = queries
        .iter()
        .filter(|r| r.outcome.status == Status::Pass)
        .count();
    let e_pass = exprs
        .iter()
        .filter(|r| r.outcome.status == Status::Pass)
        .count();
    let pct = |pass: usize, all: usize| {
        if all == 0 {
            0.0
        } else {
            pass as f64 * 100.0 / all as f64
        }
    };

    println!("\n=== DataView conformance (upstream {DATAVIEW_COMMIT}) ===");
    println!(
        "queries     {q_pass:3}/{:<3} pass ({:.0}%)",
        queries.len(),
        pct(q_pass, queries.len())
    );
    println!(
        "expressions {e_pass:3}/{:<3} pass ({:.0}%)",
        exprs.len(),
        pct(e_pass, exprs.len())
    );
    println!(
        "total       {passed:3}/{total:<3} pass ({:.0}%)",
        pct(passed, total)
    );

    let mut areas: BTreeMap<&str, (usize, usize)> = BTreeMap::new();
    for result in results {
        for area in &result.areas {
            let entry = areas.entry(area.as_str()).or_insert((0, 0));
            entry.1 += 1;
            if result.outcome.status == Status::Pass {
                entry.0 += 1;
            }
        }
    }
    let mut areas: Vec<(&str, usize, usize)> =
        areas.into_iter().map(|(a, (p, t))| (a, p, t)).collect();
    areas.sort_by(|a, b| {
        let ra = a.1 as f64 / a.2 as f64;
        let rb = b.1 as f64 / b.2 as f64;
        ra.total_cmp(&rb).then_with(|| a.0.cmp(b.0))
    });

    println!("\n--- feature gaps (pass/total, worst first) ---");
    for (area, pass, all) in areas {
        if pass == all {
            println!("  {area:22} {pass}/{all}");
        } else {
            println!("  {area:22} {pass}/{all}   <-- gap");
        }
    }

    let failures: Vec<&CaseResult> = results
        .iter()
        .filter(|r| r.outcome.status == Status::Fail)
        .collect();
    if !failures.is_empty() {
        println!("\n--- failing cases (first 20 of {}) ---", failures.len());
        for result in failures.iter().take(20) {
            println!(
                "  [{} {}] {} :: {} ({})",
                result.id,
                result.source,
                result.label.replace('\n', " "),
                result.outcome.kind,
                result.outcome.detail.replace('\n', " ")
            );
        }
    }
    println!();
}

// ---------------------------------------------------------------------------
// Test
// ---------------------------------------------------------------------------

#[test]
fn dataview_conformance() {
    let vault = fixture_vault();
    let queries: Vec<QueryCase> = load_jsonl(&corpus_path("queries.jsonl"));
    let expressions: Vec<ExprCase> = load_jsonl(&corpus_path("expressions.jsonl"));

    let mut results: Vec<CaseResult> = Vec::with_capacity(queries.len() + expressions.len());
    for case in &queries {
        results.push(CaseResult {
            id: case.id.clone(),
            source: case.source.clone(),
            areas: case.areas.clone(),
            label: case.dql.clone(),
            outcome: run_query_case(&vault, case),
        });
    }
    for case in &expressions {
        results.push(CaseResult {
            id: case.id.clone(),
            source: case.source.clone(),
            areas: case.areas.clone(),
            label: case.expr.clone(),
            outcome: run_expr_case(&vault, case),
        });
    }

    print_report(&results);

    let observed: BTreeMap<String, Status> = results
        .iter()
        .map(|r| (r.id.clone(), r.outcome.status))
        .collect();

    if std::env::var_os("BASALT_CONFORMANCE_BLESS").is_some() {
        let baseline = Baseline {
            dataview_commit: DATAVIEW_COMMIT.to_string(),
            note: "Ratchet for crates/basalt-tables/tests/dataview_conformance.rs. \
                   Re-bless with BASALT_CONFORMANCE_BLESS=1 after an intentional change."
                .to_string(),
            cases: observed,
        };
        std::fs::write(
            baseline_path(),
            serde_json::to_string_pretty(&baseline).expect("serialize baseline"),
        )
        .expect("write baseline.json");
        println!(
            "blessed {} cases into {}",
            results.len(),
            baseline_path().display()
        );
        return;
    }

    let baseline = read_baseline();
    assert_eq!(
        baseline.dataview_commit, DATAVIEW_COMMIT,
        "baseline was generated from a different DataView commit; re-run tools/dataview-conformance/generate.sh"
    );

    let mut regressions = Vec::new();
    let mut improvements = Vec::new();
    let mut missing = Vec::new();
    for (id, status) in &observed {
        match baseline.cases.get(id) {
            None => missing.push(id.clone()),
            Some(previous) if previous != status => {
                if *status == Status::Pass {
                    improvements.push(id.clone());
                } else {
                    regressions.push(id.clone());
                }
            }
            Some(_) => {}
        }
    }
    let stale: Vec<&String> = baseline
        .cases
        .keys()
        .filter(|id| !observed.contains_key(*id))
        .collect();

    if regressions.is_empty() && improvements.is_empty() && missing.is_empty() && stale.is_empty() {
        return;
    }

    let mut message = String::from("DataView conformance baseline changed.\n");
    if !regressions.is_empty() {
        message.push_str(&format!("  regressions (pass -> fail): {regressions:?}\n"));
    }
    if !improvements.is_empty() {
        message.push_str(&format!(
            "  improvements (fail -> pass): {improvements:?}\n"
        ));
    }
    if !missing.is_empty() {
        message.push_str(&format!("  cases missing from baseline: {missing:?}\n"));
    }
    if !stale.is_empty() {
        message.push_str(&format!(
            "  baseline cases no longer in corpus: {stale:?}\n"
        ));
    }
    message.push_str(
        "Update the ratchet with:\n  \
         BASALT_CONFORMANCE_BLESS=1 cargo test -p basalt-tables --test dataview_conformance\n",
    );
    panic!("{message}");
}
