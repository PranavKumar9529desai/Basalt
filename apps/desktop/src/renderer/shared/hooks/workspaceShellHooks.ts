/**
 * Shell-owned wiring for the vault UI, lifted out of the deleted AppProvider.
 *
 * `useActiveNoteTab` used to be an inline selector inside the provider; it
 * stays a hook so any consumer selects the same single `TabModel` reference
 * and never the whole tabs/root records.
 *
 * `usePublishVaultUi` installs the vault controller, mutations, and selection
 * into the typed command port so registry-mounted dock views can read them
 * without a context object or a mirror store.
 */
import { selectActiveTab, useTabsStore } from "../../features/tabs";
import type { TabModel } from "../../features/tabs";

/** The tab rendering the active note in the focused pane, if any. */
export function useActiveNoteTab(): TabModel | null {
  return useTabsStore(selectActiveTab);
}
