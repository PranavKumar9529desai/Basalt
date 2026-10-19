# Architecture & State ADR Violations

## 1. ADR-004 & CONVENTIONS.md §3: Zustand Feature State Rules

**Invariant:**
- **Max 2 store files per feature:** `core.ts` + `persistence.ts`.
- No ad-hoc naming (`store.ts`, `state.ts`).
- No mirror stores or fragmented sub-stores.

### Confirmed Violations

Several features violate the standard store file layout by naming their store `store.ts` instead of `core.ts`, or by splitting state across multiple uncoordinated store files:

1. **`apps/tauri/src/features/assets/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

2. **`apps/tauri/src/features/bookmarks/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

3. **`apps/tauri/src/features/export/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

4. **`apps/tauri/src/features/plugins/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

5. **`apps/tauri/src/features/settings/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

6. **`apps/tauri/src/features/kanban/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

7. **`apps/tauri/src/features/search/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

8. **`apps/tauri/src/features/tasks/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

9. **`apps/tauri/src/features/templates/store.ts`**
   - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

10. **`apps/tauri/src/features/vault/store.ts`**
    - Violates 2-file naming standard (`store.ts` instead of `core.ts`).

11. **`apps/tauri/src/features/tabs/store/`**
    - Fragmented across 4+ store files:
      - `store/core/activate.ts`
      - `store/core/navigation.ts`
      - `store/core/presets.ts`
      - `store/recents.ts`
    - Exceeds the max 2 store files rule (`core.ts` and `persistence.ts`).

12. **`apps/tauri/src/features/editor/store/`**
    - Split between `store/activeNote.ts` and `store/index.ts` rather than a unified `core.ts`.
