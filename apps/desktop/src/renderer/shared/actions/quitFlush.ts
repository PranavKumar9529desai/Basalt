import { expectSuccess } from "@workspace/platform";
import { getBootEndpoints } from "../session/bootTransport";
import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";

/**
 * How long the quit handshake may take before it counts as failed.
 *
 * The webview is the only owner of unsaved edits (up to the 2s autosave
 * debounce) and of the workspace snapshot (1000ms debounce), so the first
 * close request is intercepted by Rust and re-broadcast as `app://request-close`.
 * The ceiling is the caller's explicit acknowledgement of a hung save: a
 * timeout is a failure verdict like any other — the window stays open and
 * the user can retry instead of losing edits the write did not reach disk.
 */
const QUIT_FLUSH_TIMEOUT_MS = 1500;

type FlushOutcome =
  | { kind: "timeout" }
  | { kind: "done"; stillDirty: string[]; snapshotFailed: boolean };

/** Surface a blocked quit on the editor status line (ADR-0140/19: the
 * failure is shown there, not only logged) while the window stays open. */
function surfaceQuitFailure(message: string): void {
  getEditorControllerRegistry()?.notifyStatus?.(message);
}

/**
 * Persist everything the webview owns, then let Rust close the window.
 *
 * Order matters: documents first (losing a document is worse than losing a
 * layout), then the workspace snapshot, whose verdict decides whether close
 * is safe. Both flush registries return the paths still dirty after their
 * writes (a failed save leaves its document dirty without throwing); those
 * verdicts block the close exactly like a thrown error or a failed
 * snapshot — quit does not silently discard unsaved writing.
 */
export async function flushBeforeQuit(): Promise<void> {
  const runtime = getAppRuntime();

  const work = (async (): Promise<Omit<Extract<FlushOutcome, { kind: "done" }>, "kind">> => {
    const editors = getEditorControllerRegistry();
    const [editorDirty, workingCopiesDirty] = await Promise.all([
      editors?.flushAllDirty() ?? Promise.resolve([]),
      runtime?.app?.workingCopies?.flushAllDirty() ?? Promise.resolve([]),
    ]);
    const stillDirty = [...(editorDirty ?? []), ...(workingCopiesDirty ?? [])];
    // The imperative runtime owns the snapshot write. The quit barrier
    // passes `forceHarvest` so live view states persist even when the
    // layout geometry is clean.
    let snapshotFailed = false;
    if (runtime) {
      const outcome = await runtime.flush({ forceHarvest: true });
      snapshotFailed = outcome === "failed";
    }
    return { stillDirty, snapshotFailed };
  })();

  let outcome: FlushOutcome;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    outcome = await Promise.race([
      work.then((done): FlushOutcome => ({ kind: "done", ...done })),
      new Promise<FlushOutcome>((resolve) => {
        timeoutHandle = setTimeout(
          () => resolve({ kind: "timeout" }),
          QUIT_FLUSH_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    // The close request was intercepted, so leaving the window open is safe:
    // the user can retry instead of losing edits the write did not reach disk.
    console.error("[quit] keeping the window open:", error);
    surfaceQuitFailure(
      "Could not quit: saving failed. The window stays open — please try again.",
    );
    return;
  } finally {
    // The race is settled either way; clear the pending timeout so it
    // cannot fire (or hold a fake-timer queue) after the verdict is in.
    clearTimeout(timeoutHandle);
  }

  if (outcome.kind === "timeout") {
    console.error(
      "[quit] flush timed out after 1500ms; keeping the window open",
    );
    surfaceQuitFailure(
      "Could not quit: saving timed out. The window stays open — please try again.",
    );
    return;
  }

  if (outcome.stillDirty.length > 0) {
    console.error(
      "[quit] documents still dirty after flush; keeping the window open:",
      outcome.stillDirty.join(", "),
    );
    surfaceQuitFailure(
      `Could not quit: unsaved changes in ${outcome.stillDirty.join(", ")}. The window stays open.`,
    );
    return;
  }

  if (outcome.snapshotFailed) {
    console.error(
      "[quit] workspace snapshot was not persisted; keeping the window open",
    );
    surfaceQuitFailure(
      "Could not quit: the workspace layout could not be saved. The window stays open.",
    );
    return;
  }

  try {
    const endpoints = runtime?.app.endpoints ?? getBootEndpoints();
    expectSuccess(await endpoints.hostCommands.flush_and_close());
  } catch (error) {
    console.error("[quit] failed to close the window:", error);
    surfaceQuitFailure("Could not close the window. Please try again.");
  }
}
