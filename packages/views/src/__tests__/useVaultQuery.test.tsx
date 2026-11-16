import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ViewServicesProvider } from "../services/ViewServicesProvider";
import { useVaultQuery } from "../hooks/useVaultQuery";
import type { VaultDataFamily, ViewServices } from "../types/index";

function makeServices() {
  let revision = 0;
  let listener: ((families: readonly VaultDataFamily[]) => void) | null = null;
  const services = {
    onVaultDataChanged: (handler: (families: readonly VaultDataFamily[]) => void) => {
      listener = handler;
      return () => {
        listener = null;
      };
    },
    getVaultRevision: () => revision,
  } as unknown as ViewServices;
  return {
    services,
    bump(family: VaultDataFamily) {
      revision += 1;
      listener?.([family]);
    },
  };
}

function wrapper(services: ViewServices) {
  return ({ children }: { children: ReactNode }) => (
    <ViewServicesProvider services={services}>{children}</ViewServicesProvider>
  );
}

describe("useVaultQuery", () => {
  it("loads once and re-derives when its family revision moves", async () => {
    const { services, bump } = makeServices();
    const load = vi.fn(async () => ["a"]);

    const { result } = renderHook(
      () => useVaultQuery("tags", "tags", load),
      { wrapper: wrapper(services) },
    );

    await waitFor(() => expect(result.current.data).toEqual(["a"]));
    expect(load).toHaveBeenCalledTimes(1);

    act(() => bump("assets"));
    expect(load).toHaveBeenCalledTimes(1);

    act(() => bump("tags"));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("does not load while disabled", async () => {
    const { services } = makeServices();
    const load = vi.fn(async () => ["a"]);

    renderHook(
      () => useVaultQuery("links", "backlinks:notes/a.md", load, { enabled: false }),
      { wrapper: wrapper(services) },
    );

    await Promise.resolve();
    expect(load).not.toHaveBeenCalled();
  });

  it("pulls the host revision when the surface becomes visible", async () => {
    const { services } = makeServices();
    const sync = vi.fn(async () => {});
    (services as unknown as { syncVaultDataRevision: () => Promise<void> }).syncVaultDataRevision =
      sync;
    const load = vi.fn(async () => ["a"]);

    renderHook(() => useVaultQuery("tags", "tags", load), {
      wrapper: wrapper(services),
    });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("refetch re-runs the load without a host event", async () => {
    const { services } = makeServices();
    const load = vi.fn(async () => ["a"]);

    const { result } = renderHook(
      () => useVaultQuery("tags", "tags", load),
      { wrapper: wrapper(services) },
    );
    await waitFor(() => expect(result.current.data).toEqual(["a"]));

    act(() => result.current.refetch());
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});
