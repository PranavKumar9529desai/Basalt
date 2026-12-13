import { expectSuccess, hostCommands } from "@workspace/platform";
import { editorControllerRegistry } from "../../features/editor";
import {
  flushWorkspaceSaveNow,
  type FlushVerdict,
} from "../services/workspacePersistence";
import { workingCopyRegistry } from "@workspace/views";
import { getAppRuntime } from "./appRuntimeRef";

/**
 * How long the quit handshake may take before the window closes anyway.
 *
 * The webview is the only owner of unsaved edits (up to the 2s autosave
 * debounce) and of the workspace snapshot (400ms debounce), so the first close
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
  let verdict: FlushVerdict | undefined;
  const runtime = getAppRuntime();

  try {
    verdict = await Promise.race([
      (async () => {
        await Promise.all([
          editorControllerRegistry.flushAllDirty(),
          workingCopyRegistry.flushAllDirty(),
        ]);
        if (runtime) {
          // The imperative runtime owns the snapshot write (its flush is the
          // immediate v4 commit); the legacy flush would rewrite v3 over it.
          const outcome = await runtime.flush();
          return (
            outcome === "failed"
              ? {
                  status: "failed",
                  revision: 0,
                  reason: new Error("workspace flush failed"),
                }
              : { status: "durable", revision: 0 }
          ) as FlushVerdict;
        }
        return flushWorkspaceSaveNow({ immediate: true });
      })(),
      new Promise<undefined>((resolve) =>
        setTimeout(() => resolve(undefined), QUIT_FLUSH_TIMEOUT_MS),
      ),
    ]);
  } catch (error) {
    // The close request was intercepted, so leaving the window open is safe:
    // the user can retry instead of losing edits the write did not reach disk.
    console.error("[quit] keeping the window open:", error);
    return;
  }

  if (verdict?.status === "failed") {
    console.error(
      "[quit] workspace snapshot was not persisted; keeping the window open",
      verdict.reason,
    );
    return;
  }

  try {
    expectSuccess(await hostCommands.flush_and_close());
  } catch (error) {
    console.error("[quit] failed to close the window:", error);
  }
}
