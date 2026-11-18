/**
 * devLens — EditorLens session commands (dev builds and the VITE_BENCH bin).
 *
 * Three commands, no panel: arm, reproduce, dump. The report goes to disk via
 * `write_dev_report` because the production-bench build drops `console`, so a
 * `console.table` channel cannot exist there.
 *
 * Loaded from `app-shell/deferred.ts` next to devBenchmarks: registration is a
 * side effect of importing this module, exactly like the other dev commands.
 */
import { commandService } from "@workspace/commands";
import { lens } from "@workspace/editor/lens";
import { resolveActiveController } from "../actions/activeEditor";
import { getActiveView } from "./editorCommandContext";
import { writeReport } from "../benchmarks/services";

if (import.meta.env.DEV || __VITE_BENCH__) {
  commandService.registerCommand("dev:lens", () => {
    const view = getActiveView();
    if (!view) return;
    const on = lens.toggle(view);
    if (on) lens.replay.start();
    else lens.replay.stop();
    resolveActiveController()?.io.setStatus(
      on
        ? "lens: on — reproduce the bug, then run dev:lens-report"
        : "lens: off",
    );
  });

  commandService.registerCommand("dev:lens-reset", () => {
    if (!lens.isAttached()) {
      resolveActiveController()?.io.setStatus("lens: not attached");
      return;
    }
    lens.reset();
    resolveActiveController()?.io.setStatus("lens: measurement window reset");
  });

  commandService.registerCommand("dev:lens-report", () => {
    if (!lens.isAttached()) {
      resolveActiveController()?.io.setStatus("lens: not attached");
      return;
    }
    const view = getActiveView();
    // Flush the open frame so the dump includes what just happened.
    lens.flush();
    void (async () => {
      try {
        const path = await writeReport(
          "editor-lens.md",
          lens.formatReport(view ?? undefined),
        );
        resolveActiveController()?.io.setStatus(`Lens report written to ${path}`);
      } catch (err) {
        console.error("[devLens] report write failed:", err);
        resolveActiveController()?.io.setStatus(
          "Lens report failed (see console)",
        );
      }
    })();
  });

  commandService.registerCommand("dev:lens-replay", () => {
    if (!lens.isAttached()) {
      resolveActiveController()?.io.setStatus("lens: not attached");
      return;
    }
    const steps = lens.replay.steps();
    if (steps.length === 0) {
      resolveActiveController()?.io.setStatus(
        "lens: no doc changes recorded — type, then retry",
      );
      return;
    }
    void (async () => {
      try {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const source = lens.replay.fixture(
          `lens replay ${stamp}`,
          steps,
          "extensions: [livePreviewPlugin]",
        );
        const path = await writeReport(
          `editor-lens-replay-${stamp}.test.ts`,
          source,
        );
        resolveActiveController()?.io.setStatus(
          `Lens replay fixture written to ${path} (${steps.length} transactions)`,
        );
      } catch (err) {
        console.error("[devLens] replay fixture failed:", err);
        resolveActiveController()?.io.setStatus(
          "Lens replay failed (see console)",
        );
      }
    })();
  });
}
