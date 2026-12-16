import { create } from "zustand";
import { keybindingService } from "@workspace/keybindings";
import {
  expectSuccess,
  type BootResult,
} from "@workspace/platform";
import { getBootEndpoints, getOrCreateBootTransport } from "./bootTransport";
import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "../actions/appRuntimeRef";

/**
 * Boot payload returned by `set_vault`, held for the route loader's next
 * run. `set_vault` already loads the target vault, so the loader consumes
 * this payload instead of issuing a second `boot` query.
 */
let pendingBoot: BootResult | null = null;

export function stashPendingBoot(boot: BootResult): void {
  pendingBoot = boot;
}

/** Take (and clear) the stashed `set_vault` payload, if one is held. */
export function takePendingBoot(): BootResult | null {
  const boot = pendingBoot;
  pendingBoot = null;
  return boot;
}

export interface VaultSwitchState {
  isSwitching: boolean;
  targetVaultPath: string | null;
  statusMessage: string;
  /** Retained failure (ADR-0140/19): survives `finishSwitch`, cleared by
   * the next attempt, a successful switch, or `dismissError`. */
  errorMessage: string | null;
  startSwitch: (path: string) => void;
  setStatus: (message: string) => void;
  setError: (message: string | null) => void;
  dismissError: () => void;
  finishSwitch: () => void;
}

export const useVaultSwitchStore = create<VaultSwitchState>()((set) => ({
  isSwitching: false,
  targetVaultPath: null,
  statusMessage: "",
  errorMessage: null,
  startSwitch: (path: string) =>
    set({
      isSwitching: true,
      targetVaultPath: path,
      statusMessage: "Saving workspace…",
      errorMessage: null,
    }),
  setStatus: (statusMessage: string) => set({ statusMessage }),
  setError: (errorMessage: string | null) => set({ errorMessage }),
  dismissError: () => set({ errorMessage: null }),
  finishSwitch: () =>
    set({ isSwitching: false, targetVaultPath: null, statusMessage: "" }),
}));

/**
 * Orchestrates a complete, safe vault switch with pre-drain flushing:
 * 1. Locks UI with the transition overlay immediately.
 * 2. Drops keyboard focus so no keystroke can schedule a save mid-switch.
 * 3. Flushes dirty editor tabs to disk for the current vault.
 * 4. Flushes workspace snapshot (tabs, pinned, docks, live view states)
 *    for the current vault with a `forceHarvest` barrier.
 * 5. Calls Rust `set_vault` to swap the session pointer and stashes its
 *    boot payload for the route loader.
 * 6. Clears the active note so the old vault's file can't bleed into the new one
 *    (`bootstrapSession` clears it again on hydration).
 * 7. Triggers router invalidation to hydrate the new vault under the curtain.
 * 8. Fades out the transition overlay.
 */
export async function switchVaultOrchestrated(
  targetPath: string,
  invalidateFn: () => Promise<unknown> | void = async () => {
    await getAppRuntime()?.invalidateRoute?.();
  },
): Promise<boolean> {
  const store = useVaultSwitchStore.getState();
  // Re-entrancy guard: two concurrent switches race two generation bumps and
  // the loser's `finishSwitch` would drop the curtain on the winner.
  if (store.isSwitching) return false;
  // NOTE: the generation bump deliberately does NOT happen here. It moves to
  // just before `set_vault` below, after the drain: bumping first made every
  // in-flight save settle `stale_generation` (its reply echoes the old
  // generation), so the drain reported still-dirty and aborted the switch
  // even though the write had landed.
  // Drop a payload stashed by an earlier switch whose loader run did not happen.
  takePendingBoot();
  store.startSwitch(targetPath);

  try {
    // The overlay blocks pointer events but not the keyboard: a focused
    // CodeMirror would keep accepting keystrokes and re-arm autosave after the
    // drain, landing an edit in whichever vault the session points at by then.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();

    store.setStatus("Saving workspace…");
    const runtime = getAppRuntime();
    const editors = getEditorControllerRegistry();
    const [editorDirty, workingCopiesDirty] = await Promise.all([
      editors?.flushAllDirty() ?? Promise.resolve([]),
      runtime?.app?.workingCopies?.flushAllDirty() ?? Promise.resolve([]),
    ]);
    // Both registries return what is STILL dirty after their writes (a
    // failed save leaves its document dirty without throwing). Switching
    // anyway would silently discard that writing in the old vault, so a
    // non-empty verdict aborts the switch before the session swaps.
    let stillDirty = [...(editorDirty ?? []), ...(workingCopiesDirty ?? [])];
    if (stillDirty.length > 0) {
      // One re-check drain: a save that was in flight when the switch began
      // (or its follow-up retry) can settle between the first verdict and
      // here. Only paths a second drain still cannot land block the switch.
      const [editorAgain, workingCopiesAgain] = await Promise.all([
        editors?.flushAllDirty() ?? Promise.resolve([]),
        runtime?.app?.workingCopies?.flushAllDirty() ?? Promise.resolve([]),
      ]);
      stillDirty = [...editorAgain, ...workingCopiesAgain];
    }
    if (stillDirty.length > 0) {
      throw new Error(
        `documents still dirty after flush: ${stillDirty.join(", ")}`,
      );
    }
    // The imperative runtime owns the snapshot write (immediate v4 commit);
    // its flush cancels the debounce so nothing trails into the old vault.
    // `forceHarvest` carries live view states (scroll, cursor, camera) into
    // the write even when layout geometry stayed clean.
    if (runtime) {
      const outcome = await runtime.flush({ forceHarvest: true });
      if (outcome === "failed") {
        throw new Error("workspace snapshot was not persisted");
      }
      runtime.app?.resetIngressEpoch?.("vault-switch");
    }

    // Drain complete and no old-vault writes outstanding: now advance the
    // generation so late old-generation replies/replies to the swap itself
    // are fenced, then swap the session.
    const transport =
      runtime?.app?.directTransport ?? getOrCreateBootTransport();
    transport.advanceGeneration();
    store.setStatus("Loading vault cache…");
    const endpoints = runtime?.app?.endpoints ?? getBootEndpoints();
    const boot = await endpoints.queries
      .set_vault({ path: targetPath })
      .then(expectSuccess);
    if (boot && typeof boot === "object" && "vault_path" in boot) {
      stashPendingBoot(boot);
    }
    keybindingService.reloadPersistence();

    store.setStatus("Hydrating workspace…");
    await invalidateFn();

    useVaultSwitchStore.getState().setError(null);
    getEditorControllerRegistry()?.notifyStatus?.(null);
    return true;
  } catch (err) {
    takePendingBoot();
    console.error("[vaultSwitch] Failed to switch vault:", err);
    const failure = `Vault switch failed: ${
      err instanceof Error ? err.message : String(err)
    }`;
    // Retain + show the failure (ADR-0140/19): the error survives
    // `finishSwitch` below and reaches the editor status line, instead of
    // vanishing with the overlay while the switch failed silently.
    useVaultSwitchStore.getState().setError(failure);
    getEditorControllerRegistry()?.notifyStatus?.(failure);
    return false;
  } finally {
    store.finishSwitch();
  }
}
