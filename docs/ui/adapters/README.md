# UI Adapter Documentation Index

This file was regenerated as part of T27 guardrails implementation.

## Adaptors

| Adapter | Exports |
|---------|---------|
| alert-dialog | dialog handling, confirm strings |
| autocomplete | search, suggestion, commit |
| combobox | navigation, chip selection |
| label | accessible name, htmlFor |
| progress | role=progressbar, value |
| search-input | ref, onClear, autoFocus |
| segmented-control | orientation, value, aria-pressed |
| select | chips, navigation, keyboard |
| textarea | multiline, input clear |
| toggle | pressed, group, orientation |
| window-controls | close, minimize, restore, copy |

## How to read this index

Each adapter documentation file at `docs/ui/adapters/<name>.md` should contain:
- A surface API surface with imports
- Props documentation
- Export cross-reference

New adapters should add a doc file and a row to this table.
