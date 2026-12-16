import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { useSnippets } from "./useSnippets";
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

describe("useSnippets", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
  });


  it("fetches snippet list on mount", async () => {
    vi.mocked(hostCall).mockResolvedValueOnce([
      { id: "cards.css", name: "cards", enabled: true, mtime: 123 },
    ]);

    const { result } = renderHook(() => useSnippets());

    await waitFor(() => {
      expect(result.current.snippets).toHaveLength(1);
    });

    expect(result.current.snippets[0]).toEqual({
      id: "cards.css",
      name: "cards",
      enabled: true,
      mtime: 123,
    });
  });

  it("toggles snippet state optimistically and calls set_snippet_enabled", async () => {
    vi.mocked(hostCall).mockResolvedValueOnce([
      { id: "tables.css", name: "tables", enabled: false, mtime: 123 },
    ]);

    const { result } = renderHook(() => useSnippets());

    await waitFor(() => {
      expect(result.current.snippets).toHaveLength(1);
    });

    vi.mocked(hostCall).mockResolvedValueOnce({
      compiledCss: ".table { padding: 4px; }",
      enabledSnippets: ["tables.css"],
    });

    await act(async () => {
      await result.current.toggleSnippet("tables.css", true);
    });

    expect(hostCall).toHaveBeenCalledWith("set_snippet_enabled", {
      id: "tables.css",
      enabled: true,
    });
    expect(result.current.snippets[0].enabled).toBe(true);
  });
});
