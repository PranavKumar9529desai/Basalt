# SearchInput adapter

`packages/ui/src/components/ui/search-input.tsx` is the single search-field
construction (ADR-0136). It composes the vendor-backed `InputGroup`,
`Input` and `InputClear` from `./input` with a leading search glyph; the
adapter owns the Basalt geometry, the clear semantics and the accessible
name. There is no other search field: pane filters, the dock search, the
settings search, the asset filter, the bases toolbar search and the
`SearchablePicker` internal field all render through it.

## Surface

```ts
import { SearchInput } from "@workspace/ui/components/ui/search-input";

interface SearchInputProps
  extends Omit<React.ComponentProps<"input">, "type" | "size"> {
  ref?: React.Ref<HTMLInputElement>; // forwarded to the inner input
  onClear?: () => void;               // after the vendor clear empties the field
  clearLabel?: string;                // default "Clear search"
  showClear?: boolean;                // force a clear affordance while empty
  onEscape?: () => void;              // empty-field Escape only
  size?: "sm" | "default" | "lg";     // default "sm" (h-7)
  leadingIcon?: boolean;              // default true
  ariaLabel?: string;                 // beats the derived placeholder label
  containerClassName?: string;        // outer wrapper (flex sizing)
  groupClassName?: string;            // grouped field (border, background)
}
```

- `className` lands on the inner input; `autoFocus` and every other native
  input attribute pass through.
- Sizing: `sm` is h-7 with `pl-7`, `default`/`lg` are h-[30px]/h-9 with
  `pl-8`; `pr-7` is reserved whenever `onClear` is provided, else `pr-2`.

## Behavior

- Typing shows the vendor `InputClear`. Pressing it empties the value
  through the vendor path (reason `clear-press`, focus returns to the
  field), fires `onChange("")`, and only then calls `onClear`.
- Escape in a filled field takes the same vendor clear path;
  `onEscape` is not called. Escape in an empty field calls `onEscape`
  and the event still reaches the caller's `onKeyDown` handler.
- `showClear` with an empty value and an `onClear` handler renders the
  fallback disc (`InputClearButton`) so closeable search bars keep their
  close affordance (`BasesToolbar`). The fallback never steals focus:
  pointer-down is prevented and it stays out of the tab order.
- The leading glyph is `aria-hidden` and pointer-events-none; pressing
  the group's own text focuses the field (vendor `InputGroup`).

## Naming

The accessible name resolves in this order: `aria-labelledby` (no
`aria-label` is emitted) > explicit `aria-label` > the `ariaLabel`
prop > `deriveSearchLabel(placeholder)` from `lib/search-label.ts`.
Sites whose placeholder would collide with a mounted sibling pass an
explicit label, e.g. the dock's `"Search in vault (dock)"` beside the
modal's derived `"Search in vault"`.

## Consumers

- `features/search/components/DockSearch.tsx` — dock vault search,
  `clearLabel="Clear search query"`, Enter re-runs the search.
- `features/settings/components/layout/SettingsSearch.tsx` — settings
  sidebar search; `onClear` clears and refocuses.
- `features/assets/components/AssetsBrowser.tsx` — asset filter, no
  `onClear` (adding one would be a UX change).
- `features/vault/components/BacklinksView.tsx`,
  `OutgoingLinksView.tsx`, `features/tags/components/TagsView.tsx` —
  pane filters; `autoFocus` on mount, Escape runs the pane's close body
  through `onKeyDown`, each with a unique label.
- `features/bases/components/BasesToolbar.tsx` — closeable search bar;
  empty-Escape closes through `onEscape`, the fallback disc closes
  through `onClear`.
- `searchable-picker/SearchablePicker.tsx` — internal query field with
  a transparent group.

## Slots

The vendor renders `data-slot="input-group"`, `input` and
`input-clear`; the adapter passes no `data-slot` of its own. The
fallback disc keeps `data-slot="input-clear-button"`.
