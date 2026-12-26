---
name: basalt-ui
description: "Build or change interactive controls in packages/ui, or consume its primitives from features/shared/app-shell. Use when touching vanilla-primitive mounts, picking a @ui-sdk/core primitive, or wiring Button/Select/Slider/Menu/Dialog/Tooltip and kin into a surface."
---

# Building UI controls with the UI SDK seam

Basalt's primitives are framework-free vanilla DOM mounts in
`packages/ui/src/components/ui/vanilla-primitive/` over pinned
`@ui-sdk/core` (exact `0.1.0-beta.24` in the root catalog), with `--sat-*`
tokens baked in. There is no first-party React, JSX, `@ui-sdk/react`, or
adapter layer: first-party UI is pure Vanilla TypeScript/DOM (ADR-0151).
Consumers import mounts from
`@workspace/ui/components/ui/vanilla-primitive` and the agent bridge from
`@workspace/ui/components/ui/agent`; never import `@ui-sdk/*` directly.

Upstream authoring guidance is vendored verbatim at `.agents/skills/ui-sdk/`
(source: `vercel-labs/ui`, matching the `0.1.0-beta.24` pin). Do not edit those
files; this overlay is the Basalt seam map on top of them. Worked examples
live in `docs/conventions/frontend.md` ("UI SDK primitives").

## Seam map

- **Vendor imports live only in two seams** under
  `packages/ui/src/components/ui/`: `vanilla-primitive/renderer-adapter.ts`
  owns every private `@ui-sdk/core/renderer` import (all other files in
  `vanilla-primitive/` import primitives from `@ui-sdk/core/<name>` and
  renderer bindings only through `shared.ts`/`renderer-adapter.ts`), and
  `agent.ts` owns `@ui-sdk/core/agent`. Lint
  `basalt/no-ui-sdk-imports-in-apps` rejects `@ui-sdk/*` anywhere else —
  renderer or package (ADR-0136/0151).
- **Mounts bind real DOM parts.** Each mount creates a real element, creates
  its `@ui-sdk/core` primitive, binds slots with `instance.part` +
  `mountSlot`, and exposes `{ element, instance, update, setAttributes,
  destroy }` (or a dialog/menu/popover handle). Options must reach both the
  DOM and the primitive/agent state; author `attributes` merge with primitive
  attributes and win on conflict.
- **Exports are explicit.** Add a mount under
  `packages/ui/src/components/ui/vanilla-primitive/` and export it (with
  option/control types) from `vanilla-primitive/index.ts`. `package.json`
  exposes only `./components/ui/vanilla-primitive` and
  `./components/ui/agent` for UI primitives; the other `components/ui/*.ts`
  helpers are package-private and imported by relative path inside
  `packages/ui`.
- Missing wrapper? Build the mount in `vanilla-primitive/` first, then consume
  it. Never hand-roll a dialog, menu, select, tooltip, or other interactive
  control in a feature, and never add a React/JSX/`@ui-sdk/react` adapter.
- `packages/ui/` never calls `invoke()`, holds no business state, and mounts
  no providers.

## Read the version-matched docs first

The installed package ships its docs; they are the API for the pinned version:

1. `node_modules/@ui-sdk/core/docs/llms.txt` — the index/core docs. Start here.
2. `node_modules/@ui-sdk/core/docs/core.md` — behaviors and guides. Search by
   heading; it is large.
3. `node_modules/@ui-sdk/core/docs/agents.md` — `createAgent` snapshot/act
   surface, permissions, and marks.
4. `node_modules/@ui-sdk/core/skills/ui-sdk/` and the vendored
   `.agents/skills/ui-sdk/references/` — component, testing, and agent-ready
   checklists (upstream; do not edit the vendored copy).

Never read `dist/*.js` or compiled output. If docs and `.d.ts` types disagree,
write a small test that tries it (upstream `references/testing.md`). Online
docs (ui-sdk.dev) describe the latest release, not the pin — prefer the
installed copy.

## Decision order

1. **Existing mount or ready primitive first.** Check
   `vanilla-primitive/index.ts` and `packages/ui/README.md`; if
   `@ui-sdk/core/<name>` ships the control, wrap that primitive in
   `vanilla-primitive/`.
2. **Compose behaviors.** Only when no module fits, build from `@ui-sdk/core`
   behaviors (upstream `references/create-component.md`); search `core.md` by
   heading, never read it whole.
3. **Agent-ready + test, always.** Name every control (`aria-label` or its
   label part), pass control state through the correct API (root slot props
   vs primitive options), and add agent-surface coverage from upstream
   `references/agent-ready.md`.

## Cheat-sheet (silent failures live here)

- **`@layer ui-sdk;` first.** Basalt's global stylesheet (`App.css`) opens with
  the bare declaration `@layer ui-sdk;`, above the Tailwind import — that is
  the form in use, not an `@import "@ui-sdk/core/layer.css"`. First position
  matters because layer order is fixed where a layer is first declared: the
  bare declaration claims the lowest-priority slot for `ui-sdk`, so Tailwind
  utilities and unlayered mount styles win over vendor defaults. Moving the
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
  provider. Do not mount one in the shell or in a mount.
- **No `render`/`nativeButton` props on vanilla mounts.** Those are framework
  adapter idioms. Vanilla mounts bind real DOM elements directly; ui-sdk has no
  `nativeButton` prop — passing it is silently ignored.
- **Input control flags live on the root slot.** `input`'s `disabled`,
  `readOnly`, and `required` are root slot props (`instance.part("root", …)`),
  not primitive options; `type` is a native DOM attribute. Forward initial and
  updated values to both the root slot and DOM attributes so the agent surface
  and DOM never diverge. Author `attributes`/`setAttributes` still apply.
