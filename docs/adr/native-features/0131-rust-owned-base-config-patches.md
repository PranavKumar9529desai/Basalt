# ADR-0131: Rust-owned typed config patches for base views

**Decision (TL;DR):** Every toolbar edit to a base view is applied as a typed config patch by the native config engine. The renderer never writes base YAML.

**Date:** 2026-11-21
**Status:** Accepted

## Context

A base file is a vault asset whose YAML must preserve unknown keys, key order, and property-id canonicalization across edits. Toolbar controls for sort, group, filter, properties, results, and view lifecycle all edit the same document. Letting each control patch YAML in the renderer would scatter serialization rules across the frontend and make byte-stable round-trips and write validation impossible to guarantee in one place.

## Decision

Toolbar actions produce one typed config patch each. The native config engine validates the patch, applies it to the parsed base view, and serializes the whole document. An omitted field leaves a setting unchanged; an explicit null clears it. Filter expressions are validated through the same expression parser the query engine uses before the patch is written.

The rejected alternative was a renderer-side YAML patcher. It was smaller per control but moved canonicalization and unknown-key preservation into every call site.

## Consequences

- Unknown keys, key order, and canonical property ids survive every toolbar edit.
- Invalid filter expressions are rejected before the document changes, so a base leaf never enters a query error state because of a typo.
- The config patch contract is the seam for toolbar tests: assert written document bytes and the next query result.
- Adding a new toolbar setting means extending one typed contract and one serializer rather than teaching another component to edit YAML.
