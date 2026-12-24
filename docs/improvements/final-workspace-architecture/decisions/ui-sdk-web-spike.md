# UI SDK Web Adapter Spike — T03 / #602

- Status: **No-Go (stay on the pinned `@ui-sdk/core` renderer seam)**
- Date: 2026-12-24
- Ticket: #602 (T03), spec #599
- Decisions: [ADR-0151](../../../adr/ui-layout/0151-vanilla-ui-signals-basalt-view.md),
  [ADR-0136](../../../adr/ui-layout/0136-ui-sdk-primitive-seam.md)
- Spike path: `scripts/spikes/ui-sdk-web/` (throwaway, isolated; no production
  manifest, lockfile, `packages/ui`, or renderer changes)

## Decision

**No-Go for adopting `@ui-sdk/web` now.** Keep `vanilla-primitive/` on the
pinned `@ui-sdk/core` renderer seam (`@ui-sdk/core` / `@ui-sdk/core/renderer`
at exact `0.1.0-beta.24`) for the Stage 2 shell-chrome and imperative-surface
expansion.

This is not a functional failure of the web adapter: its agent parity, dynamic
updates, keyboard/a11y semantics, and cleanup behavior all passed the probe.
It is an adoption-fit decision. The web adapter adds a second custom-element
runtime, a different DOM contract (custom-element host wrapping a native
control), a larger bundle, and test-environment obligations, while providing no
agent or behavior capability that the already-working core renderer seam does
not already provide. Stay pinned; re-evaluate only under the adoption trigger
below.

## Probe setup and pins

- Workspace at `scripts/spikes/ui-sdk-web/` (not in root `workspaces`:
  `packages/*`, `apps/*`; root `package.json` and `bun.lock` untouched).
- Installed in the spike's own `node_modules` with exact pins:
  `@ui-sdk/core@0.1.0-beta.24`, `@ui-sdk/web@0.1.0-beta.24`,
  `esbuild@0.27.3`, `jsdom@27.0.0`.
- `@ui-sdk/web@0.1.0-beta.24` is published with peer dependency
  `@ui-sdk/core@^0.1.0-beta.24`, 472 files, 6,618,409 bytes unpacked. npm
  metadata on 2026-12-18 shows newer beta releases (`0.1.0-beta.25`,
  `0.1.0-beta.26`); production is pinned to exact `0.1.0-beta.24`, so the spike
  matched that exact core version rather than latest.
- Run:

  ```bash
  cd scripts/spikes/ui-sdk-web
  npm install --no-package-lock
  npm run probe
  ```

The probe sets up jsdom, imports `@ui-sdk/web/agent` and `@ui-sdk/web/toggle`,
mounts `<ui-toggle><button aria-label="Pin sidebar">Pin sidebar</button></ui-toggle>`,
and runs the same toggle through a minimal fixture using
`@ui-sdk/core/toggle` + `@ui-sdk/core/renderer` (same imports/attribute bindings
as `packages/ui/src/components/ui/vanilla-primitive/shared.ts` and
`controls.ts`).

### Probe output (exact, `npm run probe`)

```json
{
  "versions": { "core": "0.1.0-beta.24", "web": "0.1.0-beta.24" },
  "jsdom": { "cssEscapeMissing": true },
  "web": {
    "agentParity": true,
    "dynamicUpdate": true,
    "accessibility": true,
    "cleanup": true,
    "reparentPreservesState": true,
    "reconnectPreservesState": true,
    "reconnectRecreatesController": true,
    "attributeStaleAfterAgentAct": true,
    "authoredAttributesStayOnHost": true
  },
  "core": {
    "agentParity": true,
    "dynamicUpdate": true,
    "accessibility": true,
    "cleanup": true,
    "reparentPreservesState": true
  },
  "bundle": {
    "web": { "min": 63898, "gzip": 24034 },
    "core": { "min": 25011, "gzip": 10216 },
    "deltaGzip": 13818,
    "gzipRatio": 2.35
  }
}
```

