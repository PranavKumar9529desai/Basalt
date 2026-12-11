---
name: basalt-ui
description: "Build or change interactive controls in packages/ui, or consume its primitives from features/shared/app-shell. Use when touching src/components/ui adapter modules, picking a @ui-sdk/react component, or wiring Button/Select/Slider/Menu/Dialog/Tooltip/Calendar and kin into a surface."
---

# Building UI controls with the UI SDK seam

Basalt's primitives are adapters: `packages/ui/src/components/ui/*.tsx` wraps
`@ui-sdk/react` / `@ui-sdk/core` (pinned exact in the root catalog) and bakes in
`--sat-*` tokens. Consumers import the adapter from
`@workspace/ui/components/ui/<name>` and never the vendor package.

Upstream authoring guidance is vendored verbatim at `.agents/skills/ui-sdk/`
(source: `vercel-labs/ui`, `packages/core/skills/ui-sdk`, matching the
`0.1.0-beta.24` pin). Do not edit those files; this overlay is the Basalt seam
map on top of them. Worked examples live in `docs/conventions/frontend.md`
("UI SDK primitives").

## Seam map

- **Vendor imports live only in adapter modules** under
  `packages/ui/src/components/ui/`. Lint rejects `@ui-sdk/*` anywhere else —
  in the renderer (any direct `@radix-ui/*` too) and in `packages/ui` outside
  the adapters (`no-ui-sdk-imports-in-apps` in
  `oxlint-plugins/basalt-architecture.mjs`, ADR-0136).
- An adapter exposes the surface callers already use (compound parts, `data-slot`,
  token classes) and absorbs vendor idioms at the seam — nullable values, string
  states, arrays — so features never see them.
- Missing wrapper? Add the adapter in `packages/ui/src/components/ui/` first,
  then consume it. Never hand-roll a dialog, menu, select, or tooltip in a feature.
- `packages/ui/` never calls `invoke()`, holds no business state, and mounts no
  providers for the vendor library (see cheat-sheet).

## Read the version-matched docs first

The installed package ships its docs; they are the API for the pinned version:

1. `node_modules/@ui-sdk/react/docs/llms.txt` — the index. Start here.
2. `node_modules/@ui-sdk/react/docs/components/<name>.md` — the page for the
   component you are using. **Read it before using any prop you have not seen.**
3. Never read `dist/*.js` or compiled output. If docs and `.d.ts` types disagree,
   write a small test that tries it (upstream skill, `references/testing.md`).

Online docs (ui-sdk.dev) describe the latest release, not the pin — prefer the
installed copy.

## Decision order

1. **Ready module first.** If `@ui-sdk/react/<name>` ships the control, adapt it.
2. **Compose behaviors.** Only when no module fits, build from `@ui-sdk/core`
   behaviors (upstream `references/create-component.md`); search `core.md` by
   heading, never read it whole.
3. **Agent-ready + test, always.** Name every control (`aria-label` or its label
   part) and add the agent test from upstream `references/agent-ready.md`.

## Cheat-sheet (silent failures live here)

- **`@layer ui-sdk;` first.** Basalt's global stylesheet (`App.css`) opens with
  the bare declaration `@layer ui-sdk;`, above the Tailwind import — that is
  the form in use, not an `@import "@ui-sdk/core/layer.css"`. First position
  matters because layer order is fixed where a layer is first declared: the
  bare declaration claims the lowest-priority slot for `ui-sdk`, so Tailwind
  utilities and unlayered adapter styles win over vendor defaults. Moving the
  declaration below Tailwind (or dropping it) makes vendor styles override
  ours with no error.
- **Bracket form for valued attributes.** Tailwind arbitrary variants need the
  bracket form: `data-[selected]:…`, `data-[state=open]:…`. The bare form
  (`data-selected:`) generates nothing and fails silently. Boolean state
  attributes are fine bare: `data-open`, `data-checked`, `data-disabled`.
- **Logical sides.** Popup `side`/`align` take `start`/`end` (RTL-aware). Do not
  use `inline-start`/`inline-end` — accepted by the vendor, wrong here.
- **No Portal/Positioner parts.** ui-sdk popups render in place in the top layer;
  there are no `Portal`/`Positioner` parts to import or adapt. Don't invent them
  from Base UI habits.
- **No providers.** ui-sdk needs none — no `TooltipProvider`, no theme/direction
  provider. Do not mount one in the shell or in an adapter.
- **`render` prop, no `nativeButton`.** Change a part's element with `render`
  (element or `(props, state) => node`). ui-sdk has no `nativeButton` prop — that
  is a Base UI-ism; passing it is silently ignored.
- **Slider values are arrays.** `value`/`onValueChange` carry `number[]` even for
  one thumb; the adapter surface is array-native, so a single-thumb caller
  passes `[value]` and reads `[next]` (see `SettingSlider`, which converts to
  its scalar prop at its own seam).
