import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@workspace/platform", () => {
  const invoke = vi.fn();
  return {
    invoke,
    // The real wrapper delegates to invoke; keep that boundary observable.
    suggestFiles: (args: {
      query: string;
      mode: "open" | "link";
      limit: number;
    }) =>
      invoke("suggest", {
        query: args.query,
        mode: args.mode,
        limit: args.limit,
      }),
  };
});

import { invoke } from "@workspace/platform";
import { useFileRecovery } from "./useFileRecovery";

const invokeMock = vi.mocked(invoke);

type Handler = (args?: Record<string, unknown>) => unknown;

function serve(handlers: Record<string, Handler>) {
  invokeMock.mockImplementation((command: string, args?: Record<string, unknown>) =>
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

function baseHandlers(overrides: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    suggest: () => [
      { path: "notes/a.md", title: "a", score: 0, indices: [] },
    ],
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
    invokeMock.mockReset();
  });

  it("flushes pending edits, lists files, and loads the newest version", async () => {
    serve(baseHandlers());
    const { result } = setup();

    await waitFor(() => expect(result.current.filesStatus).toBe("ready"));
    expect(result.current.files).toEqual(["notes/a.md"]);
    expect(invokeMock).toHaveBeenCalledWith("flush_recovery_snapshots");
    expect(invokeMock).toHaveBeenCalledWith("suggest", {
      query: "",
      mode: "open",
      limit: 10_000,
    });

    await waitFor(() => expect(result.current.preview.status).toBe("ready"));
    expect(result.current.selectedTimestamp).toBe("300");
    expect(invokeMock).toHaveBeenCalledWith("get_recovery_version", {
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
});
