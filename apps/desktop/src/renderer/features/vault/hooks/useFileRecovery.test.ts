import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { createEndpointTables } from "@workspace/platform";

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    createEndpointTables: (transport: never) => ({
      ...original.createEndpointTables(transport),
      queries: mockQueries(),
    }),
  };
});

import { useFileRecovery } from "./useFileRecovery";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

type Handler = (args?: unknown) => unknown;

function serve(handlers: Record<string, Handler>) {
  hostCall.mockImplementation((command: string, args?: unknown) =>
    Promise.resolve().then(() => handlers[command]?.(args)),
  );
}

const versions = [
  {
    path: "notes/a.md",
    timestamp: "300",
    size_bytes: 12,
    reason: "deleted" as const,
  },
  {
    path: "notes/a.md",
    timestamp: "200",
    size_bytes: 10,
    reason: "edited" as const,
  },
];

function baseHandlers(
  overrides: Record<string, Handler> = {},
): Record<string, Handler> {
  return {
    suggest: () => [{ path: "notes/a.md", title: "a", score: 0, indices: [] }],
    list_recovery_versions: () => versions,
    get_recovery_version: () => "hello world",
    ...overrides,
  };
}

function setup(initialPath: string | null = "notes/a.md") {
  return renderHook(() => useFileRecovery(true, initialPath));
}

describe("useFileRecovery", () => {
  beforeEach(() => {
    hostCall.mockReset();
    installViewServices({
      endpoints: createEndpointTables({} as never),
      directTransport: {} as never,
    } as unknown as ViewServices);
  });

  it("flushes pending edits, lists files, and loads the newest version", async () => {
    serve(baseHandlers());
    const { result } = setup();

    await waitFor(() => expect(result.current.filesStatus).toBe("ready"));
    expect(result.current.files).toEqual(["notes/a.md"]);
    expect(hostCall).toHaveBeenCalledWith("flush_recovery_snapshots");
    expect(hostCall).toHaveBeenCalledWith("suggest", {
      query: "",
      mode: "open",
      limit: 10_000,
    });

    await waitFor(() => expect(result.current.preview.status).toBe("ready"));
    expect(result.current.selectedTimestamp).toBe("300");
    expect(hostCall).toHaveBeenCalledWith("get_recovery_version", {
      path: "notes/a.md",
      timestamp: "300",
    });
  });

  it("treats a null version as missing instead of loading forever", async () => {
    serve(baseHandlers({ get_recovery_version: () => null }));
    const { result } = setup();

    await waitFor(() => expect(result.current.preview.status).toBe("missing"));
    expect(result.current.preview).toEqual({ status: "missing" });
  });

  it("surfaces a preview failure with its message", async () => {
    serve(
      baseHandlers({
        get_recovery_version: () => {
          throw new Error("workspace database unavailable");
        },
      }),
    );
    const { result } = setup();

    await waitFor(() => expect(result.current.preview.status).toBe("error"));
    expect(result.current.preview).toEqual({
      status: "error",
      message: "workspace database unavailable",
    });
  });

  it("marks an empty version separately from a missing one", async () => {
    serve(baseHandlers({ get_recovery_version: () => "" }));
    const { result } = setup();

    await waitFor(() => expect(result.current.preview.status).toBe("empty"));
  });

  it("keeps the restore message on screen when the call fails", async () => {
    serve(
      baseHandlers({
        restore_recovery_version: () => {
          throw new Error("version not found");
        },
      }),
    );
    const { result } = setup();
    await waitFor(() => expect(result.current.preview.status).toBe("ready"));

    let restored: boolean | undefined;
    await act(async () => {
      restored = await result.current.restoreSelected();
    });

    expect(restored).toBe(false);
    expect(result.current.restoreError).toBe("version not found");
    expect(result.current.isRestoring).toBe(false);
  });

  it("merges .base, .canvas, .excalidraw, and deleted files from recovery store and restores non-md leaves", async () => {
    serve(
      baseHandlers({
        suggest: (args?: unknown) => {
          const query = (args as { query?: string } | undefined)?.query ?? "";
          if (query === "tasks") return [];
          return [
            { path: "notes/a.md", title: "a", score: 0, indices: [] },
            { path: "boards/flow.canvas", title: "flow", score: 0, indices: [] },
          ];
        },
        list_recovery_files: () => [
          "boards/flow.canvas",
          "views/tasks.base",
          "draw/arch.excalidraw",
          "notes/deleted.md",
        ],
        get_recovery_version: () => "views:\n  - name: Grid\n    type: table\n",
      }),
    );

    const { result } = setup(null);

    await waitFor(() => expect(result.current.filesStatus).toBe("ready"));
    expect(result.current.files).toEqual([
      "notes/a.md",
      "boards/flow.canvas",
      "draw/arch.excalidraw",
      "notes/deleted.md",
      "views/tasks.base",
    ]);

    act(() => {
      result.current.setQuery("tasks");
    });
    await waitFor(() => expect(result.current.filesStatus).toBe("ready"));
    expect(result.current.files).toEqual(["views/tasks.base"]);

    act(() => {
      result.current.setSelectedPath("views/tasks.base");
    });
    await waitFor(() => expect(result.current.preview.status).toBe("ready"));

    let restored: boolean | undefined;
    await act(async () => {
      restored = await result.current.restoreSelected();
    });
    expect(restored).toBe(true);
    expect(hostCall).toHaveBeenCalledWith("restore_recovery_version", {
      path: "views/tasks.base",
      timestamp: "300",
    });
  });
});
