/**
 * Editor test utilities — public export surface (`@workspace/editor/test-utils`)
 * so test helpers used by multiple packages live in ONE implementation instead
 * of per-package stubs.
 *
 * Internal editor tests reach the same helpers via `../_helpers` (which
 * re-exports this barrel), so nothing in `tests/` changes.
 */
export * from "./test-utils/collector";
