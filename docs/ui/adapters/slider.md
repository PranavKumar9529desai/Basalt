# slider adapter

`packages/ui/src/components/ui/slider.tsx` wraps the vendor Slider root, control, track, indicator and thumb parts (ADR-0136).

## Surface

```ts
import {
  Slider,
  SliderControlProps,
  SliderIndicatorProps,
  SliderRootProps,
  SliderStateProps,
  SliderThumbProps,
  SliderThumbStateProps,
  SliderTrackProps,
  SliderValueChangeDetails,
  SliderValueChangeReason,
  SliderValueCommitDetails,
  createSliderController,
} from "@workspace/ui/components/ui/slider";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/slider.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
