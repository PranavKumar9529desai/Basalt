# popup-surface adapter

`packages/ui/src/components/ui/popup-surface.tsx` is the shared popup surface that applies the placement resolvers and animation classes (internal implementation module, still publicly reachable through the export map) (ADR-0136).

## Surface

```ts
import {
  PopupSurface,
  PopupSurfaceProps,
} from "@workspace/ui/components/ui/popup-surface";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Placement coverage lives in
  `packages/ui/src/components/ui/popup-placement.test.ts`; the surface is
  exercised through `popover.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
