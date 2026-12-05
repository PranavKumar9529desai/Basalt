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

const mockRecoveryState = vi.hoisted(() => ({
  files: ["notes/a.md"],
  filesStatus: "ready" as const,
  filesError: null as string | null,
  query: "",
  setQuery: vi.fn(),
  selectedPath: "notes/a.md",
  setSelectedPath: vi.fn(),
  retryFiles: vi.fn(),
  versions: [] as RecoveryVersion[],
  versionsStatus: "ready" as const,
  selectedTimestamp: "1763489946000",
  selectVersion: vi.fn(),
  selectedVersion: null as RecoveryVersion | null,
  previousVersion: null as RecoveryVersion | null,
  preview: { status: "ready" as const, content: "restored body" },
  reloadPreview: vi.fn(),
  showDiff: false,
  setShowDiff: vi.fn(),
  diff: { status: "idle" } as
    | { status: "idle" }
    | { status: "ready"; diff: { lines: unknown[]; truncated: boolean } },
  isRestoring: false,
  restoreError: null as string | null,
  restoreSelected,
}));

vi.mock("../hooks/useFileRecovery", () => ({
  useFileRecovery: () => ({
    ...mockRecoveryState,
    versions: mockRecoveryState.versions.length
      ? mockRecoveryState.versions
      : [version],
    selectedVersion: mockRecoveryState.selectedVersion ?? version,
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

  it("displays non-markdown leaf badges and oversized diff notice", () => {
    mockRecoveryState.selectedPath = "views/tasks.base";
    mockRecoveryState.showDiff = true;
    mockRecoveryState.diff = {
      status: "ready",
      diff: { lines: [], truncated: true },
    };

    render(<FileRecoveryModal open onOpenChange={vi.fn()} />);

    expect(screen.getByText("base")).toBeTruthy();
    expect(
      screen.getByText(
        "Snapshot exceeds the 256 KB diff limit. Turn off Show changes to preview or restore.",
      ),
    ).toBeTruthy();

    mockRecoveryState.selectedPath = "notes/a.md";
    mockRecoveryState.showDiff = false;
    mockRecoveryState.diff = { status: "idle" };
  });
});
