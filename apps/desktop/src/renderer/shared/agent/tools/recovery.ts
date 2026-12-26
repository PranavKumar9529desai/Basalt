import { getLiveEndpoints } from "../../session/liveEndpoints";
/**
 * Recovery probe: open File recovery and report what its panes render.
 * Status comes from the dialog's own attributes, which the panes set from the
 * same state they draw from.
 */
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { getVaultPresentation } from "../../app/vaultPresentation";

const DEFAULT_TIMEOUT_MS = 8000;
const POLL_MS = 50;

interface RecoverySnapshot {
  open: boolean;
  settled: boolean;
  filesStatus: string;
  filesText: string;
  filesRendered: number;
  versionsStatus: string;
  versionsRendered: number;
  selectedFile: string;
  previewStatus: string;
  previewChars: number;
  previewFirstLine: string;
}

function readSnapshot(): RecoverySnapshot {
  const root = document.querySelector("[data-recovery-root]");
  if (!root) {
    return {
      open: false,
      settled: false,
      filesStatus: "",
      filesText: "",
      filesRendered: 0,
      versionsStatus: "",
      versionsRendered: 0,
      selectedFile: "",
      previewStatus: "",
      previewChars: 0,
      previewFirstLine: "",
    };
  }
  const files = root.querySelector('[data-recovery-pane="files"]');
  const versions = root.querySelector('[data-recovery-pane="versions"]');
  const preview = root.querySelector('[data-recovery-pane="preview"]');
  const filesStatus = files?.getAttribute("data-status") ?? "";
  const versionsStatus = versions?.getAttribute("data-status") ?? "";
  const previewStatus = preview?.getAttribute("data-status") ?? "";
  const bodyText =
    preview
      ?.querySelector("[data-recovery-preview-body]")
      ?.textContent?.trim() ?? "";
  const selected = root.querySelector('[data-file-row][aria-current="true"]');
  const busy =
    previewStatus === "" ||
    previewStatus === "loading" ||
    filesStatus === "loading" ||
    versionsStatus === "loading";
  return {
    open: true,
    settled: !busy,
    filesStatus,
    filesText: (files?.textContent ?? "").trim().slice(0, 240),
    filesRendered: files?.querySelectorAll("[data-file-row]").length ?? 0,
    versionsStatus,
    versionsRendered:
      versions?.querySelectorAll("[data-version-row]").length ?? 0,
    selectedFile: (selected?.textContent ?? "").trim(),
    previewStatus,
    previewChars: bodyText.length,
    previewFirstLine: bodyText.split("\n", 1)[0]?.slice(0, 160) ?? "",
  };
}

const DIAGNOSTIC_TIMEOUT_MS = 3000;

type DiagnosticEndpoint =
  | "flush_recovery_snapshots"
  | "purge_expired_versions"
  | "list_recovery_files";

function diagnosticCalls(): Record<DiagnosticEndpoint, () => Promise<unknown>> {
  const { queries } = getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
  return {
    flush_recovery_snapshots: () => queries.flush_recovery_snapshots(),
    purge_expired_versions: () => queries.purge_expired_versions(),
    list_recovery_files: () => queries.list_recovery_files(),
  };
}

async function timeCommand(
  name: DiagnosticEndpoint,
): Promise<{ outcome: string; ms: number }> {
  const started = performance.now();
  let timer = 0;
  const outcome = await Promise.race([
    diagnosticCalls()[name]()
      .then(() => undefined)
      .then(() => "ok")
      .catch((error: unknown) => `error: ${String(error)}`),
    new Promise<string>((resolve) => {
      timer = window.setTimeout(
        () => resolve("timeout"),
        DIAGNOSTIC_TIMEOUT_MS,
      );
    }),
  ]);
  window.clearTimeout(timer);
  return { outcome, ms: Math.round(performance.now() - started) };
}

export async function recoveryState(args: {
  path?: string;
  timeoutMs?: number;
  diagnostics?: boolean;
}): Promise<RecoverySnapshot & { diagnostics?: Record<string, unknown> }> {
  if (args.path) {
    getVaultPresentation().vaultModal.getState().openRecovery(args.path);
  }
  if (!getVaultPresentation().vaultModal.getState().isRecoveryOpen) {
    throw new Error(
      "recovery_state needs `path` to open File recovery while it is closed",
    );
  }
  const deadline = performance.now() + (args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let snapshot = readSnapshot();
  while (
    (!snapshot.open || !snapshot.settled) &&
    performance.now() < deadline
  ) {
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
    snapshot = readSnapshot();
  }
  if (!args.diagnostics) return snapshot;
  const diagnostics: Record<string, unknown> = {
    flush: await timeCommand("flush_recovery_snapshots"),
    purge: await timeCommand("purge_expired_versions"),
    list: await timeCommand("list_recovery_files"),
  };
  return { ...snapshot, diagnostics };
}
