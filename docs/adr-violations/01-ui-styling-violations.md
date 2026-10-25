# UI & Styling ADR Violations

> Audited 2026-10-23 · **re-verified against code, CONVENTIONS and the oxlint rules 2026-10-25**.

## 0. Corrections to the original classification

**Two of the 16 findings were exempt by a rule this report did not read.**
`CONVENTIONS.md` §5.3 states, and `.oxlintrc.json` enforces as an error:

> ✅ Raw elements still allowed: modal backdrop buttons (`aria-hidden`,
> `tabIndex={-1}`), the `SplitPane` resize sash, `<input type="date">`, and
> editor-surface chrome (`InlineTitle`, `ScrollContainer`, `StatusLine`).

Rule `basalt/no-raw-button-in-apps` carries the same exemption list. So the
`InlineTitle` controls and the `ThemePickerModal` backdrop button are **not**
violations — they are the documented exceptions, with the inline disable naming
the exempt category.

**One scope conflict is worth resolving.** The machine rule is scoped to `apps/`;
ADR-002 as written ("interactive components MUST use primitives") is not. That
matters because 4 of the remaining findings live in `packages/ui`, which is the
primitives layer — the place raw DOM is *supposed* to be the substrate. Either
ADR-002 gains the same `apps/`-scope caveat as the lint rule, or those four get
migrated. Right now the written rule and the enforced rule disagree.

## 1. ADR-001 — `--sat-*` Theme Tokens

| # | Site | Verdict |
|---|---|---|
| 1.1 | `ExportDialog.tsx:95` `bg-black/50` | **TRUE** |
| 1.2 | `KanbanPreview.tsx:206` `text-white` | **FALSE** — file is 169 lines; the class no longer exists |
| 1.3 | `ThemePickerModal.tsx:110` `bg-black/70` | **TRUE** |
| 1.4 | `SearchModal.tsx:228` `bg-black/40` | **TRUE** |
| 1.5 | `BasaltWordmark.tsx:28-29` hex fills | **TRUE** — ADR-001 has no brand-asset exception |
| 1.6 | `VaultSplash.tsx:92-93,197,250` (+ a new `:307`) | **TRUE** |
| 1.7 | `CreateVaultDialog.tsx:218` `text-white` | **TRUE** |
| 1.8 | `WindowControls.tsx:88` `#e81123` / `#c4101f` | **TRUE** — window-chrome convention is not in the ADR's exception list |

Backdrop scrims (1.1, 1.3, 1.4) all want the same fix: the existing
`--sat-overlay-scrim` token is already used by `DialogOverlay`.

## 2. ADR-002 — shadcn / Base UI Primitives Over Raw HTML

| # | Site | Verdict |
|---|---|---|
| 2.1 | `InlineTitle.tsx:206, 222` | **FALSE** — §5.3 exempts editor-surface chrome; lint exempt |
| 2.2 | `ThemePickerModal.tsx:105` backdrop button | **FALSE** — §5.3 exempts modal backdrops; lint exempt |
| 2.3 | `SearchModal.tsx:234` raw `<input>` | **TRUE** — `Input` forwards refs and props |
| 2.4 | `CommandItemRow.tsx:87` pin `<button>` | **TRUE** — a shared `Button` fits; no Command-item requirement |
| 2.5 | `InlineEditInput.tsx:48` raw `<input>` | **TRUE** — autofocus+select survives `Input` |
| 2.6 | `PaletteShell.tsx:65` raw `<input>` | **TRUE** by the rule, **frozen by product decision** — the palette input is intentionally untouched |
| 2.7 | `WindowControls.tsx:37, 51, 81` | **DELIBERATE** — native window chrome (`data-app-region="no-drag"`, platform window actions) |
| 2.8 | `ThemePreviewCard.tsx:56` raw `<button>` | **TRUE** — card styling survives `Button` |

## Totals

**12 TRUE · 3 FALSE · 1 DELIBERATE.**

The cheap wins are the four backdrop scrims (one token, one commit) and the three
`text-white` → `text-[var(--sat-text-inverse)]` swaps.
