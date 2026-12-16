import { renderHook, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { useSystemFonts } from "./useSystemFonts";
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

describe("useSystemFonts discovery errors", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
  });


  it("reports IPC failure without inventing a font list", async () => {
    vi.mocked(hostCall).mockRejectedValue(
      new Error("font service unavailable"),
    );

    const { result } = renderHook(() => useSystemFonts());

    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.fonts).toBeNull();
    expect(hostCall).toHaveBeenCalledTimes(1);
  });
});
