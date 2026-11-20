# ADR-096: Token contract — layers, aliases, and where invariants are enforced

- **Status:** Accepted
- **Date:** 2026-11-06
- **Extends:** ADR-001 (SAT CSS theme tokens)
- **Related:** ADR-093 (indirection + contrast gates), ADR-094 (palette engine), ADR-095 (type scale), ADR-002 (shadcn primitives)

## Context

ADR-093, ADR-094 and ADR-095 each changed *what* the token system contains. None of
them states the contract that makes those changes safe, and the contract was not
written down anywhere while it was being violated:

| violation | count at the time |
| --- | --- |
| role derived by copying a value instead of aliasing it | 237 variables sharing 57 values; one heading hex under 14 names |
| two names for one meaning | `state.error` / `state.destructive` / `state.danger`; `layout.radius*` vs `radius*`; `focus.ring` vs `control.focus-ring` |
| colour literals in a derived layer | 10 (e.g. `editor.blockquoteText: #cbd5f5`, a dark-baseline literal in a light theme) |
| tokens with no consumer | 34 (`layout.surface*`, control metrics, unused property tokens) |
| palette authored per role | 76 themes × 46 hexes, 878 contrast failures |

Every one of these is invisible in review: a hex looks like a hex.

## Decision

### 1. Three layers, one direction

```
base          raw values: palette entries, radius, spacing, shadow, font stacks, type scale
semantic      what a colour is *for*: surface.1, text.muted, accent.primary, state.danger
component     context roles: editor.heading1, layout.border, syntax.keyword, chrome.*
```

A token may reference a token from an earlier **or the same** layer; it may never
reference a later one. Only tokens in `base` may hold a raw colour. `base` also
doubles as the default dark theme emitted into `:root`.

### 2. Alias, never copy

A pure `{ref}` is emitted as `var(--sat-<target>)`, so an override propagates down
the chain (ADR-093). A derived token is never a resolved literal. This is the rule
that turns "the theme author has to remember 45 hexes" into "the chain handles it".

### 3. One meaning per name

A role exists for a *decision*, not for a call site:

- Two names carrying the same meaning are a defect — collapse them.
- Two roles that happen to resolve to the same value today are fine, and must stay
  separate when a theme could legitimately want them different (`syntax.comment`
  vs `text.muted`) or when the role names a different gate.
- A component may not invent a role for itself; it composes existing ones.

### 4. Primitives versus roles, by consumer

`palette.*`, `radius.*`, `spacing.*`, `shadow.*`, `font.*`, `type.*` are
primitives: components do not read them, roles do. Roles are what components and
stylesheets consume. The distinction is enforced as "a token is dead unless a
source file consumes it **or** it is the alias target of another token".

### 5. Where each invariant is enforced

| invariant | enforced by | why there |
| --- | --- | --- |
| derived tokens are aliases, not copies | `packages/theme/build.ts` | only the generator knows which values were refs |
| contrast floors, surface depth, distinctness | `packages/theme/gates.ts`, run inside `build.ts` **before** any file is written | a palette that breaks a floor must not reach `globals.css` |
| no undefined `var(--sat-*)` | `scripts/checks/check-tokens.mjs` (in `bun run lint`) | needs the generated stylesheet plus a full source scan |
| no literal colour in a derived layer | `scripts/checks/check-tokens.mjs` | a property of the token JSON, invisible to a JS linter |
| no dead token | `scripts/checks/check-tokens.mjs` | requires the token graph |
| references point at the same or an earlier layer | `scripts/checks/check-tokens.mjs` | the layer of every token is derivable from the three files |
| no ad-hoc font size | `oxlint-plugins/basalt-architecture.mjs` (`basalt/no-adhoc-font-size`) | a source-shape rule, no graph needed |
| shadcn/Tailwind policy, layer imports | `oxlint-plugins/basalt-architecture.mjs` | source shape |

The split is deliberate: **oxlint sees source text; the token contract needs the
graph.** Pushing graph checks into a linter means re-parsing JSON in every file
visit; pushing source-shape checks into the generator means parsing TSX.

### 6. Quality debt is a shrink-only ledger

`packages/theme/contrast-baseline.json` recorded pre-existing sub-floor pairs so the
gates could land before the palettes were regenerated (ADR-093). It is absent today
because the debt reached zero. The mechanism stays: the build fails on any pair that
is new or worse than recorded, so debt can only shrink.

### 7. Consumer contract: the theme attribute lives on `<html>`

A custom property's computed value is substituted **where it is declared**, and the
role aliases are declared on `:root`. A `data-theme` attribute on an inner element
therefore leaves every alias-derived role at the root palette — headings render
near-white on a white card. `ThemeProvider` sets it on `document.documentElement`;
preview harnesses, iframe wrappers and tests must do the same.

## Consequences

- Adding a colour decision means adding a role with a name and a gate, or two
  numbers to a theme seed — never a hex in a component.
- A theme can no longer be "mostly right": the generator either produces a palette
  that passes, or the build stops.
- `bun run lint` is slower than a pure linter (it scans the token graph), and that
  cost is accepted because the alternative is invisible regressions.
- The `:root` block is now almost entirely aliases. Reading it tells you the
  *structure* of Basalt's surfaces, not the colours — the colours live in
  `palette/ladder.ts` and in seeds.

## Validation

- `check-tokens: 276 tokens defined, 0 undefined references, 0 dead tokens, 0
  literal colours in derived layers, layer direction intact`.
- Layer direction is proven to fire, not assumed: making `base.json`'s
  `radius.probe` reference `{text.primary}` fails with
  `base.json: radius.probe = {text.primary} — target is in a later layer`.
- `build.ts` fails on an unrecorded contrast pair and leaves `globals.css`
  untouched (verified by injecting a deliberately unreadable theme).
- The three violations in the table above were fixed by ADR-093/094/095 and cannot
  return without failing a gate: reintroducing `state.error` fails the dead-token
  check, a hex in `component.json` fails the literal check, a copy in
  `build.ts` reverts headings on light themes and fails contrast.
