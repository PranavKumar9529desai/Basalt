# ADR Violations Audit Report

Machine-classified, human-verified ADR violations discovered across the Basalt
codebase with the `jevify` classification workflow.

## Methodology

- **Engine:** `judge_batch` with frozen classification rubrics per cluster.
- **Scope:** 1,335 candidate units across frontend (`apps/desktop/src/renderer`,
  `packages/ui/src`, `packages/editor/src`) and backend
  (`crates/basalt-napi/`, `crates/`, `plugins/`).
- **Escalation:** flagged units were read directly and exact lines verified
  against ADR contracts and `CONVENTIONS.md`.

> **Re-verified 2026-10-25.** Every finding was re-read against the ADR text, the
> conventions, the oxlint rules and the surrounding code. The original pass
> treated "code exists at this line" as "violation"; that produced 22 findings
> that are not violations at all (19 false, 3 parroting a rule the conventions
> do not contain). Counts below are the corrected ones and replace the earlier
> numbers (which also overstated several clusters: 20 vs 12, 13 vs 9, 13 vs 7).

## Findings

| Cluster | Key ADRs | Scanned | Listed | **True** | False | Deliberate | Closed | Report |
|---|---|---|---|---|---|---|---|---|
| **UI & Styling** | ADR-001, ADR-002 | 179 | 16 | **12** | 3 | 1 | 0 | [01](./01-ui-styling-violations.md) |
| **Architecture & State** | ADR-004, ADR-031 | 395 | 12 | **2** | 10 | 0 | 0 | [02](./02-architecture-state-violations.md) |
| **Storage & I/O** | ADR-057, ADR-063 | 307 | 9 | **1** | 5 | 0 | 3 | [03](./03-storage-io-violations.md) |
| **Editor & Markdown** | ADR-073, ADR-066 | 211 | 4 | **2** | 0 | 2 | 0 | [04](./04-editor-coordination-violations.md) |
| **Rust Backend** | ADR-023, ADR-069 | 243 | 7 | **2** | 1 | 4 | 0 | [05](./05-rust-backend-violations.md) |
| **Total** | | 1,335 | **48** | **19** | **19** | **7** | **3** | |

Legend: **True** = violates the rule as written · **False** = rule does not say
that, code already complies, or the site is an explicit exemption · **Deliberate**
= deviation with a concrete engineering reason (documented exempt class, native
window chrome, provable panic invariant, or a product decision) · **Closed** =
genuinely violated at audit time and fixed since.

## What the re-verification changed

1. **`01` — two findings were the documented exemptions.** `CONVENTIONS.md` §5.3
   explicitly allows raw elements for modal backdrops and `InlineTitle`, and
   oxlint's `basalt/no-raw-button-in-apps` enforces exactly that list.
2. **`02` — the rule was invented.** §1.5 permits `store.ts if single file` and
   ADR-004 says `store/` *or* `store.ts`. Ten of twelve findings evaporate. The
   real invariant is *one store per feature*, which two features break.
3. **`03` — the rubric was wrong.** ADR-063's step 2 is literally
   `std::fs::write / rename / remove`. Atomic temp+rename is a quality
   improvement, not a requirement; every cited site implements all four steps.
4. **`04` — ADR-073 contradicts itself.** Its Decision demands CM6 transactions,
   its Implementation Notes prescribe flush → disk → reload. The task path follows
   the notes.
5. **`05` — guarded panics are permitted.** `docs/conventions/rust.md` allows
   `expect` for a provable invariant; five of seven sites have a local guard.

## Known doc debt

- **ADR-073** needs its Decision and Implementation Notes reconciled.
- **ADR-002** should carry the same `apps/`-scope caveat as the lint rule that
  enforces it, or the four `packages/ui` raw-element findings become fixed-by-rule.
- **§3.2** should say whether a feature may own a second, non-overlapping store.
