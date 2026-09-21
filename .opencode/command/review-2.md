---
description: Two-step review. Step 1: ponytail review applies simplifications. Step 2: code-review verifies — runs lint/typecheck/tests, then the Standards + Spec two-axis review. Optional argument is the fixed point (commit, branch, tag, or HEAD~N); if omitted, pin against the working tree.
---

Simplify first, verify after.

Fixed point: $ARGUMENTS (if empty, review the working tree against HEAD).

## Step 1 — Ponytail: simplify

Load the `ponytail` and `ponytail-review` skills via the skill tool and follow them exactly. Apply the delete-list as edits. Never cut validation, data-loss handling, security, or accessibility; mark corner cuts with `ponytail:` comments.

Report each reduction on one line, ending with `net: -<N> lines possible`.

## Step 2 — Code Review: verify

Run `bun run lint`, `bunx tsc --noEmit`, and the project's test suite. Fix only breakages caused by Step 1.

Then load the `code-review` skill via the skill tool and follow it exactly against the same fixed point. Report whether the reductions held under test.

## Output

```
## 1. Ponytail (applied)
<one line per reduction>
net: -<N> lines possible
## 2. Verification
- lint: <pass/fail>
- typecheck: <pass/fail>
- tests: <pass/fail>
## 3. Code Review
## Standards
<review>
## Spec
<review>
```