Production core-seam regression test remains:
`bun run test:bounded -- packages/ui/src/components/ui/vanilla-primitive.agent.test.ts`
(passes on the base integration tip).

## Evidence by required dimension

### 1. Agent snapshot/action parity — parity passes

Both paths produce the same normalized agent snapshot entry:

```json
{
  "component": "toggle",
  "label": "Pin sidebar",
  "pressed": false,
  "actions": ["setPressed"]
}
```

- `@ui-sdk/web/agent` is a re-export of the same `@ui-sdk/core/agent`
  `createAgent`/`query`/`act`/`subscribe` bridge used by the core seam.
- `agent.query({ kind: "toggle", text: "Pin" })` finds the web toggle by label.
- `agent.act({ steps: [{ ref: "Pin sidebar", action: "setPressed", args: [true] }] })`
  returns `ok: true`; the web element's property, `aria-pressed`,
  `data-pressed`, and snapshot state all update; `pressedchange` reports
  `{ value: true, reason: "imperative", source: "agent" }`.
- Disabled state drops actions to `[]` and reports `disabled: true` in both.
- Cancelling the change in `pressedchange` (`event.preventDefault()`) leaves
  state unchanged; `agent.act` reports `ok: false` with
  `setPressed on Pin sidebar (c1) didn't take: it is still true`.
- `allow: () => false` refuses the agent step without mutating state.
- Core fixture (same `@ui-sdk/core` copy) produces the identical snapshot shape,
  query, action result, and `source: "agent"` callback details.

### 2. Dynamic updates — passes with an attribute-reflection quirk

- Web adapter:
  - `el.pressed = value` updates `aria-pressed`, `data-pressed`, snapshot state,
    and emits no `pressedchange` (quiet controlled write, matching native input
    semantics).
  - Attribute input works: `el.setAttribute("pressed", "true"|"false")` updates
    the same DOM and snapshot state.
  - **Quirk observed in beta.24:** an authored `pressed` attribute is not
    reflected back by imperative/agent changes. Setting `pressed="true"`, then
    running `agent.act(setPressed(false))` leaves `el.pressed === false` and
    `aria-pressed="false"` while `el.getAttribute("pressed")` remains `"true"`.
    Consumers must treat the property/events as controlled state and not use the
    attribute as a readback mirror.
  - Reattachment after removal preserves the element property and agent ref, but
    creates a new primitive/controller (`el.api !== oldApi`); no duplicate event
    listener fired.
- Core renderer seam: `instance.setOptions(...)` + the adapter's attribute sync
  updates `aria-pressed`/`data-pressed` and snapshot in one synchronous step, no
  custom-element upgrade tick, no attribute/property split.

### 3. Keyboard and accessibility — parity passes; wrapper contract differs

- Both paths render a native `<button>` with:
  `type="button"`, `aria-label="Pin sidebar"`, `data-slot="toggle"`,
  `aria-pressed="false"|"true"`, `data-pressed` only when pressed, and native
  focus (`button.focus()` → `document.activeElement === button`).
- Native button keyboard semantics are used in both: `Space` keydown is not
  prevented; in a browser the native button synthesizes `click` on activation
  (jsdom does not synthesize that click, so the probe dispatches the same
  `keydown`/`keyup` and then the native `click()` activation for both adapters).
  The resulting change has `reason: "press"` and updates `aria-pressed`.
- Disabled toggle: `el.disabled = true` sets native `disabled`,
  `data-disabled`, removes agent actions, and reports `disabled: true`; with
  `focusable-when-disabled` the button is not natively disabled but carries
  `aria-disabled="true"` and still exposes no actions.
- **DOM contract difference:** `<ui-toggle>` is the custom-element host; its
  authored attributes (`aria-label`, `class`, `id`) stay on the host and do not
  transfer to the inner `<button>`. The inner button owns the toggle semantics
  and styling `data-slot`/`data-pressed`. Existing Basalt callers assume
  `VanillaControl.element` is the native button/input itself: for example
  `commandRowDom.ts` sets `toggle.element.className` and appends an SVG into
  `toggle.element`, and `PromptHeader.ts` casts `input.element` to
  `HTMLInputElement`. Adopting web components would require a two-element
  adapter contract and caller/DOM-selector changes across the frozen prompt
  DOM/ARIA seam — not a drop-in swap.
