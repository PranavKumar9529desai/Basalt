# Progress adapter

`packages/ui/src/components/ui/progress.tsx` wraps the vendor `Progress`,
`ProgressLabel`, `ProgressValue`, `ProgressTrack` and `ProgressIndicator`
parts from `@ui-sdk/react/progress`. It replaces hand-built track/indicator
divs (the indexing toast) with a real `progressbar`.

## Surface

```ts
import {
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue,
} from "@workspace/ui/components/ui/progress";
```

`ProgressProps` adds `label?: ReactNode`, `showValue?: boolean` (default
`true`) and `render?` to the vendor gauge options (`value`, `min`, `max`,
`format`, `locale`, `getValueLabel`) plus the shared div attributes.

## Two modes

- **Convenience (no children):** the root renders `ProgressLabel` when
  `label` is given, `ProgressValue` when `showValue`, then
  `ProgressTrack > ProgressIndicator`.
- **Compound (children):** children render verbatim, so `label`/`showValue`
  are ignored. Name the bar with `aria-label` or include a `ProgressLabel`
  child; otherwise the progressbar is unnamed.

## Behavior

- The root is `role="progressbar"`; `aria-valuenow/min/max` come from the
  vendor gauge and clamp to the window.
- `value={null}` (or omitted) is indeterminate: no `aria-valuenow`,
  `data-indeterminate`, and the indicator pulses at one third width.
- Reaching `max` sets `data-complete`; values in between set
  `data-progressing`.
- `getValueLabel` supplies `aria-valuetext` ("3 of 12 files"); `format`
  and `locale` control the visible `ProgressValue` text.
- `ProgressIndicator` carries a documented simplification of the vendor
  sweep: a width transition plus `animate-pulse` for indeterminate.

## Slots

The vendor renders `data-slot="progress"` and `progress-*` parts; the
adapter passes no `data-slot` of its own (Strategy A, spec §6.8).

## Consumer

- `components/indexing-toast/IndexingToast.tsx` — compound
  `<Progress value={displayPercentage} aria-label="Vault indexing">` with
  Track/Indicator; the count row below is unchanged.
