# ADR-092: Workspace chrome ownership ladder

- **Status:** Superseded by ADR-099
- **Date:** 2026-11-03
- **Supersedes:** the per-pane placement of window controls in `PaneTopBar`
- **Related:** ADR-025 (split layout tree), ADR-043 (side dock), ADR-077 (entry
  architecture), ADR-087 (hierarchical layout tree)

## Context

A 2-pane split rendered **two** right-dock toggles and **two** caption-gutter
reservations, both driven by the single `docks.right.collapsed` boolean, plus a
permanent "split right" button on every pane.

Cause: `PaneTopBar` — documented as the *per-pane* top bar — mounted
window-scoped chrome in its `rightSlot` and subscribed to dock state. Because
`PaneRenderer` recursion (`PaneRenderer.tsx`) renders one bar per leaf, every
window-scoped control multiplied by the pane count. Nothing in the type system,
the store, or the linter distinguished pane chrome from window chrome, so the
duplication was structural, not a typo.

Obsidian cannot express this bug: nodes own live DOM elements and layout changes
*relocate* them. `Workspace` creates `leftSidebarToggleButtonEl` /
`rightSidebarToggleButtonEl` once (`entry.js:175495`, `:175523`) and
`updateFrameless` re-parents them into whichever tab-header container sits at the
window edge, guarded by `if (tabHeaderContainerEl !== e_parentElement)`
(`entry.js:178788-178866`). The edge cells are marked `mod-top-left-space` /
`mod-top-right-space` (`entry.js:178780-178787`). Split right/down is a context
menu action and a command (`entry.js:70641-70645`, `:176072-176082`), never
chrome.

## Decision

Every chrome element has exactly one legal owner, and each level may mount only
its own chrome:

| level | owns | count |
|---|---|---|
| window / frame (`WorkspaceFrame`, ribbon, `StatusBar`) | caption buttons, left dock toggle (ribbon), right dock toggle, band hairline, ribbon seam | exactly 1 |
| root split (band geometry) | caption + trailing gutter reservation for the edge cells | 1 per edge |
| tab group / pane (`PaneTopBar`, `TabsBar`) | its tabs, `+`, overflow menu, pane-scoped split actions | 1 per pane |
| leaf (`LeafHeader`) | title, back/forward, `view-actions` | 1 per leaf |

Rules:

1. **Window-owned controls render in the frame.** The right-dock toggle is
   `RightDockToggle`, mounted once through `WorkspaceFrame.bandTrailing`.
2. **Edge roles are computed from the layout tree**, not guessed per component:
   `bandEdgePaneIds(root)` (`features/tabs/lib/layoutTree.ts`) returns the
   leftmost/rightmost top-edge leaf — the basalt form of Obsidian's
   `mod-top-*-space`. Only the top-right pane reserves the trailing gutter
   (`BandTrailingGap`), and only while the right dock is collapsed; when the dock
   is open the dock's top group owns that cell (`DockGroup`).
3. **Pane chrome never reads window state.** `docks` / `dockSetCollapsed` are
   banned in `PaneTopBar`, `TabsBar`, `PaneRenderer` and `LeafHeader` by the
   `basalt/no-window-chrome-in-panes` lint rule. Reading window state there is
   what pulls the control in.
4. **Actions that act on one pane are menu items, not permanent chrome.** Split
   right/down live in the tab-strip overflow menu.

## Verification

- `apps/desktop/src/renderer/app-shell/workspaceChrome.test.tsx` asserts exactly
  one `[data-workspace-control="dock-right"]` for a 2-pane split and zero inside
  any pane (fails on the pre-ADR code).
- `layoutTree.test.ts` covers the band-edge walk (single leaf, side-by-side,
  stacked rows, nested).
- `scripts/platform/chrome-metrics.mjs` gains `workspaceControls.count === 1` so a live
  window is checked too.

## Consequences

- Dock state fans out to one subscriber (the frame), not N panes.
- Per-pane `rightSlot`, the caption-gutter padding, and the macOS traffic-light
  spacer hack leave `PaneTopBar`; the bar is now purely a tab-group surface.
- Adding a new window control has one obvious home; adding it to a pane fails
  lint and the cardinality test.