- **Select placeholder goes on the root**, and a single select's value is
  `T | null` (`null` = nothing selected / cleared). Absorb the null at the seam:
  expose the caller's empty state outward, never leak `null` into feature state.
- **Checkbox indeterminate is a string value**: `defaultChecked="indeterminate"`
  or controlled `checked="indeterminate"`, plus `data-indeterminate` styling. It
  is not a boolean and not `aria-checked` alone.
- **Calendar values are ISO strings** (`"2026-12-10"`), never `Date` objects.
  The calendar adapter has no today helper and no vendor `todayDate` reaches
  callers: pass today's ISO string via the adapter's `today` prop, or omit it
  and the adapter defaults to the browser's today.
- **Popups render in place.** No `z-50`, no `overflow`/`position` fixes, no
  portal wrappers. If a popup is clipped, the ancestor is the bug (a clickable
  card/link wrapping the trigger also steals its clicks — keep popups outside).
- **Menu actions: item-level `onSelect` on the wrapper surface.** Callers use
  `DropdownMenuItem`/`ContextMenuItem` with `onSelect` (or `onClick`); the
  vendor root `onAction` stays inside the adapter and is not exposed. Async
  `onSelect` keeps the item pending (`data-pending`) until the promise settles.

## Performance rules (same as always, now with teeth)

- Virtualize lists over ~100 rows; never mount a popup/menu/tooltip primitive per
  row. At most one tooltip per row, only for what the row cannot show.
- Lazy-load heavy modules/panels (`lazy()` + `Suspense`); adapters stay light —
  no domain constants or heavy deps re-exported from a component module.
- Typing surfaces (palette, switcher, search inputs): prove with `frame_probe`
  via the agent layer, not by feel. See `basalt-agent-tools`.

## Verification

Docs-only changes still run the gates; adapter changes run them plus behavior:

```bash
bun run lint                                      # architecture + context-doc gates
cd apps/desktop && bun run typecheck
bun run test:bounded -- <adapter interface tests> # the component's bounded tests
bun run agent:dev --replace
bun run agent:run scripts/agent/scenarios/ui-primitives-smoke.ts  # Chromium smoke
bun run agent:screenshot --surface <name>         # visual sign-off
bun run agent:stop -- --force
```

Compilation alone is not proof: assert runtime behavior (open state, selection,
Escape, focus) in the smoke scenario or a bounded test.

## Pin discipline

- `@ui-sdk/react` and `@ui-sdk/core` are pinned exact (`0.1.0-beta.24`) in the
  root catalog — no `^`, no ranges.
- Upgrading is a `chore(ui):` commit: read the upstream changelog for the bump,
  re-vendor `.agents/skills/ui-sdk/` in the same commit
  (`npx skills add vercel-labs/ui --skill ui-sdk`), and update this overlay's
  cheat-sheet if any silent-failure rule changed.
- If an upgrade is blocked by side effects beyond the adapter seam, stop and
  report; do not loosen the pin to make it install.


## T27 Agent Decision Rules (pointer-style, context-doc caps)

- **toggle vs segmented vs radio**: radio is a no-go (no shipped adapter); toggle owns pressed semantics via Toggle adapter; segmentedControl is the shipped adapter for single-select rows (basalt/no-bridge-token-classes guards token classes).

- **combobox policy**: ship the autocomplete adapter (FilterValueInput) as the canonical surface; use combobox/autocomplete adapters for typed input; never hand-roll portal/positioning logic — the adapter absorbs it.

- **alert-dialog semantics**: ConfirmDialog on the alert-dialog adapter uses explicit `data-agent-confirm` sentences; pending actions refuse Escape; destructive deletals surface inline errors rather than silent close. `data-agent-confirm` gates immediate destructive actions (see AC1 guardrail).

- **per-row mount budget**: at most one popup/menu/tooltip per data row outside virtualization; virtualized per-row tooltips are accepted per ADR-0136; closed menu/popover per row is a no-go.

- **sat-token baking rules**: adapters bake `--sat-*` tokens (basalt/no-bridge-token-classes enforces this). No shadcn token classes (`bg-primary`, etc.) in adapter string/className literals or `cn()`/`cva()` templates. The guardrail passes on the real tree when adapters use `--sat-*` exclusively.

- **SearchInput is the only search field**: all search-like inputs should resolve to the canonical SearchInput adapter; no clone constructions (PaneFilterInput, inline clones) — they are guardrailed away.

- **Context-doc caps**: each rule name cited here exists in `basalt-architecture.mjs` exports and is enforced by `bun run lint` on the real tree; additions stay within the existing budget (shorten elsewhere in the same file only if forced, owned paths only).
