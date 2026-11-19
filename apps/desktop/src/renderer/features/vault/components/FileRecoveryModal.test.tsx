import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { clipboard } from "@workspace/platform";

import type { RecoveryVersion } from "../types";
import { FileRecoveryModal } from "./FileRecoveryModal";

const restoreSelected = vi.hoisted(() => vi.fn());

vi.mock("@workspace/platform", () => ({
  clipboard: { writeText: vi.fn() },
}));

const version: RecoveryVersion = {
  timestamp: "1763489946000",
  size_bytes: 12,
  reason: "deleted",
  added_lines: 0,
  removed_lines: 0,
  stats_valid: false,
};

vi.mock("../hooks/useFileRecovery", () => ({
  useFileRecovery: () => ({
    files: ["notes/a.md"],
    filesStatus: "ready",
    filesError: null,
    query: "",
    setQuery: vi.fn(),
    selectedPath: "notes/a.md",
    setSelectedPath: vi.fn(),
    retryFiles: vi.fn(),
    versions: [version],
    versionsStatus: "ready",
    selectedTimestamp: version.timestamp,
    selectVersion: vi.fn(),
    selectedVersion: version,
    previousVersion: null,
    preview: { status: "ready", content: "restored body" },
    reloadPreview: vi.fn(),
    showDiff: false,
    setShowDiff: vi.fn(),
    diff: { status: "idle" },
    isRestoring: false,
    restoreError: null,
    restoreSelected,
  }),
}));

const confirmed = () => {
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  fireEvent.click(
    screen.getAllByRole("button", { name: "Restore" }).at(-1) as HTMLElement,
  );
};

describe("FileRecoveryModal", () => {
  it("copies the selected version's content", () => {
    render(<FileRecoveryModal open onOpenChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(clipboard.writeText).toHaveBeenCalledWith("restored body");
  });

  it("closes the dialog and reports the restored path on success", async () => {
    restoreSelected.mockResolvedValue(true);
    const onOpenChange = vi.fn();
    const onRestored = vi.fn();
    render(
      <FileRecoveryModal
        open
        onOpenChange={onOpenChange}
        initialPath="notes/a.md"
        onRestored={onRestored}
      />,
    );

    confirmed();

    await waitFor(() =>
      expect(onRestored).toHaveBeenCalledWith("notes/a.md"),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stays open when the restore fails", async () => {
    restoreSelected.mockResolvedValue(false);
    const onOpenChange = vi.fn();
    const onRestored = vi.fn();
    render(
      <FileRecoveryModal
        open
        onOpenChange={onOpenChange}
        initialPath="notes/a.md"
        onRestored={onRestored}
      />,
    );

    confirmed();

    await waitFor(() => expect(restoreSelected).toHaveBeenCalled());
    expect(onRestored).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
