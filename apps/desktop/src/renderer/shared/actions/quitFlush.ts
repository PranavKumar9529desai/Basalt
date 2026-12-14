import { expectSuccess, hostCommands } from "@workspace/platform";
import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";

/**
 * How long the quit handshake may take before the window closes anyway.
 *
 * The webview is the only owner of unsaved edits (up to the 2s autosave
 * debounce) and of the workspace snapshot (1000ms debounce), so the first close
 * request is intercepted by Rust and re-broadcast as `app://request-close`.
 * The ceiling is the caller's explicit acknowledgement of a hung save: a
 * failed verdict from a completed save keeps the window open.
 */
const QUIT_FLUSH_TIMEOUT_MS = 1500;

/**
 * Persist everything the webview owns, then let Rust close the window.
 *
 * Order matters: documents first (losing a document is worse than losing a
 * layout), then the workspace snapshot, whose verdict decides whether close
 * is safe.
 */
export async function flushBeforeQuit(): Promise<void> {
  let failed = false;
  const runtime = getAppRuntime();

  try {
    await Promise.race([
      (async () => {
        const editors = getEditorControllerRegistry();
        await Promise.all([
          editors?.flushAllDirty() ?? Promise.resolve([]),
          runtime?.app.workingCopies.flushAllDirty() ?? Promise.resolve([]),
        ]);
        // The imperative runtime owns the snapshot write. The quit barrier
        // passes `forceHarvest` so live view states persist even when the
        // layout geometry is clean.
        if (runtime) {
          const flushWithHarvest = runtime.flush as (
            options?: { forceHarvest?: boolean },
          ) => Promise<"clean" | "written" | "failed">;
          const outcome = await flushWithHarvest({ forceHarvest: true });
          failed = outcome === "failed";
        }
      })(),
      new Promise<void>((resolve) =>
        setTimeout(() => resolve(), QUIT_FLUSH_TIMEOUT_MS),
      ),
    ]);
  } catch (error) {
    // The close request was intercepted, so leaving the window open is safe:
    // the user can retry instead of losing edits the write did not reach disk.
    console.error("[quit] keeping the window open:", error);
    return;
  }

  if (failed) {
    console.error(
      "[quit] workspace snapshot was not persisted; keeping the window open",
    );
    return;
  }

  try {
    expectSuccess(await hostCommands.flush_and_close());
  } catch (error) {
    console.error("[quit] failed to close the window:", error);
  }
}
