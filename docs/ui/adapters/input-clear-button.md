# input-clear-button adapter

`packages/ui/src/components/ui/input-clear-button.tsx` is the shared clear/close disc with the Obsidian glyph (custom atom) (ADR-0136).

## Surface

```ts
import {
  InputClearButton,
  InputClearButtonProps,
  InputClearGlyph,
} from "@workspace/ui/components/ui/input-clear-button";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/input-clear-button.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
