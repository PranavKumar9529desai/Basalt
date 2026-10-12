# T5: Fast Vault Note Linter on Save

- **Type**: task
- **Status**: open
- **Blocked by**: none

## Question

Run a deterministic sub-millisecond Rust format pass on note save covering the highest-value lint rules.

## Context

Source: obsidian-linter by platers (1,190,058 downloads, 295 TS files). Inspected src/main.ts (RulesRunner with lint on save and paste, diff-match-patch to editor changes), src/rules.ts (RuleType enum YAML HEADING FOOTNOTE CONTENT SPACING PASTE, Rule class with applyAfterIgnore on protected ranges), src/rules-registry.ts (rule registration).

Full parity (80 plus rules) is out of scope for one person. Ship the five highest-value deterministic rules natively: trailing-whitespace trim, consecutive-blank-lines collapse, heading blank-line spacing, YAML frontmatter key sort, list marker normalization.

## Deliverable

- New module crates/basalt-vault/src/linter.rs with pure string transforms, one function per rule, composable in fixed order.
- Settings toggle per rule, default on for whitespace rules, default off for YAML sort.
- Hook into existing note write path before disk write.
- Rust unit tests per rule plus round-trip idempotency test.

## Resolution

Unresolved.