- jsdom lacks global `CSS.escape`, which `@ui-sdk/web` calls in
  `connectedCallback` whenever a custom element has an `id`; the probe installs
  a small fallback. Real browser keyboard/trust and popup/top-layer behavior
  remain outside this jsdom probe.

### 4. Cleanup/disposal — passes, with reconnect lifecycle differences

- Web adapter: `el.remove()` disconnects the element; the agent registry marks
  the component `offPage: true` with `actions: []` while retaining the last
  state/label. `agent.act` on the off-page ref fails with
  `No component "c1" on the page`. Re-appending restores the same agent ref and
  state, with actions restored and no duplicate listener; the primitive/controller
  instance is recreated (new `.api`).
- Web adapter while connected: reparenting (`newParent.appendChild(el)`)
  preserves pressed state and the same `.api` and agent ref.
- There is no explicit web-element destroy method; cleanup is DOM-removal driven
  and the custom-element runtime owns disconnect/recreate behavior.
- Core renderer seam: the adapter has explicit deterministic teardown
  (`unsubscribe()`, `bind(null)`, `instance.destroy()`); the agent registry marks
  it `offPage: true` with `actions: []`, and `agent.act` on the ref fails
  identically. Reparenting the native element preserves state.

### 5. Bundle cost — web adapter is materially larger

Measured with `esbuild@0.27.3` (`bundle: true`, `minify: true`, ESM, browser,
legal comments none), gzip level 9, one toggle entry each:

| Path | Minified | Gzip |
| --- | ---: | ---: |
| `@ui-sdk/web/toggle` (import + define elements) | 63,898 B | 24,034 B |
| Pinned core renderer seam (`@ui-sdk/core/toggle` + `@ui-sdk/core/renderer` mount) | 25,011 B | 10,216 B |

- Delta: **+13,818 B gzip** (+38,887 B minified); total gzip ratio **2.35×**.
- The extra bytes are mostly the custom-element renderer runtime
  (`@ui-sdk/web/dist/define-element.js` alone is 54,294 B source) plus the
  toggle/toggle-group element definitions, on top of the same core toggle
  behavior.
- Package footprint also adds a second lockstep package:
  `@ui-sdk/web` is 472 files / 6.62 MB unpacked versus the already-present
  `@ui-sdk/core` (812 files / 6.88 MB unpacked). For boot-critical shell chrome
  and the existing `ui-core`/`ui-menu` chunk bands (ADR-0136), an extra ~13.8 KB
  gzip in the entry path is a real budget cost for no new behavior parity.

### 6. Maintenance risk — core seam is private; web adapter trades that for a second beta surface

| Risk | @ui-sdk/web 0.1.0-beta.24 | Pinned core renderer seam |
| --- | --- | --- |
| API stability | Public documented API (`docs/llms.txt`, `custom-elements.json`, `.agents/skills/ui-sdk` web docs) | `@ui-sdk/core/renderer` is explicitly private/undocumented ("may change with any release") |
| Upgrade coupling | Second package exact-pinned in lockstep with core; peer `^0.1.0-beta.24`; beta releases still moving (.25/.26 in Dec 2026) | One package (`@ui-sdk/core`) exact-pinned; renderer drift caught by adapter `.agent.test.ts` |
| Integration surface | Global custom-element registration side effects; per-control tag imports; wrapper markup (`host > native element`); authored attrs stay on host; events (`pressedchange`) and `.api` properties; reconnect recreates controller; attribute reflection quirk | Thin adapter owns private renderer imports; native element is the control; authored attrs set directly on root; explicit `update`/`destroy` |
| Test environment | Needs custom elements + global `CSS.escape` in jsdom; real-browser checks required for keyboard/trust/popups | Existing jsdom setup suffices (with existing popup stubs) |
| Styling/DOM contract | `data-slot`/state data attributes on inner native element; existing Basalt class names/selectors must move/forward | Current token classes, root element identity, and frozen prompt selectors stay intact |

