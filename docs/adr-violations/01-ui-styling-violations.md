# UI & Styling ADR Violations

## 1. ADR-001: `--sat-*` CSS Theme Tokens

**Invariant:** All colors MUST use `--sat-*` CSS custom properties; no hardcoded hex/rgb/hsl colors or raw Tailwind color utility classes (`bg-black`, `text-white`, `border-gray-200`, `bg-[#...]`).

### Confirmed Violations

1. **`apps/tauri/src/features/export/components/ExportDialog.tsx:95`**
   - **Code:** `overlayClassName="bg-black/50"`
   - **Issue:** Hardcoded `bg-black/50` Tailwind color class on modal backdrop instead of `--sat-surface-*` or tokenized backdrop overlay.

2. **`apps/tauri/src/features/kanban/components/KanbanPreview.tsx:206`**
   - **Code:** `? "border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)] text-white"`
   - **Issue:** Raw Tailwind `text-white` utility instead of `text-[var(--sat-text-inverse)]` or theme token.

3. **`apps/tauri/src/features/settings/components/ThemePickerModal.tsx:110`**
   - **Code:** `className="fixed inset-0 bg-black/70 backdrop-blur-md cursor-default -z-10"`
   - **Issue:** Hardcoded `bg-black/70` backdrop overlay utility.

4. **`apps/tauri/src/features/search/components/SearchModal.tsx:230`**
   - **Code:** `overlayClassName="backdrop-blur-[6px] bg-black/40"`
   - **Issue:** Hardcoded `bg-black/40` backdrop utility.

5. **`packages/ui/src/components/brand/BasaltWordmark.tsx:28-29`**
   - **Code:** `white: "#f2f4f8"`, `dark: "#0d0e12"`
   - **Issue:** Hardcoded hex values for dark/light wordmark fills instead of referencing CSS theme tokens.

6. **`apps/tauri/src/features/vault/components/VaultSplash.tsx:92-93, 197, 250`**
   - **Code:** `stopColor="#ff6a00"`, `stopColor="#ff5100"`, `group-hover:text-white`
   - **Issue:** Hardcoded gradient stop hexes and `text-white` hover class.

7. **`apps/tauri/src/features/vault/components/CreateVaultDialog.tsx:218`**
   - **Code:** `className="bg-[var(--sat-accent-primary)] hover:bg-[var(--sat-accent-hover)] text-white"`
   - **Issue:** Raw `text-white` on submit button instead of `text-[var(--sat-text-inverse)]`.

8. **`packages/ui/src/components/window-controls/WindowControls.tsx:88`**
   - **Code:** `hover:bg-[#e81123] hover:text-white active:bg-[#c4101f] active:text-white`
   - **Issue:** Arbitrary hex color classes (`hover:bg-[#e81123]`, `active:bg-[#c4101f]`) and `hover:text-white` in Windows window close button.

---

## 2. ADR-002: shadcn / Radix Primitives Over Raw HTML

**Invariant:** Interactive UI components MUST use shadcn/Radix primitives from `@workspace/ui` (`<Button>`, `<Input>`, `<Dialog>`, `<Tooltip>`) rather than raw `<button>` / `<input>` with hand-rolled styling.

### Confirmed Violations

1. **`apps/tauri/src/features/editor/components/InlineTitle.tsx:206, 222`**
   - **Code:** Raw `<button ...>` for title interaction and raw `<input ...>` for rename editing instead of standard accessible primitives.

2. **`apps/tauri/src/features/settings/components/ThemePickerModal.tsx:105`**
   - **Code:** Raw `<button className="absolute top-4 right-4 ...">` for modal close instead of shadcn Dialog close.

3. **`apps/tauri/src/features/search/components/SearchModal.tsx:236`**
   - **Code:** Raw `<input ref={inputRef} ...>` for search entry rather than `@workspace/ui/components/ui/input` or `CommandInput`.

4. **`packages/ui/src/components/command-palette/CommandItemRow.tsx:73`**
   - **Code:** Raw `<button type="button" ...>` inside item row rather than Radix Command item.

5. **`packages/ui/src/components/file-tree/InlineEditInput.tsx:48`**
   - **Code:** Raw `<input autoFocus ...>` without shared Input primitive styling or accessibility hooks.

6. **`packages/ui/src/components/palette-shell/PaletteShell.tsx:64`**
   - **Code:** Raw `<input ...>` element with custom focus ring classes.

7. **`packages/ui/src/components/window-controls/WindowControls.tsx:37, 51`**
   - **Code:** Raw `<button ...>` elements for minimize, maximize, and close controls.

8. **`packages/ui/src/components/theme-preview/ThemePreviewCard.tsx:56`**
   - **Code:** Raw `<button ...>` for theme selection card action.
