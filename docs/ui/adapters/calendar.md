# calendar adapter

`packages/ui/src/components/ui/calendar.tsx` wraps the vendor Calendar date picker with single, multiple and range modes (ADR-0136).

## Surface

```ts
import {
  Calendar,
  CalendarClassNames,
  CalendarDayButtonProps,
  CalendarDayInfo,
  CalendarMode,
  CalendarMonthChangeReason,
  CalendarProps,
  CalendarUnavailable,
  CalendarValue,
  CalendarValueChangeReason,
  createCalendarController,
} from "@workspace/ui/components/ui/calendar";
```

## Behavior

- The vendor owns interaction semantics (focus, selection, dismissal); the
  adapter owns the Basalt classes and the `--sat-*` token mapping.
- Behavioral coverage lives in
  `packages/ui/src/components/ui/calendar.test.tsx`.

## Slots

The vendor owns its `data-slot` names; the adapter adds none of its own
(Strategy A, spec §6.8).