The core renderer's private-API risk is already contained by ADR-0151/0136:
one isolated adapter module, exact pin, upgrade test, and no direct
`@ui-sdk/*` imports outside the adapter seam. The web adapter would remove that
private-import risk, but replace it with a larger beta package, a changed DOM
contract, and bundle/runtime costs; that trade is not favorable while the core
seam is pinned and passing.

## Comparison summary

| Dimension | `@ui-sdk/web` beta.24 | Pinned core renderer seam | Outcome |
| --- | --- | --- | --- |
| Agent snapshot/action parity | Pass (same core agent registry; identical entry, query, act, cancellation, disabled actions) | Pass | Tie — no advantage from web |
| Dynamic updates | Pass via property/attribute; attribute stale after agent action; custom-element lifecycle | Pass via `setOptions` + sync; synchronous, no upgrade tick | Core seam simpler |
| Keyboard/a11y | Native inner button; host wrapper; authored attrs stay on host; needs CSS.escape in jsdom | Native root button; attrs directly on root | Core seam matches current DOM contract |
| Cleanup | DOM remove → offPage actions `[]`; reconnect preserves state/ref but recreates controller | Explicit `destroy()` → offPage actions `[]`; deterministic | Core seam cleaner teardown |
| Bundle cost | 24,034 B gzip / 63,898 B min for one toggle; +6.62 MB unpacked package | 10,216 B gzip / 25,011 B min | Web costs +13,818 B gzip (2.35×) |
| Maintenance risk | Public API, but second beta package, lockstep updates, global tags/wrapper contract, jsdom gaps | Private renderer API, mitigated by pin + one adapter + upgrade test | Core seam preferred now |

## Adoption trigger / recommendation

**Stay on the pinned core renderer seam for Stage 2 and the shell-chrome /
vanilla-primitive expansion.** Do not add `@ui-sdk/web` to the root catalog,
manifests, lockfiles, or production imports now.

Re-run this spike and reconsider adoption only if one of these triggers fires:

1. **Core renderer break:** a deliberate `@ui-sdk/core` upgrade breaks or
   removes `@ui-sdk/core/renderer` behavior that `vanilla-primitive/` needs, and
   `@ui-sdk/web` passes the full adapter `.agent.test.ts` suite plus a
   real-browser keyboard/a11y/popup/cleanup check at the pinned matching
   version; or
2. **Product/architecture shift:** Basalt deliberately moves a shell surface to
   declarative custom-element markup and accepts (a) the two-element
   host/native-control adapter contract and caller/selector updates, (b) the
   measured bundle delta (~13.8 KB gzip for a toggle) in packaged 25k TTI/chunk
   budgets, and (c) a lockstep `@ui-sdk/web` + `@ui-sdk/core` exact pin and
   upgrade test.

Until then, keep the upgrade discipline from ADR-0136: exact-pin
`@ui-sdk/core`, re-vendor `.agents/skills/ui-sdk/` on upgrades, run
`packages/ui/src/components/ui/vanilla-primitive.agent.test.ts` and the
attribute-merge/dialog/segmented tests, and keep all renderer imports inside
`packages/ui/src/components/ui/vanilla-primitive/shared.ts` (and the dialog
module) so any future renderer change is a one-module fix.

## Limitations

- This was a time-boxed, one-control (toggle) jsdom spike; it does not exercise
  popup/dialog top-layer behavior, real trusted keyboard events, or a packaged
  25k benchmark. Those belong to the adoption trigger if it fires.
- Bundle numbers are a single-control esbuild comparison, not a full renderer
  Vite chunk-band measurement; they bound the incremental web runtime cost for
  the tested control.
- No production dependencies, manifests, lockfiles, packages, or ADRs were
  modified by this spike.
