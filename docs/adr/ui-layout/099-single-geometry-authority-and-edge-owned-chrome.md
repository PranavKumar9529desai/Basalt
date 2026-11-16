# ADR-099: One geometry authority — the rendered workspace tree owns chrome

- **Status:** Accepted
- **Date:** 2026-11-16
- **Supersedes:** ADR-092 (frame-owned window chrome)
- **Amends:** ADR-087 §6 (CSS-grid header row), ADR-043 (dock `headerActions`)
- **Related:** ADR-025 (split tree), ADR-077 (entry architecture)

## Context

Basalt had two geometry authorities. The serialized pane tree was rendered
inside `WorkspaceFrame`, a CSS grid with four columns and a 40px band row, plus
an absolute caption overlay and an absolute band hairline. Chrome that belongs
to a region — the right-dock toggle, the caption gutter, the header rule — was
lifted to the frame and the regions compensated: `BandTrailingGap`, a
`pr-[166px]` reservation on the right dock strip, a per-pane hairline clone, and
a JS pass (`useTabChrome`) that measured tab boxes to paint separators and the
active-tab melt.

Obsidian cannot express this class of drift because the rendered tree *is* the
serialized tree: every `WorkspaceItem` owns `containerEl`, an inline size, and
the chrome that belongs to it (`entry.js:97491`, `:177045`). Concretely:

- The window is one flex row of regions — ribbon, left split, root split, right
  split, right ribbon (`entry.js:177045`, `.workspace { display:flex }`
  `app-1.14.4.css:6651`). There is no grid and no band row.
- Each tab stack owns a 40px header: `tabHeaderContainer` → inner tabs,
  `new-tab`, `spacer`, `tab-list` (`entry.js:98247-98300`).
- Dock toggles are single elements re-parented into the header at the window
  edge (`entry.js:178831-178856`); their CSS is header-local
  (`app-1.14.4.css:7456-7486`).
- Caption space is a padding on the top-right header (`mod-top-right-space`,
  `app-1.14.4.css:4391-4413`), not a window-level strip.
- Dividers are absolute 3px handles with a 1px border; they spend no layout
  width (`app-1.14.4.css:6712-6770`).

## Decision

The rendered workspace tree is the only layout authority. One flex row of
regions, each spanning the full height, each owning its header and the chrome
that header displays. The two exceptions are true window overlays: the fixed
caption titlebar and the fixed status bar.

Rules:

1. **No cross-region band element.** `WorkspaceFrame` is `ribbon | leftDock |
   root | rightDock`; every header paints its own bottom rule. There is no
   `HeaderBandRule`, no grid band row, and no row-spanning hairline. The
   ribbon paints its 44x40 corner cell as a band cell and starts its vertical
   seam at y=40, so the toggle shares the dock's icon row instead of sitting in
   a bordered square (Obsidian's `margin-top: var(--header-height)` plus a
   `::before` cell with only a bottom border).
2. **The right-dock toggle follows Obsidian's platform branch.** On
   Linux/Windows hidden titles it stays in the top-right pane header in both
   dock states; on macOS it moves into the right dock's top tab header while
   the dock is open (`updateFrameless`). `MacTrafficLightInset` follows the
   same edge-owner rule for the 36px macOS overhang.
3. **Caption space is owned by the header on the window's trailing edge**,
   rendered as `--sat-chrome-caption-gutter`: the right dock header while it is
   open, the top-right pane while it is closed, independent of the toggle host.
   The titlebar overlay draws only the caption buttons.
4. **Headers are self-contained.** A tab header renders its own border and
   active-tab treatment; separators and corner fillets are CSS, not measured
   geometry. No JS reads `getBoundingClientRect` to draw chrome.
5. **Views own their toolbars.** The dock does not inject a view header or
   header actions; `ViewDescriptor.headerActions` is deleted. A view that needs
   controls renders them in its own body.
6. **Stacked dock groups form a resizable split.** Each group carries a
   normalized vertical share (`DockGroupState.size`), serialized with the dock
   and rendered through the same `SplitPane` as pane splits, so the sidebar
   stacks resize like Obsidian's `WorkspaceSplit` children.
7. **Geometry metrics follow the recovered contract:** side dock default width
   300px, clamp 200px…80% of the frame, collapse below 50px; split drag minimum
   200px; root tab basis/width 200px, max 320px, `min-width:0`, height 39px so
   it meets the header rule; tab strip inset 8px + 6px. The active tab paints
   top and side edges only — an open bottom, no hairline — and side-dock tabs
   are 28×28 rounded squares. Ribbon items start 8px below the band with a 4px
   gap and mark the active item with a background, not an edge bar. An inactive
   tab's close button is `display:none` until hover, so it costs no width.
   Top band cells are window-drag regions; interactive children are explicitly
   no-drag.

## Deliberate divergences

- **Tab overflow keeps a readable floor.** The strip hides tabs past a
  70px-per-tab budget and the chevron lists every tab; Obsidian shrinks all
  tabs to slivers instead. The chevron already lists the full tab set, so the
  strip is the only place the two models differ.
- **The left dock carries a vault footer.** Clicking the vault opens a compact
  menu of registered vaults (current one checked) plus a `Manage vaults…`
  entry into the existing `vault:switch` modal; settings uses
  `app:open-settings`. Obsidian's help action is omitted because Basalt has no
  in-app help surface.
- **No right ribbon.** Obsidian 1.14 still constructs `rightRibbon`, but CSS
  hides `.workspace-ribbon.mod-secondary` unconditionally
  (`app-1.14.4.css:4806`), so the visible window has no right rail either.
- **The dock slide is width-only.** The panel content is pinned at its
  committed width while the column animates; opacity stays 1. Fading a dense
  header during a width animation makes Chromium blend the old and new
  backing stores, which reads as doubled icons and ghost text.

## Verification

- `apps/desktop/src/renderer/app-shell/workspaceChrome.test.tsx` asserts the
  toggle cardinality and host: exactly one toggle, always in the top-right
  pane on Linux/Windows and in the dock header on macOS while open; the caption
  inset always follows the trailing edge.
- `scripts/agent/scenarios/chrome-edges.ts` clicks the live toggle and checks
  both states through `workspace_chrome`; `chrome-shot.ts` captures the
  rendered header, and `corner-shot.ts` asserts the ribbon seam starts below
  the band (`borderRightWidth: 0px` on the ribbon root).
- `packages/ui/src/components/dock/dockWidth.test.ts` covers the 80% / 200px
  bounds; `features/tabs/store/core/docks.test.ts` covers collapsing an empty
  dock, group size normalization, and reopening an emptied dock.
- `bun run lint`, `bunx tsc --noEmit`, and the tab/dock/chrome suites cover the
  removed APIs (`HeaderBandRule`, `BandEdgeGaps`, `useTabChrome`,
  `ViewHeaderActionsType`).

## Consequences

- Chrome ownership is visible in the JSX: a control lives where it is drawn,
  and the edge role is a prop, not an absolute overlay.
- The frame no longer needs dock state, so a column split cannot duplicate a
  window control.
- Tab header decoration drops an O(tabs) measurement pass on every tab change
  and resize.
- A side dock with no tabs closes itself, so the edge toggle always has a
  header to live in.
