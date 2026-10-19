# Rust Backend & Quality ADR Violations

## 1. ADR-023 & CONVENTIONS.md §11: Error Hardening and Typed Errors

**Invariant:**
- Production crates and command handlers MUST use typed error enums (`thiserror` / `AppError`) and error propagation with `?`.
- NO bare `.unwrap()` or `.expect()` calls on fallible production paths in library crates.

### Confirmed Violations

1. **`crates/basalt-kanban/src/parse/mod.rs:158`**
   - **Code:** `.unwrap()` in kanban parser on token slice parsing.
   - **Issue:** Panic hazard on malformed kanban YAML frontmatter or headers.

2. **`crates/basalt-parser/src/frontmatter.rs:215`**
   - **Code:** `let first = key.chars().next().unwrap();`
   - **Issue:** Panics if a frontmatter key string is empty.

3. **`crates/basalt-search/src/tantivy/scoped_query.rs:77, 129`**
   - **Code:** `raw.get(raw.find(':').unwrap() + 1..).unwrap_or("");`
   - **Issue:** Panics if scoped query format does not contain expected colon character.

4. **`crates/basalt-vault/src/vault.rs:88`**
   - **Code:** `.expect("every cached note path is interned");`
   - **Issue:** Panic hazard in core vault path caching lookup.

5. **`crates/basalt-wasm/graph-wasm/src/lib.rs:91`**
   - **Code:** `edge_buf.as_ref().expect("EDGE_BUF not allocated; call graph_alloc_edges first");`
   - **Issue:** WASM panic on unallocated edge buffer call.

6. **`crates/basalt-search/src/tantivy/snippets.rs:165`**
   - **Code:** `let last_end = merged.last().unwrap().end;`
   - **Issue:** Direct panic if `merged` slice is empty.

7. **`plugins/host/src/registry_adapter.rs:44, 55, 63`**
   - **Code:** `self.subs.lock().expect("registry mutex poisoned")`
   - **Issue:** Unhandled lock poisoning crash in WASM plugin host adapter.
