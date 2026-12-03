import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import type { BaseResult } from "../types";
import { BasesView } from "./BasesView";

const { runBaseMock } = vi.hoisted(() => ({
  runBaseMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    queries: {
      run_base: (args: unknown) =>
        runBaseMock(args).then((value: unknown) => ({ ok: true, value })),
    },
  };
});

function folderBaseResult(overrides: Partial<BaseResult> = {}): BaseResult {
  return {
    view: "Default view",
    view_state: {
      sort: [],
      group_by: null,
      order: ["file.name"],
      limit: 0,
      filters: null,
    },
    view_type: "cards",
    view_data: {},
    views: ["Default view"],
    columns: [{ id: "file.name", name: "File name", kind: "text" }],
    all_properties: ["file.name"],
    property_kinds: { "file.name": "text" },
    base_backlinks: 0,
    rows: [
      {
        path: "projects/sub",
        cells: { "file.name": { type: "text", value: "sub" } },
        group: null,
        is_folder: true,
      },
      {
        path: "projects/alpha.md",
        cells: { "file.name": { type: "text", value: "alpha" } },
        group: null,
      },
    ],
    summaries: {},
    groups: [],
    errors: [],
    total: 2,
    available: 2,
    shown: 2,
    page: 0,
    page_size: 200,
    has_more: false,
    truncated: false,
    ...overrides,
  };
}

describe("BasesView folder:// integration", () => {
  const openNote = vi.fn();

  beforeEach(() => {
    runBaseMock.mockReset();
    openNote.mockReset();
    installViewServices({ openNote } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
  });

  it("evaluates folder:// tab via run_base and navigates subfolders in-place or in a new tab on Mod-click", async () => {
    runBaseMock.mockResolvedValue(folderBaseResult());

    render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("sub")).toBeInTheDocument();
    });
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(runBaseMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: "folder://projects" }),
    );

    // Plain click on subfolder navigates in-place in the same tab.
    fireEvent.click(screen.getByText("sub"));
    expect(openNote).toHaveBeenLastCalledWith("folder://projects/sub", {
      mode: "current",
      sourceTabId: "tab-folder-1",
    });

    // Cmd/Ctrl + click opens a new tab.
    fireEvent.click(screen.getByText("sub"), { ctrlKey: true });
    expect(openNote).toHaveBeenLastCalledWith("folder://projects/sub", {
      mode: "tab",
    });

    // Note click opens the note.
    fireEvent.click(screen.getByText("alpha"));
    expect(openNote).toHaveBeenLastCalledWith("projects/alpha.md", {
      mode: "current",
    });
  });

  it("re-queries when tab.path changes in-place (subfolder navigation or back/forward)", async () => {
    runBaseMock
      .mockResolvedValueOnce(
        folderBaseResult({ view: "Board", view_type: "cards" }),
      )
      .mockResolvedValueOnce(
        folderBaseResult({
          view: "Default view",
          rows: [
            {
              path: "projects/sub/child.md",
              cells: { "file.name": { type: "text", value: "child" } },
              group: null,
            },
          ],
          total: 1,
          available: 1,
          shown: 1,
        }),
      );

    const { rerender } = render(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects",
          title: "projects",
          viewType: "base",
          docEpoch: 0,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("alpha")).toBeInTheDocument();
    });

    rerender(
      <BasesView
        paneId="pane-1"
        tab={{
          id: "tab-folder-1",
          path: "folder://projects/sub",
          title: "sub",
          viewType: "base",
          docEpoch: 1,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("child")).toBeInTheDocument();
    });
    expect(runBaseMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: "folder://projects/sub",
        view: null,
        page: 0,
      }),
    );
  });
});
