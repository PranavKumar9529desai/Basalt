---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker).
disable-model-invocation: true
---

# To Tickets

Break a plan, spec, or conversation into a set of **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

The issue tracker and triage label vocabulary should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path, an issue number or URL) as an argument, fetch it and read its full body and comments.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Ticket titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you're touching.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each ticket its **blocking edges**: the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet. Split it **before publishing** into a three-stage chain with blocking edges: an **expand ticket** (no blockers) adds the new form beside the old so nothing breaks; **migrate tickets** (each blocked by the expand ticket) move call sites over in batches sized by blast radius (per package, per directory), keeping CI green batch to batch because the old form still exists; a **contract ticket**, blocked by every migrate batch, deletes the old form once no caller remains. When even the batches can't stay green alone, keep the same expand → migrate → contract sequence but let the batches share an integration branch that all block a final integrate-and-verify ticket; green is promised only there. Put those blocking edges on the tickets so the task graph, not a verbal convention, enforces the order.

For every ticket, also decide its **ownership** before publishing, because each ticket becomes the delegated prompt for exactly one implementer:

- **Owned paths** — the paths this implementer writes.
- **Read-only paths** — cross-cutting files other tickets own; readable, never writable.

There is **exactly one writer per path** on any frontier. Cross-cutting files (root steering file, shared checks, hooks, CI config) belong to one integration ticket and are read-only for every other implementer. If two tickets both need a path, apply the expand → migrate → contract split above before publishing so the shared path has one writer at a time.

The delegated prompt points at the steering file in the child's own worktree with a **relative path** (`./AGENTS.md`), never an absolute path into the main checkout, so the child reads the rules of the branch it is changing. The generic finish contract stays in that steering file; only ticket-specific facts (owned paths, read-only paths, integration base, seam) go in the prompt. Both templates below therefore carry an **Ownership** line and a **Steering** line.

### 4. Quiz the user

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

Iterate until the user approves the breakdown.

### 5. Publish the tickets to the configured tracker

Publish the approved tickets. **How** depends on the tracker `/setup-matt-pocock-skills` configured; the tickets are the same either way, only the shape of the blocking edges changes:

- **Local files** → write one file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` in dependency order (blockers first). Each file's "Blocked by" lists the numbers/titles it depends on. Use the per-ticket file template below: one ticket per file, never a single combined file.
- **A real issue tracker (GitHub, Linear, …)** → publish one issue per ticket in dependency order (blockers first) so each ticket's blocking edges can reference real identifiers. Use the platform's native blocking relationship where it has one; otherwise set each ticket's "Blocked by" to the blocking issues. If the source was an existing issue, make each ticket its sub-issue (tracker doc's operation). Apply the `ready-for-agent` triage label unless instructed otherwise; the tickets are agent-grabbable by construction.

Work the **frontier**: any ticket whose blockers are all done. For a purely linear chain that means top to bottom.

Do NOT close or modify any parent issue.

<local-ticket-template>

# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Ownership:** **Owned (writable):** the paths this ticket owns. **Read-only:** cross-cutting paths other tickets own — read but never edit. Exactly one writer per path.

**Steering:** read `./AGENTS.md` in your own worktree — a relative path, never an absolute path into the main checkout.

**Blocked by:** the numbers/titles of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

</local-ticket-template>

<issue-template>

## Parent

A reference to the parent issue on the tracker (if the source was an existing issue, otherwise omit this section).

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Ownership

- **Owned (writable):** the paths this ticket owns.
- **Read-only:** cross-cutting paths owned by other tickets — read but never edit.
- Exactly one writer per path.

## Steering

Read `./AGENTS.md` in your own worktree — a relative path, never an absolute path into the main checkout.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.

</issue-template>

In either form, ticket descriptions contain no stale file paths or code snippets: they go stale fast, and the only paths a ticket states are the ownership line's paths, which are its contract rather than implementation detail. The single exception is a prototype decision: if a prototype encoded a decision more precisely than prose can (state machine, reducer, schema, type shape), inline that decision-rich part and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.
