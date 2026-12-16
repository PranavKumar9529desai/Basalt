import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { FakePlatform } from "@workspace/platform/test-utils";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";

import type { RecoveryVersion } from "../types";
import { FileRecoveryModal } from "./FileRecoveryModal";

const platformHost = vi.hoisted(() => ({
  platform: null as FakePlatform | null,
  clipboardWrites: [] as string[],
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  const { createFakePlatform } = await import("@workspace/platform/test-utils");
  const platform = createFakePlatform();
  platformHost.platform = platform;
  return {
    ...original,
    suggestFiles: async (
      _endpoints: Parameters<typeof original.suggestFiles>[0],
      args: Parameters<typeof original.suggestFiles>[1],
    ) => {
      const value = await platform.invoke("suggest", {
        ...args,
      });
      return value as Awaited<ReturnType<typeof original.suggestFiles>>;
    },
    createEndpointTables: (transport: never) => ({
      ...original.createEndpointTables(transport),
      queries: platform.queries,
    }),
    createClipboard: () => ({
      ...original.createClipboard(original.createEndpointTables({} as never)),
      writeText: async (text: string) => {
        platformHost.clipboardWrites.push(text);
      },
    }),
  };
});

function fakePlatform(): FakePlatform {
  if (!platformHost.platform) throw new Error("fake platform not installed");
  return platformHost.platform;
}

const version: RecoveryVersion = {
  timestamp: "1763489946000",
  size_bytes: 12,
  reason: "deleted",
  added_lines: 0,
  removed_lines: 0,
  stats_valid: false,
};

function seedFakeVault(restoreSucceeds: boolean, path = "notes/a.md") {
  installViewServices({
    endpoints: createEndpointTables({} as never),
    directTransport: {} as never,
  } as unknown as ViewServices);
  const platform = fakePlatform();
  platform.reset();
  platformHost.clipboardWrites.length = 0;
  platform.setInvokeResult("suggest", [{ path }]);
  platform.setInvokeResult("flush_recovery_snapshots", 0);
  platform.setInvokeResult("purge_expired_versions", 0);
  platform.setInvokeResult("list_recovery_versions", [version]);
  platform.setInvokeResult("get_recovery_version", "restored body");
  platform.setInvokeResult("diff_recovery_versions", {
    lines: [],
    truncated: true,
  });
  if (restoreSucceeds) {
    platform.setInvokeResult("restore_recovery_version", undefined);
  } else {
    platform.setInvokeResult("restore_recovery_version", () => {
      throw new Error("restore failed");
    });
  }
}

function Harness({
  restored,
  initialPath = "notes/a.md",
}: {
  restored: string[];
  initialPath?: string;
}) {
  const [open, setOpen] = useState(true);
  return (
    <FileRecoveryModal
      open={open}
      onOpenChange={setOpen}
      initialPath={initialPath}
      onRestored={(path) => {
        restored.push(path);
      }}
    />
  );
}

const confirmed = () => {
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  fireEvent.click(
    screen.getAllByRole("button", { name: "Restore" }).at(-1) as HTMLElement,
  );
};

describe("FileRecoveryModal", () => {
  it("copies the selected version's content", async () => {
    seedFakeVault(true);
    const restored: string[] = [];
    render(<Harness restored={restored} />);
    await screen.findByText("restored body");

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
    expect(platformHost.clipboardWrites).toEqual(["restored body"]);
    expect(restored).toEqual([]);
  });

  it("closes the dialog and reports the restored path on success", async () => {
    seedFakeVault(true);
    const restored: string[] = [];
    render(<Harness restored={restored} />);
    await screen.findByText("restored body");

    confirmed();

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Restore" })).toBeNull(),
    );
    expect(restored).toEqual(["notes/a.md"]);
    expect(screen.queryByText("restored body")).toBeNull();
    expect(
      fakePlatform().invocations.filter(
        (invocation) => invocation.cmd === "restore_recovery_version",
      ),
    ).toEqual([
      {
        cmd: "restore_recovery_version",
        args: { path: "notes/a.md", timestamp: version.timestamp },
      },
    ]);
  });

  it("stays open when the restore fails", async () => {
    seedFakeVault(false);
    const restored: string[] = [];
    render(<Harness restored={restored} />);
    await screen.findByText("restored body");

    confirmed();

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Restore failed",
    );
    expect(restored).toEqual([]);
    expect(within(dialog).getByRole("button", { name: "Restore" })).toBeTruthy();
    expect(screen.getByText("restored body")).toBeTruthy();
    expect(
      fakePlatform().invocations.filter(
        (invocation) => invocation.cmd === "restore_recovery_version",
      ),
    ).toEqual([
      {
        cmd: "restore_recovery_version",
        args: { path: "notes/a.md", timestamp: version.timestamp },
      },
    ]);
  });

  it("displays non-markdown leaf badges and oversized diff notice", async () => {
    seedFakeVault(true, "views/tasks.base");
    const restored: string[] = [];
    render(<Harness restored={restored} initialPath="views/tasks.base" />);
    await screen.findByText("restored body");

    expect(screen.getByText("base")).toBeTruthy();

    fireEvent.click(screen.getByRole("switch"));

    expect(
      await screen.findByText(
        "Snapshot exceeds the 256 KB diff limit. Turn off Show changes to preview or restore.",
      ),
    ).toBeTruthy();
  });

});
