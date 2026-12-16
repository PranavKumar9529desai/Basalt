# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This repo is **single-context**: one root `GLOSSARY.md` and `docs/adr/`.

## Before exploring, read on demand

- **`GLOSSARY.md`** at the repo root: do not load it whole (it is large); grep the term or section you need and read only that entry.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.

If either is missing, proceed silently — don't flag its absence or suggest creating it upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when a term or decision actually gets resolved.

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms it explicitly avoids.

If the concept you need isn't in the glossary, that's a signal: either you're inventing language the project doesn't use (reconsider), or there's a real gap to note for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0140 dec.7 (views subscribe to exactly the event that names their data and pull on read through the hub), but worth reopening because…_
