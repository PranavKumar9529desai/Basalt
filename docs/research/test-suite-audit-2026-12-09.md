# Test-suite audit — 2026-12-09

Inventory of the TypeScript test suite at the integration tip, produced by measuring every test file (assertions, mock usage, DOM rendering) and classifying by proxy signals. Buckets are triage, not verdicts: the sampled audit summarized below (per-file checks of the fault each test kills) refines the dom-render and wiring-majority buckets file by file. The mechanical half of that audit — the shrink-only ledger over the same dom-render and wiring-majority signals — is `scripts/checks/check-test-scope.mjs`, run by `bun run lint`.

## Totals

- Test files measured: 443
- expect( assertions: 9231; toHaveBeenCalled* assertions: 807 (8.7%)
- Files importing @testing-library/react: 91
- Files with 3+ vi.mock sites: 16

## Buckets (primary classification)

| Bucket | Files | Meaning |
|---|---:|---|
| pure-proxy | 205 |
| editor-core | 126 |
| dom-render | 91 |
| wiring-majority | 16 |
| mock-heavy | 5 |

Priority: editor-core > dom-render > wiring-majority > mock-heavy > pure-proxy. A file appears in exactly one bucket; cross-membership is noted in the wiring table.

## By area

| Area | dom-render | editor-core | mock-heavy | pure-proxy | wiring-majority |
|---|---|
| apps/desktop | 67 | 0 | 5 | 136 | 13 |
| packages/* | 4 | 0 | 0 | 46 | 3 |
| packages/editor | 0 | 126 | 0 | 0 | 0 |
| packages/ui | 19 | 0 | 0 | 7 | 0 |
| scripts | 1 | 0 | 0 | 13 | 0 |
| oxlint-plugins | 0 | 0 | 0 | 1 | 0 |
| crates | 0 | 0 | 0 | 2 | 0 |

## DOM-render files by package

- apps/desktop: 67
- packages/ui: 19
- packages/utils: 2
- packages/keybindings: 1
- packages/views: 1
- scripts/checks: 1

## Wiring-majority files (26 files; called >= half of expects, expects >= 5), excluding editor-core

| File | expects | called | ratio | rtl |
|---|---:|---:|---:|---|
| packages/ui/src/components/theme-preview/useThemePickerNavigation.test.ts | 11 | 11 | 1 | yes |
| apps/desktop/src/renderer/features/vault/components/FileRecoveryModal.test.tsx | 6 | 6 | 1 | yes |
| apps/desktop/src/renderer/features/bases/components/BasesToolbar.test.tsx | 5 | 5 | 1 | yes |
| apps/desktop/src/renderer/shared/events/AppEventBridge.test.ts | 38 | 35 | 0.92 | no |
| apps/desktop/src/renderer/features/editor/lib/focusBody.test.ts | 9 | 8 | 0.89 | no |
| packages/keybindings/tests/useKeybindingScope.test.ts | 8 | 7 | 0.88 | yes |
| apps/desktop/src/renderer/shared/events/vaultChangeIngress.test.ts | 28 | 24 | 0.86 | no |
| apps/desktop/src/renderer/features/onboarding/hooks/useObsidianImport.test.tsx | 5 | 4 | 0.8 | yes |
| apps/desktop/src/renderer/features/graph/lib/interactions.test.ts | 18 | 14 | 0.78 | no |
| packages/keybindings/tests/scope.test.ts | 10 | 7 | 0.7 | no |
| packages/utils/src/eventListener.test.ts | 10 | 7 | 0.7 | yes |
| apps/desktop/src/renderer/shared/hooks/useDebouncedDocument.test.tsx | 15 | 10 | 0.67 | yes |
| apps/desktop/src/renderer/features/vault/hooks/useVaultController.test.ts | 51 | 33 | 0.65 | yes |
| apps/desktop/src/renderer/shared/actions/quitFlush.test.ts | 8 | 5 | 0.63 | no |
| apps/desktop/src/renderer/shared/benchmarks/host.test.ts | 8 | 5 | 0.63 | no |
| apps/desktop/src/renderer/app-shell/WindowControls.test.tsx | 10 | 6 | 0.6 | yes |
| apps/desktop/src/renderer/features/drawing/lib/defaultLibraries.test.ts | 5 | 3 | 0.6 | no |
| apps/desktop/src/renderer/features/editor/lib/registry.test.ts | 34 | 20 | 0.59 | no |
| apps/desktop/src/renderer/features/tabs/lib/paneSash.test.ts | 28 | 16 | 0.57 | no |
| packages/utils/src/disposable.test.ts | 27 | 15 | 0.56 | no |
| apps/desktop/src/renderer/shared/hooks/workspacePersistence.test.ts | 9 | 5 | 0.56 | no |
| apps/desktop/src/renderer/shared/services/clipboardService.test.ts | 9 | 5 | 0.56 | no |
| packages/views/src/__tests__/useDebouncedDocument.test.ts | 11 | 6 | 0.55 | yes |
| apps/desktop/src/renderer/shared/services/workspaceSnapshotWriter.test.ts | 19 | 10 | 0.53 | no |
| apps/desktop/src/renderer/features/canvas/lib/canvasDrop.test.ts | 10 | 5 | 0.5 | no |
| packages/utils/src/cancellation.test.ts | 10 | 5 | 0.5 | no |

## Sampled human audit (rubric: name the fault it kills)

Metrics alone over-flag in both suspect buckets. Sampled verdicts:

- DOM-render sample (12 files across packages/ui and apps/desktop, bases excluded): keep 9, transform 2, delete-candidate 1. Keeps include security-contract tests invisible to markup heuristics (sandbox attributes, never-asset:// routing, inert raw-source rendering), an 80%-pure-parsing file with only a render tail, renderHook-only domain tests, and a class assertion encoding a reproduced dead-buttons regression. The one delete-candidate asserts only default/variant row counts and classes. Two transforms are partial: extract real behaviour (hydration race, numeric CSS invariants) and drop source-text (css.toContain) blocks.
- Wiring-majority sample (8 of 26 files): keep 5, transform 3, delete 0. Keeps are callback-as-output seams — controlled hooks whose callback is their only output, editor transactions, and persist seams guarding against lost edits — where mock-call assertions ARE the behaviour. Genuine transforms (a modal over a fully mocked hook, an event bridge with sixfold-repeated call counts, the forwarding tail of a controller hook) keep their scenario matrices and change assertion style to fake-recorded state.

Sub-patterns metrics cannot see: security-contract attribute asserts, callback-as-output hooks, fakes recording observable frames/writes, reproduced-bug class asserts, and incidentally-RTL files stapling pure logic to a render tail. Verdicts belong per test block, not per file bucket.

Consequence for the ledger: test-scope.baseline.json freezes the current population; additions are a deliberate ledger decision at review (the §14.6 exception path made mechanical), and shrinkage is forced by the stale-entry failure. The buckets above are the review queue for that shrinkage, in the order: genuine transforms first (fake-state assertions), presentational-only blocks second, callback-as-output and security-contract files last (expected to stay ledgered).

## Method and caveats

- Signals per file: expect( count, toHaveBeenCalled* count, @testing-library/react import, vi.mock/vi.fn sites, line count. No test was executed for this audit; classification is by assertion shape, refined by sampled reading.
- Metrics cannot see intent: a DOM test asserting a security contract (sandbox attributes) is keep-class, while a presentational test asserting static text is delete/transform-class. The sampled audit summarized above records those judgments; `scripts/checks/check-test-scope.mjs` enforces only the mechanical ledger half of the method described here.
- Rust suites are counted in the companion census (integration tip: 1,359 #[test] in crates/ vs 27 files under tests/); this inventory covers the TS runner population the lint gate governs.
