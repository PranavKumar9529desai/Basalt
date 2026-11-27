import { invoke } from "@workspace/platform";
import { editorControllerRegistry } from "../../features/editor";
import { flushWorkspaceSaveNow } from "../hooks/workspacePersistence";
import { workingCopyRegistry } from "@workspace/views";

/**
 * How long the quit handshake may take before the window closes anyway.
 *
 * The webview is the only owner of unsaved edits (up to the 2s autosave
 * debounce) and of the workspace snapshot (400ms debounce), so the first close
 * request is intercepted by Rust and re-broadcast as `app://request-close`.
 * A hung save must not make the app unquittable, hence the ceiling.
 */
const QUIT_FLUSH_TIMEOUT_MS = 1500;

/**
 * Persist everything the webview owns, then let Rust close the window.
 *
 * Order matters: documents first (losing a document is worse than losing a
 * layout), then the workspace snapshot, which already serializes the current
 * tab state.
 */
export async function flushBeforeQuit(): Promise<void> {
  try {
    await Promise.race([
      (async () => {
        const [documents, copies] = await Promise.all([
          editorControllerRegistry.flushAllDirty(),
          workingCopyRegistry.flushAllDirty(),
        ]);
        const unsaved = [...documents, ...copies];
        if (unsaved.length > 0) {
          throw new Error(`unsaved after flush: ${unsaved.join(", ")}`);
        }
        await flushWorkspaceSaveNow({ immediate: true });
      })(),
      new Promise<void>((resolve) => setTimeout(resolve, QUIT_FLUSH_TIMEOUT_MS)),
    ]);
  } catch (error) {
    // The close request was intercepted, so leaving the window open is safe:
    // the user can retry instead of losing edits the write did not reach disk.
    console.error("[quit] keeping the window open:", error);
    return;
  }
  try {
    await invoke("flush_and_close");
  } catch (error) {
    console.error("[quit] failed to close the window:", error);
  }
}
