# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This repo is **single-context**: one root `GLOSSARY.md` and `docs/adr/`.

## Before exploring, read on demand

- **`ARCHITECTURE.md`** at the repo root: the always-required current ownership map (`BasaltHost`, `VaultRuntime`/`AppHub`, `DocumentAuthority`, `ViewStateRegistry`, workspace, data flow, persistence tiers, Rust invariants, reuse triage). Read it before any design or code change; it is not a lazy doc.
- **`GLOSSARY.md`** at the repo root: do not load it whole (it is large); grep the term or section you need and read only that entry.
- **`docs/adr/`**: read the index and ADRs that touch the area you're about to work in.

If a domain glossary/ADR is missing, proceed silently — don't flag its absence or suggest creating it upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when a term or decision actually gets resolved.

## ADR status is not implementation status

An ADR marked `Status: proposed` can already be implemented in code (e.g. where `Cost claims: yes` is waiting on a archived benchmark verification). Check the implementation in code and the ADR's current/amended/superseded banner before treating a decision as unlanded or rejected. If code and ADR conflict, report the conflict and update the ADR/architecture map rather than implementing a third model.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms it explicitly avoids.

If the concept you need isn't in the glossary, that's a signal: either you're inventing language the project doesn't use (reconsider), or there's a real gap to note for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR or `ARCHITECTURE.md`, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0140 dec.7 (views subscribe to exactly the event that names their data and pull on read through the hub), but worth reopening because…_