- **Vendor shapes differ from mount options.** Slider's vendor state is
  `number[]`, checkbox indeterminate is the string `"indeterminate"`, Select
  values are nullable (`null` = nothing selected/cleared), and the input
  primitive's control props are root slot props. Follow the `Vanilla*Options`
  types and keep vendor shapes inside the mount.
- **Checkbox indeterminate is a string value**: `defaultChecked="indeterminate"`
  or controlled `checked="indeterminate"`, plus `data-indeterminate` styling. It
  is not a boolean and not `aria-checked` alone.
- **Calendar is not a UI SDK mount here.** Basalt's calendar is the native
  `@fullcalendar/core` engine (ADR-0151); do not add a `mountVanillaCalendar`
  or React calendar adapter.
- **Popups render in place.** No `z-50`, no `overflow`/`position` fixes, no
  portal wrappers in callers. If a popup is clipped, the ancestor is the bug (a
  clickable card/link wrapping the trigger also steals its clicks — keep popups
  outside).
- **Menu actions stay on the wrapper surface.** `mountVanillaMenu` entries use
  item-level `onSelect` or the mount's `onAction`; the vendor root `onAction`
  stays inside the mount and is not exposed to callers.

## Performance rules

- Virtualize lists over ~100 rows; never mount a popup/menu/tooltip primitive per
  row. At most one tooltip per row, only for what the row cannot show.
- Lazy-load heavy modules/panels at the feature boundary (`await import()`);
  mounts stay light — no domain constants or heavy deps re-exported from a
  primitive module.
- Typing surfaces (palette, switcher, search inputs): prove with `frame_probe`
  via the agent layer, not by feel. See `basalt-agent-tools`.

## Verification

Docs-only changes still run the gates; mount changes run them plus behavior:

```bash
bun run lint                                      # architecture + context-doc gates
cd apps/desktop && bun run typecheck
bun run test:bounded -- packages/ui/src/components/ui/vanilla-primitive.agent.test.ts \
  packages/ui/src/components/ui/vanilla-primitive.input.test.ts \
  packages/ui/src/components/ui/popup-placement.test.ts   # bounded package tests
bun run agent:dev --replace
bun run agent:run scripts/agent/scenarios/ui-primitives-smoke.ts  # Chromium smoke
bun run agent:screenshot --surface <name>         # visual sign-off
bun run agent:stop -- --force
```

Compilation alone is not proof: assert runtime behavior (open state, selection,
Escape, focus, disabled/readOnly/required/type state) in the bounded test or
smoke scenario. Do not run the full suite from an agent session; the
orchestrator/CI owns one full pass.

## Pin discipline

- `@ui-sdk/core` is pinned exact (`0.1.0-beta.24`) in the root catalog — no `^`,
  no ranges. `@ui-sdk/react` is removed from the workspace and must not return;
  `packages/ui/package.json` exports only `@ui-sdk/core`.
- Upgrading is a `chore(ui):` commit: read the upstream changelog for the bump,
  re-vendor `.agents/skills/ui-sdk/` in the same commit
  (`npx skills add vercel-labs/ui --skill ui-sdk`), update this overlay's
  cheat-sheet if any silent-failure rule changed, and re-run the
  `vanilla-primitive` agent parity tests plus the `ui-primitives-smoke`
  scenario. `.agents/skills/ui-sdk/` remains upstream verbatim — never edit it
  locally; Basalt-specific guidance belongs only in this overlay.
- If an upgrade is blocked by side effects beyond the renderer adapter seam,
  stop and report; do not loosen the pin to make it install.

## Agent surface (ui-sdk `createAgent`) — preserve it when building mounts

- Registration is automatic: ui-sdk parts publish a descriptor (label, value/pressed/open, items, pending/error, actions) as they mount. You don't register manually — but you CAN sever it: rendering a lookalike div/button instead of binding the vendor part, swallowing options/props, or deriving state internally makes the control invisible or stateless to `ui_snapshot`/`ui_act`.
- Preserve: real vendor root/part bindings, constant accessible name, pressed/value/open/checked pass-through, dialog `buttons`/`pending`/`error`, listbox `items` (Select), disabled/readOnly/required root state. Input options that the SDK defines as root slot props must be passed there, not only as DOM attributes.
- Bridge rules live in the renderer, not mounts: one `createAgent` before first render (`ensureUiBridge`, mutate-gated); ui-package tests use raw `createAgent` from `./agent` with a flippable `allow`.
- Destructive steps: `mountConfirmDialog` adds an explicit `data-agent-confirm` sentence for destructive actions; call sites can supply clearer sentences via options/attributes. Never add `data-agent-hidden`/`-secret` to hide broken UI — reserved for genuinely sensitive values.
- New mount checklist: real vendor parts bound via `instance.part` + `mountSlot` · options/root slot props forwarded to primitive + DOM · `.agent.test.ts` or a block in `vanilla-primitive.agent.test.ts` (snapshot → act → read-back; disabled/readOnly/required/type and dynamic updates) · author attributes/`setAttributes` preserved · exported from `vanilla-primitive/index.ts` · `destroy()` cleans up parts/listeners · `bun run lint` (`check:ui-contract`, `check:ui-docs`) + bounded tests pass. There are no `.tsx` adapters or `docs/ui/adapters` rows to add; do not recreate them.

Component-choice rules (toggle vs segmented vs radio, combobox policy, alert-dialog semantics, per-row mount budget, sat-token baking, shared search/filter inputs): canonical text in [`docs/conventions/frontend.md`](../../../docs/conventions/frontend.md) § "T27 Agent Decision Rules".
